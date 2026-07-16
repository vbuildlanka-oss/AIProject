---
inclusion: always
---
### Coding Conventions and Constraints
* Environment: Cloudflare Workers (TypeScript, ES Modules, no Node.js built-ins) and Cloudflare Pages for the frontend.
* Database Client: Neon Serverless Postgres client with connection pooling optimized for serverless edge environments.
* AI Integration: Route all natural language decision-making payloads through the Gemini 2.5 Flash API via Google AI Studio.
* Mapping: Use Leaflet with OpenStreetMap tiles for all geolocation visualizations.
* AI Code Guardrails:
  1. Write highly compact, DRY code with zero boilerplate.
  2. Do not write comments explaining simple logic.
  3. Under no circumstances write unit test files unless explicitly requested.
  4. Never generate summary markdown files or explanations after writing code.
