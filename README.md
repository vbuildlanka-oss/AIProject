# DeepScope — Multi-Agent Deep Research Orchestrator

**Live demo:** https://deepscope.pages.dev · **API:** https://deepscope-api.vbuildlanka.workers.dev/api/health · **MCP endpoint:** `/mcp`

DeepScope decomposes a research question into focused threads, searches and reads the open web through
**Model Context Protocol (MCP)** tools, extracts findings per thread, and synthesises a cited Markdown
report — with the full agent execution trace streamed to the UI.

It runs on a **$0 infrastructure budget**: Cloudflare Workers + Pages, Neon Serverless Postgres,
Google AI Studio (Gemini free tier), and six key-less search APIs.

---

## The problem

"Ask an LLM a question" is a demo. Real analyst work is a *pipeline*: break the problem down, gather
evidence from multiple sources, reconcile what you find, then write something defensible with citations.

That pipeline is where the engineering lives — tool contracts, orchestration state, partial failure,
rate limits, and long-running work on infrastructure that charges by the millisecond. DeepScope is built
to make those concerns explicit and observable rather than hidden behind a single prompt.

---

## Architecture

```
┌────────────────────────────┐
│  React SPA (Cloudflare     │   polls run state, renders live agent log,
│  Pages)                    │   threads, sources, and the final report
└─────────────┬──────────────┘
              │ HTTPS / JSON
┌─────────────▼──────────────────────────────────────────────────────────┐
│  Cloudflare Worker (Hono)                                              │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  Orchestrator — phase state machine                              │  │
│  │  plan ─► search ─► scrape ─► analyze ─► synthesize ─► done       │  │
│  └───┬──────────┬───────────┬──────────────┬───────────────────────-┘  │
│      │          │           │              │                           │
│   Planner   Researcher    Analyst     Synthesizer      ← 4 agents       │
│      │          │           │              │                           │
│      │     ┌────▼───────────▼────┐         │                           │
│      │     │  MCP tool registry  │         │                           │
│      │     │  search_web         │         │                           │
│      │     │  scrape_content     │         │                           │
│      │     └────┬────────────────┘         │                           │
│      │          │                          │                           │
│  ┌───▼──────────▼──────────────────────────▼───┐                       │
│  │  LLM layer: model rotation + backoff +      │                       │
│  │  deterministic local fallback               │                       │
│  └─────────────────────────────────────────────┘                       │
└───────────────┬────────────────────────────────────────────────────────┘
                │
      ┌─────────▼──────────┐        ┌──────────────────────────────┐
      │ Neon Postgres      │        │ Gemini (Google AI Studio)    │
      │ runs · steps ·     │        │ 6 free search/scrape APIs    │
      │ threads · sources  │        └──────────────────────────────┘
      └────────────────────┘
```

### The four agents

| Agent | Role | Uses |
|---|---|---|
| **Planner** | Decomposes the topic into 2–4 non-overlapping sub-questions | LLM (JSON mode) |
| **Researcher** | Searches six providers, then reads the best sources | MCP tools only — no LLM |
| **Analyst** | Extracts decision-relevant findings per thread | LLM per thread |
| **Synthesizer** | Writes the cited Markdown report | LLM |

A run costs roughly **5–6 LLM calls** regardless of source count, because gathering evidence is
delegated to deterministic tools instead of the model.

---

## Engineering decisions & trade-offs

### 1. MCP as the single source of truth for tools

Tools are declared once in a registry with JSON Schema. Two consumers are generated from that
declaration:

- the **MCP JSON-RPC server** (`initialize`, `tools/list`, `tools/call`) at `POST /mcp`
- the **Gemini function declarations** used for multi-hop reasoning

The contract cannot drift between transports, and any external MCP client can drive the same tools the
internal agents use:

```bash
curl -s -X POST https://deepscope-api.vbuildlanka.workers.dev/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### 2. Federated search — and why provider choice had to be measured, not assumed

The original plan was DuckDuckGo HTML scraping. Every assumption about free search broke once the code
ran on a Worker rather than a laptop, because Cloudflare's shared egress IPs are treated very
differently. Measured from inside the Worker:

| Provider | Result from Worker IP |
|---|---|
| DuckDuckGo HTML / Lite | `202` with zero results (cloud IPs blocked) |
| `r.jina.ai` reader proxy | `429` (shared IP pool exhausted) |
| Mojeek | `403` |
| OpenAlex, SearX, Stack Exchange | `429` / `400` rate limited |
| **Bing RSS** | **`200` in ~140 ms, no key** |

Bing's RSS output became the general-web provider: direct destination URLs, a ~5 KB payload instead of
~120 KB of HTML, and a schema that will not break when CSS class names change. Bing HTML (whose results
are wrapped in `bing.com/ck/a?...&u=a1<base64url>` redirects that have to be decoded) and the reader
proxy remain as fallbacks. Alongside it: Wikipedia · DuckDuckGo Instant Answer · Hacker News · Stack
Exchange · arXiv · Crossref.

**Lesson worth stating plainly:** infrastructure choices have to be validated from the environment that
will actually run them.

### 3. Relevance: routing, weighting, and a must-match rule

Federation supplies breadth; precision needed real work. Searching *"honda fit gp4 rs"* originally
returned an astronomy paper on **RS Ophiuchi**, unrelated encyclopaedia articles, and Honda dealerships
near the datacentre. Four mechanisms fixed it:

1. **Intent routing.** arXiv and Crossref return *something* for any string, so querying them
   unconditionally injects nonsense into consumer questions. Provider families are now opt-in by signal,
   so a product lookup never reaches the academic corpora.
2. **Term weighting that respects codes.** A naive `length > 3` filter deletes exactly the tokens that
   matter: `gp4`, `rs`. Alphanumeric model codes score highest (×3), short spec codes next (×2), generic
   nouns are damped.
3. **Saturating coverage.** Relevance is `matched / (0.55 × total)` capped at 1.0. A plain
   `matched / total` ratio punished long sub-questions so hard that good sources fell below any usable
   threshold and searches returned nothing.
4. **A must-match rule.** When a query names a specific artefact, a hit that never mentions it is off
   topic no matter how many generic words it shares. This is what removed the dealership pages. Two
   distinct terms are required otherwise — a single shared word once surfaced *"Gulf of Mexico naming
   controversy"* for a React question.

Two further details mattered more than expected. Condensed keyword queries **preserve original word
order** — reordering by weight turned `honda fit gp4 rs` into `gp4 fit rs honda`, which Bing read as the
racing game *Grand Prix 4*. And when a query is too specific for any single page, an **entity recovery
pass** re-searches just the core entity (`honda fit gp4 rs`) rather than returning nothing.

Finally, sources are de-duplicated **per run, not per search**: research threads overlap heavily, and
without it every thread cited the same page and the report was grounded in a single URL.

*Trade-off:* less coverage than a paid API like Tavily, and lexical matching cannot recognise that
"Jaffna crab curry" answers a question about Sri Lankan fish curry. Zero cost, no keys, no vendor
account.

### 4. Scraping degrades in three stages

`scrape_content` tries, in order:

1. **Wikipedia plaintext extract API** — clean text, no HTML parsing
2. **Direct fetch** + readability-style extraction (main/article detection, chrome stripping)
3. **`r.jina.ai` reader proxy** — free, handles JS-heavy and bot-guarded pages

If all three fail, the search snippet is kept as degraded-but-usable evidence and the step is logged as
a warning. A page that cannot be read never fails the run.

### 5. Surviving Gemini's free tier — the key insight

The free tier is far tighter than the advertised 15 RPM suggests: in testing it allowed roughly
**one request every 15–20 seconds**, plus a hard daily cap. Naive retries cannot fix a daily cap.

Reading the 429 payload closely revealed the lever:

```
GenerateRequestsPerDayPerProjectPerModel-FreeTier
                                    ^^^^^^^^^^
```

Quota is metered **per model**, not per project. So the LLM layer has three defences:

1. **Model rotation** — a chain of six model ids. A 429 on one does not imply exhaustion; rotate.
   404 (model not available to new keys) rotates immediately.
2. **Exponential backoff with full jitter** — `random() * min(cap, base · 2ⁿ)` for transient 429/5xx.
3. **Deterministic local fallback** — when every model is exhausted, the pipeline keeps going:
   - planner → rule-based decomposition templates
   - analyst → TF-weighted **extractive summarisation** (query-term overlap + position bias)
   - synthesizer → assembles a cited Markdown report from the extracted findings

The result: **a run can never fail because of LLM quota.** It degrades to a lower-quality but still
cited, still useful report, and the UI labels exactly which engine produced each step
(`fallback engaged`). This is the difference between a demo and something that works on a Monday
morning when your quota is gone.

### 6. Long-running work on a short-lived runtime

Deep research takes minutes; a Worker invocation cannot. DeepScope models research as a **resumable
phase state machine** persisted in Postgres (`phase` + `cursor`), where each invocation advances as much
as an ~18s budget allows.

Continuation has three layers:

- **`waitUntil` in-process** — the initial request returns `202` immediately and keeps working in the
  background. (A Worker cannot reliably `fetch` its own hostname, so continuation deliberately avoids an
  HTTP hop — an early version stalled on exactly that.)
- **Polling doubles as the driver** — each UI poll nudges the run forward.
- **Cron trigger every minute** — sweeps runs whose lease lapsed, so a run finishes even if the browser
  is closed.

A **cooperative DB lease** (`locked_until`, claimed by conditional `UPDATE`) makes all three idempotent —
concurrent triggers can never double-process a run.

*Trade-off:* on paid infrastructure this would be Durable Objects, Vercel Pro functions, or AWS Step
Functions. The lease-plus-cursor pattern buys the same resumability for $0, at the cost of extra DB
round-trips.

### 7. Observability as a first-class feature

Every agent action is persisted as a step row with agent, phase, status, tool name, model, token counts,
and latency. The UI renders this as a live execution log. When something degrades you can see precisely
where and why — which is the whole point of an agentic system you intend to trust.

---

## What it produces

A run on *"Compare vector databases for retrieval-augmented generation"* yielded a ~6k-character report
with an executive summary, grouped key findings, analysis subsections, explicit open questions, and nine
numbered sources — including specific figures pulled from the papers (e.g. adding CPU cores reducing
query throughput by 30.67%; 16→256 workers yielding only 5.46× improvement).

Notably the analyst reported *"the provided sources do not contain specific data regarding ROI"* for one
thread rather than inventing an answer — grounding working as intended.

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18 + Vite, Cloudflare Pages | Static SPA, free CDN hosting |
| Backend | Cloudflare Workers + Hono | 100k free requests/day, edge latency |
| Database | Neon Serverless Postgres | Permanent free tier, scales to zero, HTTP driver works on Workers |
| LLM | Gemini via Google AI Studio | Free tier; rotated across six model ids |
| Tools | MCP (JSON-RPC 2.0) | Standard tool contract, externally callable |
| Search | 6 key-less public APIs | No keys, no cost, federated for resilience |

No Node.js built-ins are used in the Worker: JSON-only I/O, `fetch`, and the Neon HTTP driver.

---

## Running it in GitHub Codespaces

No local setup required — everything runs in the cloud.

### 1. Open a Codespace

From the repository: **Code ▸ Codespaces ▸ Create codespace on main**.
The devcontainer (`.devcontainer/devcontainer.json`) provisions Node 22 and runs `npm install`.

### 2. Get three free credentials

| Secret | Where | Notes |
|---|---|---|
| `DATABASE_URL` | [console.neon.tech](https://console.neon.tech) | Create a project, copy the **pooled** connection string |
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/app/apikey) | Free tier is enough |
| `INTERNAL_SECRET` | generate | `openssl rand -hex 24` (any random string) |

### 3. Create the schema

```bash
DATABASE_URL="postgresql://…" npm run migrate
```

### 4. Configure local secrets

Create `apps/api/.dev.vars` (git-ignored):

```env
DATABASE_URL=postgresql://…
GEMINI_API_KEY=…
INTERNAL_SECRET=…
```

### 5. Run both services

```bash
npm run dev:api    # Worker on :8787
npm run dev:web    # SPA on :5173  (second terminal)
```

Codespaces forwards both ports automatically. Set `apps/web/.env.local`:

```env
VITE_API_BASE=http://localhost:8787
```

> If you use the forwarded (public) URL for the SPA, point `VITE_API_BASE` at the forwarded
> **8787** URL and mark that port **Public** in the Ports panel.

### 6. Deploy (optional)

```bash
cd apps/api
npx wrangler secret put DATABASE_URL
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put INTERNAL_SECRET
npx wrangler deploy

# then the SPA
bash scripts/deploy-web.sh <CLOUDFLARE_API_TOKEN> https://<your-worker>.workers.dev deepscope
```

---

## Project layout

```
apps/
  api/                     Cloudflare Worker
    migrations/            SQL schema
    src/
      index.ts             routes, CORS, cron handler
      llm.ts               model rotation + jittered backoff
      fallback.ts          extractive summarisation, heuristic planning
      agents/
        orchestrator.ts    phase state machine + lease
        store.ts           persistence
      mcp/
        registry.ts        tool schemas (single source of truth)
        server.ts          JSON-RPC 2.0 MCP transport
        tools/search.ts    federated search
        tools/scrape.ts    3-stage extraction
  web/                     React SPA
packages/shared/           types shared by both apps
scripts/                   migrate.mjs, deploy-web.sh
```

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service + registered MCP tools |
| `POST` | `/api/research` | `{query, depth}` → `202 {runId}` |
| `GET` | `/api/research` | Recent runs |
| `GET` | `/api/research/:id` | Run, steps, threads, sources (also drives continuation) |
| `POST` | `/api/research/:id/advance` | Advance one budgeted slice |
| `GET`/`POST` | `/mcp` | MCP descriptor / JSON-RPC 2.0 |

---

## Scaling beyond the free tier

The free build is deliberately the constraint that shaped the design. With a budget:

| Concern | Free approach here | Paid upgrade |
|---|---|---|
| Reasoning quality | Gemini Flash rotation | Gemini Pro / Claude Opus for planning, Flash for extraction |
| Search quality | 6 federated free APIs | Tavily (agent-native) or BrightData |
| Long-running compute | Lease + cursor + cron | Durable Objects, Vercel Pro (5–30 min), AWS Step Functions |
| Observability | Step rows + UI log | Axiom / Sentry with token-cost and latency alerting |
| Throughput | Sequential threads | Parallel thread fan-out behind a queue |

---

## Limitations

- Relevance is lexical, not semantic: it cannot tell that "Jaffna crab curry" answers a question about
  Sri Lankan fish curry. A paid embedding re-ranker would close this gap.
- Free engines rate-limit shared cloud IPs unpredictably, so a given thread occasionally returns no
  sources. The pipeline reports that honestly rather than substituting unrelated pages.
- Threads run sequentially, so a deep run takes 2–4 minutes.
- No authentication — it is a public demo. Add auth before exposing a real key.
- The fallback report is cited but noticeably more mechanical than LLM synthesis.

---

*Built by **lathurshan** · **VBUILD™***
