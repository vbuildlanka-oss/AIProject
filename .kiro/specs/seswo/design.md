# Design Document

## Overview

SESWO is an edge-native, event-driven workflow orchestrator. The system is split into a Cloudflare Pages SPA (visual editor + telemetry dashboard) and a Cloudflare Workers API (auth, workflow CRUD, trigger intake, background execution engine, SSE telemetry, AI routing). Persistence is Neon Serverless Postgres accessed through the `@neondatabase/serverless` driver over HTTP/WebSocket, which is edge-safe and avoids Node.js `net` sockets.

Executions are non-blocking: a trigger request validates the payload, creates a `run` row, returns `202 Accepted` immediately, and continues node traversal inside `ctx.waitUntil(...)`. Node state transitions are written to `step_logs` and fanned out to subscribed SSE clients. AI classify nodes call Gemini 2.5 Flash requesting structured JSON, and edge conditions (including sentiment thresholds) select the next node(s).

### Design Goals

- $0 operational footprint: Workers + Pages + Neon free tier + Gemini free tier + OSM tiles.
- <100ms handler entry-to-response for triggers (heavy work deferred to `waitUntil`).
- No Node.js built-ins; Web Crypto for JWT, `fetch` for outbound calls.
- Compact, DRY TypeScript, ES modules.

## Architecture

```mermaid
graph TD
  subgraph Client["Cloudflare Pages (SPA)"]
    Editor["Drag & Drop Node Editor"]
    Dash["Telemetry Dashboard"]
    Map["Leaflet + OSM"]
  end

  subgraph Edge["Cloudflare Workers API"]
    Auth["Auth Router (JWT + rotation)"]
    WF["Workflow CRUD Router"]
    Trig["Trigger Intake"]
    Engine["Execution Engine (waitUntil)"]
    SSE["SSE Telemetry Hub"]
    AI["Gemini Client"]
  end

  subgraph Data["Neon Serverless Postgres"]
    Users[(users / profiles)]
    Tokens[(refresh_tokens)]
    Workflows[(workflows / versions)]
    Runs[(runs)]
    Steps[(step_logs)]
  end

  Gemini["Gemini 2.5 Flash (Google AI Studio)"]
  OSM["OpenStreetMap Tiles"]

  Editor -->|save/load JSON| WF
  Dash -->|subscribe| SSE
  Map --> OSM
  Editor -->|trigger| Trig
  Auth --> Users
  Auth --> Tokens
  WF --> Workflows
  Trig --> Runs
  Trig -->|ctx.waitUntil| Engine
  Engine --> Steps
  Engine --> SSE
  Engine --> AI
  AI --> Gemini
```

### Execution Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant W as Worker (Trigger)
  participant E as Engine (waitUntil)
  participant DB as Neon
  participant G as Gemini
  participant S as SSE Subscribers

  C->>W: POST /workflows/:id/trigger (payload + JWT)
  W->>DB: INSERT run (queued)
  W-->>C: 202 Accepted { runId }
  W->>E: ctx.waitUntil(execute(runId))
  loop per node
    E->>DB: INSERT step_log (started)
    E->>S: emit step.started
    alt AI classify node
      E->>G: classify(input) -> {label, fields, sentiment}
      G-->>E: structured JSON
    end
    E->>E: evaluate edge conditions (sentiment >= threshold)
    E->>DB: UPDATE step_log (succeeded/failed)
    E->>S: emit step.result
  end
  E->>DB: UPDATE run (completed/failed)
  E->>S: emit run.done + close
```

### Auth & Rotation Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth Worker
  participant DB as Neon
  C->>A: POST /auth/login (email, pass)
  A->>DB: verify hash, INSERT refresh_token (family=f, jti=j1)
  A-->>C: access (15m) + refresh (7d, jti=j1)
  C->>A: POST /auth/refresh (jti=j1)
  A->>DB: mark j1 used, INSERT jti=j2 (same family f)
  A-->>C: new access + refresh (jti=j2)
  C->>A: POST /auth/refresh (jti=j1 reused!)
  A->>DB: reuse detected -> revoke family f
  A-->>C: 401 + all family tokens invalid
```

## Components and Interfaces

### Frontend (Cloudflare Pages SPA)

- **Stack**: Vite + TypeScript SPA. Node editor built on a lightweight graph library (e.g. React Flow or a minimal custom canvas) — chosen for zero runtime cost and static hosting.
- **Editor module**: manages node/edge model, per-node config panels, validation (unreachable nodes, dangling edges), and serialization to workflow JSON.
- **Telemetry module**: opens `EventSource` to the run SSE endpoint, renders live step timeline and status badges.
- **Map module**: Leaflet map with OSM tile layer; renders geolocation node markers and live geolocation step results.
- **API client**: fetch wrapper attaching the access token, transparently refreshing on 401 via the refresh endpoint.

### Backend (Cloudflare Workers)

Single Worker with an internal router (e.g. Hono or itty-router) grouping:

- `authRouter`: register, login, refresh, logout.
- `workflowRouter`: CRUD + versioning, ownership checks.
- `triggerRouter`: payload validation, run creation, `ctx.waitUntil` dispatch.
- `telemetryRouter`: SSE subscription per run.
- `engine`: node executors registry, edge evaluation, retry/backoff, max-steps guard.
- `gemini`: structured-output client for classification/extraction/sentiment.
- `db`: Neon client factory + typed query helpers.
- `crypto`: Web Crypto HS256 sign/verify + password hashing (PBKDF2 via SubtleCrypto).

### Node Executor Contract

```typescript
type NodeType = "http" | "transform" | "ai_classify" | "geolocate" | "branch" | "delay" | "terminal";

interface NodeContext {
  runId: string;
  node: WorkflowNode;
  input: unknown;
  env: Env;
  emit: (event: TelemetryEvent) => void;
}

interface NodeResult {
  output: unknown;
  // routing hints consumed by edge evaluation
  labels?: Record<string, unknown>;
  sentiment?: number;
}

type NodeExecutor = (ctx: NodeContext) => Promise<NodeResult>;
```

### Edge Condition Model

```typescript
interface EdgeCondition {
  // e.g. { field: "sentiment", op: ">=", value: 0.6 }
  field: string;
  op: "==" | "!=" | ">" | ">=" | "<" | "<=" | "in";
  value: unknown;
}
interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  condition?: EdgeCondition; // absent = unconditional
}
```

## API Contracts

All protected routes require `Authorization: Bearer <access>`. Errors use `{ error: string, code: string }`.

| Method | Path | Auth | Body / Query | Response |
|---|---|---|---|---|
| POST | `/auth/register` | no | `{ email, password }` | `201 { userId }` |
| POST | `/auth/login` | no | `{ email, password }` | `200 { access, refresh }` |
| POST | `/auth/refresh` | no | `{ refresh }` | `200 { access, refresh }` / `401` |
| POST | `/auth/logout` | yes | `{ refresh }` | `204` |
| GET | `/workflows` | yes | `?page` | `200 { items, page }` |
| POST | `/workflows` | yes | `{ name, graph }` | `201 { id, version }` |
| GET | `/workflows/:id` | yes | — | `200 { id, name, graph, version }` |
| PUT | `/workflows/:id` | yes | `{ name, graph }` | `200 { id, version }` (new version) |
| DELETE | `/workflows/:id` | yes | — | `204` |
| POST | `/workflows/:id/trigger` | yes | `{ payload, idempotencyKey? }` | `202 { runId }` |
| GET | `/runs/:id` | yes | — | `200 { run, steps }` |
| GET | `/runs/:id/telemetry` | yes | SSE | `text/event-stream` |
| GET | `/workflows/:id/runs` | yes | `?page` | `200 { items, page }` |

### SSE Event Shapes

```
event: run.snapshot   data: { runId, status, steps: [...] }
event: step.started   data: { stepId, nodeId, at }
event: step.result    data: { stepId, nodeId, status, output, sentiment?, at }
event: step.retrying  data: { stepId, nodeId, attempt, at }
event: run.done       data: { runId, status }
: heartbeat
```

## Data Models (Neon Postgres Schema)

```sql
create extension if not exists "pgcrypto";

create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table profiles (
  user_id uuid primary key references users(id) on delete cascade,
  display_name text,
  settings jsonb not null default '{}'::jsonb
);

-- refresh token rotation with reuse detection via token families
create table refresh_tokens (
  jti uuid primary key default gen_random_uuid(),
  family uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  used boolean not null default false,
  revoked boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on refresh_tokens (family);
create index on refresh_tokens (user_id);

create table workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  latest_version int not null default 1,
  created_at timestamptz not null default now()
);
create index on workflows (user_id);

create table workflow_versions (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  version int not null,
  graph jsonb not null,             -- nodes, edges, positions, node config
  created_at timestamptz not null default now(),
  unique (workflow_id, version)
);

create table runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  workflow_version int not null,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'queued',   -- queued|running|completed|failed
  idempotency_key text,
  trigger_payload jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workflow_id, idempotency_key)
);
create index on runs (workflow_id);
create index on runs (user_id);

create table step_logs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs(id) on delete cascade,
  node_id text not null,
  seq int not null,
  status text not null,             -- started|succeeded|failed|retrying
  attempt int not null default 1,
  input jsonb,
  output jsonb,
  sentiment double precision,
  geo jsonb,                        -- { lat, lng } for geolocate nodes
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on step_logs (run_id, seq);
```

## Error Handling

- **Validation**: trigger payloads and workflow graphs validated with a schema validator (e.g. Zod-lite / valibot for small bundle). Failures return `400` and create no side effects.
- **Node failures**: bounded exponential backoff (config `maxAttempts`, `baseMs`). On final failure, route to an error edge if defined, otherwise mark the run `failed`.
- **AI failures**: malformed/absent JSON triggers retry; missing API key fails the node closed with a clear config error (does not crash the Worker).
- **Loop protection**: per-run `maxSteps` guard aborts runaway cyclic graphs and marks the run `failed` with reason `max_steps_exceeded`.
- **Auth**: refresh reuse revokes the whole token family; all protected 401s are uniform to avoid user enumeration.
- **SSE**: client disconnect releases the stream; background execution continues regardless.

## Security & Configuration

- Secrets via Worker bindings: `JWT_SECRET`, `GEMINI_API_KEY`, `DATABASE_URL`. Never committed.
- Passwords hashed with PBKDF2 (SubtleCrypto) + per-user salt.
- HS256 JWT signing/verification via Web Crypto `crypto.subtle`.
- CORS restricted to the Pages origin.
- All persistence is user-scoped; ownership enforced on every workflow/run access.

## Testing Strategy

Per steering guardrails, no test files are generated unless explicitly requested. When requested, the strategy would prioritize: (1) auth rotation/reuse detection, (2) engine edge-condition routing including sentiment thresholds, (3) trigger idempotency, and (4) SSE lifecycle. Manual verification uses `wrangler dev` with a Neon dev branch.
