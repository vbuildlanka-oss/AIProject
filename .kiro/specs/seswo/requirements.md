# Requirements Document

## Introduction

SESWO (Serverless Event-Driven Smart-Workflow Orchestrator) is a zero-cost, edge-native platform for defining and executing graph-based asynchronous pipelines. Users compose workflows in a visual drag-and-drop node editor, trigger executions via authenticated HTTP payloads, and observe real-time telemetry over Server-Sent Events (SSE). Each node in a pipeline is a discrete task; edges represent conditional or unconditional transitions. Gemini 2.5 Flash provides semantic classification, field extraction, and sentiment-threshold routing to dynamically determine the next execution path. All state is persisted in Neon Serverless Postgres. The system runs entirely on Cloudflare Workers (backend) and Cloudflare Pages (frontend) with an absolute $0 operational footprint.

## Glossary

- **Workflow**: A directed graph (DAG-ish, cycles allowed with guards) of nodes and edges stored as JSON.
- **Node**: A single unit of work (HTTP call, AI classify, transform, delay, geolocate, branch).
- **Edge**: A transition between nodes, optionally gated by a condition (e.g., sentiment >= threshold).
- **Run / Execution**: A single traversal of a workflow initiated by a trigger payload.
- **Step Log**: A persisted record of a single node execution within a run.
- **Telemetry**: The live stream of step/run state changes delivered to clients via SSE.
- **Background Execution**: Node processing continued after the HTTP response returns, via `event.waitUntil`.

## Requirements

### Requirement 1: Authentication with JWT Rotation

**User Story:** As a platform user, I want to authenticate securely with rotating tokens, so that my workflows and data are protected without long-lived credentials.

#### Acceptance Criteria

1. WHEN a user registers with an email and password THEN the system SHALL store a salted password hash and create a user profile record.
2. WHEN a user submits valid credentials THEN the system SHALL issue a short-lived access token (<=15 min) and a longer-lived refresh token (<=7 days).
3. WHEN an access token expires AND a valid refresh token is presented THEN the system SHALL issue a new access token and rotate (invalidate + reissue) the refresh token.
4. WHEN a refresh token is reused after rotation THEN the system SHALL reject the request and revoke the token family (reuse detection).
5. IF a request to a protected endpoint lacks a valid access token THEN the system SHALL respond with 401 Unauthorized.
6. WHEN signing tokens THEN the system SHALL use an edge-compatible algorithm (HS256 via Web Crypto) and never rely on Node.js built-ins.

### Requirement 2: Visual Node Editor (SPA)

**User Story:** As a workflow author, I want a drag-and-drop node editor, so that I can define asynchronous pipelines visually without writing JSON by hand.

#### Acceptance Criteria

1. WHEN a user opens the editor THEN the system SHALL render a canvas supporting adding, positioning, connecting, and deleting nodes.
2. WHEN a user connects two nodes THEN the system SHALL create a directed edge and allow attaching an optional condition to that edge.
3. WHEN a user saves a workflow THEN the system SHALL serialize the graph to workflow JSON and persist it via the API.
4. IF a workflow graph contains an unreachable node or a node with no valid outgoing path (excluding terminal nodes) THEN the editor SHALL surface a validation warning before save.
5. WHEN a user reloads a saved workflow THEN the system SHALL restore exact node positions, edges, and per-node configuration.

### Requirement 3: Workflow Persistence and Versioning

**User Story:** As a workflow author, I want my workflows stored and versioned, so that I can iterate safely and audit changes.

#### Acceptance Criteria

1. WHEN a workflow is saved THEN the system SHALL persist it in Neon Postgres scoped to the owning user.
2. WHEN a saved workflow is edited and saved again THEN the system SHALL create a new version while retaining prior versions.
3. WHEN a run is triggered THEN the system SHALL bind the run to the specific workflow version used.
4. IF a user requests a workflow they do not own THEN the system SHALL respond with 403 Forbidden.

### Requirement 4: Event-Driven Execution with Non-Blocking Background Tasks

**User Story:** As an integrator, I want to trigger a workflow with a payload and get an immediate acknowledgement, so that long pipelines run in the background without blocking my request.

#### Acceptance Criteria

1. WHEN a valid trigger payload is received THEN the system SHALL create a run record, return 202 Accepted with a run id within 100ms of handler entry, and continue execution via `event.waitUntil`.
2. WHEN background execution proceeds THEN the system SHALL traverse nodes according to edges and evaluate edge conditions to select the next node(s).
3. WHEN a node completes THEN the system SHALL persist a step log with status, timing, input, and output.
4. IF a node throws or times out THEN the system SHALL mark the step failed, apply the node's retry policy (bounded exponential backoff), and route to an error path if one is defined.
5. WHEN a run reaches a terminal node OR has no further transitions THEN the system SHALL mark the run completed (or failed if any unhandled error occurred).
6. IF the trigger payload fails schema validation THEN the system SHALL respond with 400 and SHALL NOT create a run.

### Requirement 5: Real-Time Telemetry via SSE

**User Story:** As an operator, I want to watch a run unfold live, so that I can monitor progress and diagnose issues in real time.

#### Acceptance Criteria

1. WHEN a client subscribes to a run's telemetry endpoint THEN the system SHALL open an SSE stream and emit the current run snapshot immediately.
2. WHEN a step changes state (started, succeeded, failed, retrying) THEN the system SHALL emit a telemetry event to subscribed clients.
3. WHEN a run reaches a terminal state THEN the system SHALL emit a final event and close the stream.
4. IF the client disconnects THEN the system SHALL release stream resources without affecting background execution.
5. WHILE a stream is idle THEN the system SHALL emit periodic heartbeat comments to keep the connection alive.

### Requirement 6: AI-Driven Semantic Routing (Gemini 2.5 Flash)

**User Story:** As a workflow author, I want nodes that classify text and route based on sentiment, so that pipelines adapt dynamically to input content.

#### Acceptance Criteria

1. WHEN an AI classify node executes THEN the system SHALL send the input to Gemini 2.5 Flash and receive a structured result (label, extracted fields, sentiment score).
2. WHEN an edge condition references a sentiment threshold THEN the system SHALL route to the matching branch based on the returned sentiment score.
3. IF the Gemini API returns an error or malformed output THEN the system SHALL retry per policy and, on final failure, route to the error path or mark the step failed.
4. WHEN calling Gemini THEN the system SHALL request structured JSON output and validate it against the node's expected schema before routing.
5. WHERE no API key is configured THEN the system SHALL fail closed with a clear configuration error and SHALL NOT block the entire Worker.

### Requirement 7: Geolocated Tasks with Leaflet + OpenStreetMap

**User Story:** As a workflow author, I want geolocation nodes visualized on a map, so that I can build and monitor location-aware pipelines.

#### Acceptance Criteria

1. WHEN a workflow contains a geolocation node THEN the frontend SHALL render its coordinates on a Leaflet map using OpenStreetMap tiles.
2. WHEN a geolocation step executes THEN the system SHALL persist the resolved coordinates in the step log.
3. IF geolocation data is missing or invalid THEN the map SHALL omit the marker and the editor SHALL surface a validation warning.
4. WHERE mapping is used THEN the system SHALL NOT use Google Maps or any paid mapping provider.

### Requirement 8: Execution Logging and Audit

**User Story:** As an operator, I want durable execution logs, so that I can audit and replay historical runs.

#### Acceptance Criteria

1. WHEN any run executes THEN the system SHALL persist run-level and step-level logs in Neon Postgres.
2. WHEN a user queries a run's history THEN the system SHALL return the ordered step logs with timing and status.
3. WHEN a user lists runs for a workflow THEN the system SHALL return runs scoped to that user and workflow, paginated.
4. IF a user queries logs for a run they do not own THEN the system SHALL respond with 403 Forbidden.

### Requirement 9: Zero-Cost Serverless Constraints

**User Story:** As the project owner, I want the system to run at $0, so that it is sustainable as a portfolio/assessment artifact.

#### Acceptance Criteria

1. WHERE compute is required THEN the system SHALL run on Cloudflare Workers and Pages only (no long-lived servers or pollers).
2. WHERE persistence is required THEN the system SHALL use Neon Serverless Postgres with an edge-compatible pooled client.
3. WHEN cold-started THEN the Worker SHALL complete handler entry-to-response for triggers in under 100ms.
4. WHERE third-party APIs are used THEN the system SHALL use only free-tier providers (Gemini via Google AI Studio, OpenStreetMap tiles).

## Dependency Chain

1. Requirement 1 (Auth) underpins Requirements 3, 4, 8 (all user-scoped persistence and triggering).
2. Requirement 3 (Workflow persistence) depends on the Neon schema and is a prerequisite for Requirement 4 (Execution).
3. Requirement 4 (Execution engine) is a prerequisite for Requirements 5 (Telemetry), 6 (AI routing), 7 (geolocation steps), and 8 (logging).
4. Requirement 2 (Editor) depends on Requirement 3 API contracts for save/load.
5. Requirement 9 (Zero-cost constraints) is a cross-cutting constraint validated against all others.

## Edge Cases and Non-Functional Notes

- Cyclic graphs are permitted but MUST be bounded by a max-steps guard per run to prevent infinite loops.
- Duplicate trigger delivery MUST be idempotent when an idempotency key is supplied.
- SSE reconnection MUST resume from the latest run snapshot (no requirement for perfect event replay in v1).
- All secrets (JWT signing key, Gemini API key, Neon connection string) MUST be provided via Worker bindings/secrets, never committed.
- Worker CPU-time limits mean per-node AI calls MUST be individually short; long pipelines rely on background continuation, not a single long request.
