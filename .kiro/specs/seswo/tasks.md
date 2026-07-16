# Implementation Plan

- [ ] 1. Scaffold monorepo and shared types
  - Create `apps/api` (Cloudflare Worker) and `apps/web` (Cloudflare Pages SPA) with a shared `packages/shared` for types and the workflow-graph model.
  - Add `wrangler.toml` for the Worker, Vite config for the SPA, and root TypeScript project references (ES modules, no Node built-ins).
  - Define shared TypeScript types: `WorkflowNode`, `WorkflowEdge`, `EdgeCondition`, `NodeResult`, `TelemetryEvent`, `Env`.
  - _Requirements: 9.1, 9.2_

- [ ] 2. Provision Neon schema and DB client
  - [ ] 2.1 Author SQL migration for `users`, `profiles`, `refresh_tokens`, `workflows`, `workflow_versions`, `runs`, `step_logs` per design.
    - _Requirements: 3.1, 8.1, 9.2_
  - [ ] 2.2 Implement `db` module using `@neondatabase/serverless` with a pooled client factory and typed query helpers.
    - _Requirements: 9.2, 9.3_

- [ ] 3. Implement Web Crypto primitives
  - Implement PBKDF2 password hashing/verification and HS256 JWT sign/verify using `crypto.subtle` only.
  - _Requirements: 1.1, 1.6_

- [ ] 4. Build auth router with JWT rotation
  - [ ] 4.1 Implement register and login issuing access (<=15m) + refresh (<=7d, family+jti).
    - _Requirements: 1.1, 1.2_
  - [ ] 4.2 Implement refresh rotation and reuse detection (revoke family on reused jti).
    - _Requirements: 1.3, 1.4_
  - [ ] 4.3 Implement auth middleware returning 401 for missing/invalid access tokens; add logout.
    - _Requirements: 1.5_

- [ ] 5. Implement workflow CRUD and versioning API
  - [ ] 5.1 Implement create/list/get/update/delete with user-scoped ownership (403 on foreign access).
    - _Requirements: 3.1, 3.4_
  - [ ] 5.2 On update, persist a new `workflow_versions` row and bump `latest_version`.
    - _Requirements: 3.2_
  - [ ] 5.3 Add server-side graph validation (unreachable nodes, dangling edges) shared with the editor.
    - _Requirements: 2.4_

- [ ] 6. Implement trigger intake with non-blocking dispatch
  - Validate payload (400 on failure, no run created), enforce idempotency key uniqueness, insert `run` bound to the workflow version, return 202 with `runId`, and dispatch the engine via `ctx.waitUntil`.
  - _Requirements: 4.1, 4.6, 3.3_

- [ ] 7. Build the execution engine core
  - [ ] 7.1 Implement graph traversal, edge-condition evaluation, and the executor registry.
    - _Requirements: 4.2_
  - [ ] 7.2 Persist per-node `step_logs` (started/succeeded/failed) with timing and I/O.
    - _Requirements: 4.3, 8.1_
  - [ ] 7.3 Implement bounded exponential-backoff retries and error-path routing.
    - _Requirements: 4.4_
  - [ ] 7.4 Implement terminal detection, run completion/failure, and the max-steps loop guard.
    - _Requirements: 4.5_

- [ ] 8. Implement node executors
  - [ ] 8.1 Implement `http`, `transform`, `delay`, `terminal`, and `branch` executors.
    - _Requirements: 4.2_
  - [ ] 8.2 Implement `ai_classify` executor calling Gemini 2.5 Flash with structured JSON output and schema validation.
    - _Requirements: 6.1, 6.4_
  - [ ] 8.3 Implement sentiment-threshold edge routing consuming `NodeResult.sentiment`.
    - _Requirements: 6.2_
  - [ ] 8.4 Handle Gemini errors/malformed output (retry, error-path, fail-closed on missing key).
    - _Requirements: 6.3, 6.5_
  - [ ] 8.5 Implement `geolocate` executor persisting resolved coordinates to `step_logs.geo`.
    - _Requirements: 7.2_

- [ ] 9. Implement SSE telemetry hub
  - [ ] 9.1 Implement per-run subscription emitting an immediate snapshot then live step events; close on terminal state.
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 9.2 Add heartbeat comments and clean resource release on client disconnect.
    - _Requirements: 5.4, 5.5_
  - [ ] 9.3 Wire engine state transitions to the telemetry hub.
    - _Requirements: 5.2_

- [ ] 10. Implement run history/logging API
  - Implement `GET /runs/:id` (run + ordered steps), `GET /workflows/:id/runs` (paginated), with ownership checks (403 on foreign access).
  - _Requirements: 8.2, 8.3, 8.4_

- [ ] 11. Build the SPA node editor
  - [ ] 11.1 Implement the drag-and-drop canvas: add/position/connect/delete nodes and edges.
    - _Requirements: 2.1, 2.2_
  - [ ] 11.2 Implement per-node config panels and edge-condition editing (incl. sentiment thresholds).
    - _Requirements: 2.2, 6.2_
  - [ ] 11.3 Implement save/load with graph serialization and exact position/config restoration.
    - _Requirements: 2.3, 2.5_
  - [ ] 11.4 Surface client-side validation warnings (unreachable/dangling, invalid geo).
    - _Requirements: 2.4, 7.3_

- [ ] 12. Build the telemetry dashboard and map
  - [ ] 12.1 Implement `EventSource` subscription rendering a live step timeline and status badges.
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 12.2 Implement the Leaflet + OpenStreetMap view for geolocation nodes and live geo step results.
    - _Requirements: 7.1, 7.4_

- [ ] 13. Implement the API client with transparent token refresh
  - Implement a fetch wrapper attaching the access token and auto-refreshing on 401 via the refresh endpoint.
  - _Requirements: 1.3, 1.5_

- [ ] 14. Wire configuration, secrets, and CORS
  - Configure Worker secrets (`JWT_SECRET`, `GEMINI_API_KEY`, `DATABASE_URL`) as bindings; restrict CORS to the Pages origin; ensure no secrets are committed.
  - _Requirements: 6.5, 9.4_

- [ ] 15. Cold-start and end-to-end verification
  - Verify trigger handler entry-to-response <100ms (deferring work to `waitUntil`), then run an end-to-end workflow (auth -> save -> trigger -> SSE -> logs) against a Neon dev branch via `wrangler dev`.
  - _Requirements: 4.1, 9.3_
