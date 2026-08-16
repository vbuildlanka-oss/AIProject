# Lathurshan Muralitharan

**AI Engineer & IT Consultant**

Sri Lanka (Remote) · Working globally
[lath.worksl@gmail.com](mailto:lath.worksl@gmail.com) · +94 71 221 9298
Studio: [vbuild.dev](https://vbuildmain-v1.vercel.app) · GitHub: [vbuildlanka-oss](https://github.com/vbuildlanka-oss)

---

## Professional Summary

AI Engineer and IT Consultant who builds production LLM systems — not prompts. I design multi-agent
pipelines, tool-calling architectures, and the unglamorous machinery around them: retry and fallback
layers, resumable orchestration, evaluation harnesses, and observability that shows exactly where a run
degraded and why.

Two years inside the AI data supply chain at **xAI**, **Scale AI**, and **TELUS Digital** taught me what
model failure actually looks like at scale — hallucination patterns, edge cases, annotation drift,
guideline ambiguity. I now build on the other side of that lens, as founder of **VBUILD**, an independent
studio shipping AI agents, intelligent integrations, and custom software for clients.

I work the full width of the problem — architecture and engineering, then the consulting layer:
discovery, documentation, and translating technical constraints for non-technical stakeholders. Fully
remote, across time zones, since 2022.

---

## Core Competencies

| Domain | Capability |
|---|---|
| **Agentic AI** | Multi-agent orchestration, Model Context Protocol (MCP), tool/function calling, planner–executor patterns, resumable state machines |
| **LLM Engineering** | Prompt architecture, JSON-mode structured output, grounding & citation enforcement, model rotation, graceful degradation, token/latency budgeting |
| **Evaluation & Safety** | LLM output evaluation, red-teaming edge cases, RLHF-style human feedback loops, dataset validation, quality rubrics at scale |
| **Retrieval** | Federated search, relevance ranking & term weighting, semantic/embedding search (CLIP), de-duplication, three-stage content extraction |
| **Systems** | Edge/serverless architecture, serverless Postgres, cooperative DB leasing, cron reconciliation, idempotent workers, REST/JSON-RPC API design |
| **IT Consulting** | Technical discovery, systems troubleshooting, integration & workflow repair, SOPs and knowledge bases, stakeholder communication, ticket-based support |

---

## Technical Skills

**Languages** — TypeScript, JavaScript (ES2022+), Python, SQL, HTML/CSS

**AI & ML** — Model Context Protocol (MCP), Google Gemini, OpenAI, Anthropic Claude, Transformers.js,
CLIP, embeddings & vector search, RAG pipelines, extractive summarisation, function calling, structured
output, eval design

**Frameworks** — React 18, Next.js, Node.js, Hono, Vite, Tailwind CSS, GSAP, Three.js, Lenis

**Infrastructure** — Cloudflare Workers & Pages, Vercel, AWS, Neon Serverless Postgres, PostgreSQL,
Wrangler, Stripe, edge runtimes, cron triggers, CI/CD

**Practices** — Monorepo workspaces, TypeScript strict mode, schema-first tool contracts, observability
and structured logging, technical documentation, Git

---

## Selected Projects

### DeepScope — Multi-Agent Deep Research Orchestrator
`TypeScript · MCP · Cloudflare Workers · Hono · Neon Postgres · Gemini · React`
[Live](https://deepscope.pages.dev) · [Repository](https://github.com/vbuildlanka-oss/AIProject)

A research system that decomposes a question into focused threads, gathers evidence from the open web
through MCP tools, and synthesises a cited Markdown report — with the full agent trace streamed live to
the UI.

- Architected **four cooperating agents** (Planner, Researcher, Analyst, Synthesizer) behind a phase
  state machine, holding a full run to **~5–6 LLM calls** by delegating evidence gathering to
  deterministic tools rather than the model.
- Built an **MCP JSON-RPC 2.0 server** where tools are declared once with JSON Schema and generate both
  the external MCP transport and the Gemini function declarations — the contract cannot drift between
  consumers, and any third-party MCP client can drive the same tools.
- Engineered a **three-layer LLM resilience stack** — rotation across six model ids (free-tier quota is
  metered *per model*, not per project), exponential backoff with full jitter, and a deterministic local
  fallback (heuristic planning + TF-weighted extractive summarisation). A run can never fail on quota; it
  degrades to a lower-quality but still-cited report, and the UI labels which engine produced each step.
- Solved **long-running work on a short-lived runtime** by modelling research as a resumable
  `phase + cursor` state machine in Postgres, advanced by three redundant drivers (in-process
  `waitUntil`, UI polling, and a one-minute cron sweep) made idempotent by a **cooperative DB lease**.
- Designed **federated search across six key-less providers** after empirically measuring provider
  behaviour *from inside the Worker* (shared cloud egress IPs are treated very differently than a
  laptop), then raised precision with **intent routing, alphanumeric-aware term weighting, saturating
  coverage scoring, and a must-match rule** — eliminating a class of failure where a query for a car
  model returned astronomy papers and local dealerships.
- Instrumented every agent action with phase, tool, model, token counts, and latency, rendered as a live
  execution log — so degradation is always visible rather than silent. Entire system runs on a
  **$0 infrastructure budget**.

### Iris — Neural Photo Search
`CLIP · Transformers.js · React`
[Case study](https://vbuildmain-v1.vercel.app)

A semantic image search engine that retrieves photos from a plain-language description — no tags, no
filenames. Runs CLIP inference **entirely client-side** via Transformers.js, embedding images and query
text into a shared vector space so search happens with zero server cost and no photo ever leaving the
user's device.

### Beacon — Real-Time Website Auditor
`Node.js · Web Performance · Security Auditing`
[Case study](https://vbuildmain-v1.vercel.app)

A tool that scores any URL live across **performance, SEO, security, and best practices**, turning a
scattered set of audit heuristics into one actionable report. Built as a consulting asset — it gives
clients an evidence-based starting point instead of an opinion.

### Aura One — Spatial Computing Product Experience
`React · GSAP · Scroll Choreography · 3D`
[Live](https://aura-genesis-plum.vercel.app)

A high-fidelity 3D product launch experience for a fictional spatial-computing visor, structured as
**eight chaptered scenes** — design, internals, optics, immersion, specifications, finishes — driven by
scroll position with a persistent progress rail. An exploded 71-part component walkthrough and an
animated optical-path visualisation carry genuinely dense technical content (micro-OLED panel specs,
pancake optics, 12-camera sensing) without losing narrative pace. A study in making engineering detail
feel effortless.

### Shelby GT500 — Interactive 3D Parallax Experience
`GSAP · Lenis · Canvas`
[Case study](https://vbuildmain-v1.vercel.app)

A cinematic scroll-and-cursor-reactive web experience built on canvas sequencing with smooth-scroll
interpolation, tuned for sustained frame rate under continuous animation.

### Brew & Bloom — Scroll-Driven Marketing Site
`React · GSAP · Tailwind CSS`
[Case study](https://vbuildmain-v1.vercel.app)

A single-page site for a specialty coffee roastery, built around scroll-driven animation with a strong
conversion path.

---

## Professional Experience

### Founder & AI Engineer — VBUILD
*Independent AI & Software Studio · Remote, Global · 2025 – Present*

- Founded and run an independent studio delivering **AI agents, LLM integrations, custom software, and
  high-performance web products** end to end — strategy, architecture, engineering, and deployment.
- Own the full client lifecycle: discovery and scoping, technical architecture, weekly demo cadence,
  launch, and post-launch support.
- Ship production systems on **Cloudflare Workers, Vercel, and serverless Postgres**, with AI capability
  built on Gemini, OpenAI, and Anthropic models.
- Advise clients on **how deep AI integration should actually go** — where an agent adds leverage and
  where a deterministic tool is the correct, cheaper answer.

### IT Consultant & Technical Lead — LA Projects
*Self-Employed · Remote · Nov 2023 – Present*

- Deliver technical consulting and hands-on support across web platforms, software systems, and
  automation tooling for a distributed client base.
- Diagnose and resolve **system faults, third-party integration failures, and broken workflows**, from
  triage through root-cause fix.
- Introduce automation into manual client processes, reducing repeat support volume.
- Produce clear documentation, SOPs, and runbooks that let non-technical users operate confidently
  without escalation.

### AI Tutor / Model Evaluation Specialist — xAI
*Contract · Remote · Oct 2024 – Sep 2025*

- Evaluated and annotated **LLM-generated output** for factual accuracy, safety, reasoning quality, and
  real-world usability, directly shaping model behaviour through structured human feedback.
- Probed models for **failure modes and edge cases**, documenting reproducible cases with the precision
  needed for engineering follow-up — effectively applied red-teaming.
- Worked across **text, image, audio, and video** annotation workflows under strict, evolving guidelines.
- Collaborated with distributed research and operations teams to sharpen guidelines and improve pipeline
  throughput and data quality.

### Data Annotator / Quality Analyst — TELUS International AI Data Solutions
*Contract · Remote · Feb 2024 – Jan 2025*

- Labelled, validated, and QA-reviewed **large-scale training datasets** using internal annotation
  platforms.
- Diagnosed recurring data and process defects, driving measurable gains in labelling consistency and
  inter-annotator agreement.
- Fed structured feedback into guideline revisions, reducing downstream rework.

### Data Annotator, Technical Focus — Scale AI
*Freelance · Remote · Jan 2024 – Oct 2024*

- Handled **technically demanding annotation** including code debugging tasks and error classification.
- Reviewed structured and unstructured data against strict compliance and quality standards.
- Supported model performance through precise labelling and rigorous QA.

### Teaching Assistant, Technical Support — University of Waterloo
*Part-Time · Remote · Mar 2022 – Apr 2024*

- Supported students through technical issues on coursework platforms and development environments.
- Delivered structured explanations of technical concepts, building the habit of pitching depth to the
  audience — the same skill consulting runs on.

---

## Education

**Bachelor of Science (B.Sc.), Computer Science**
University of Waterloo · *transfer student* · Jan 2020 – Jun 2024

Foundation in systems, algorithms, software engineering, and applied problem-solving.

---

## Additional

Four years of fully remote, contract-based delivery across global teams, with strong asynchronous
written communication. Bias toward **measured decisions over assumed ones** — benchmark from the
environment that will actually run the code. Focus areas: agentic systems, MCP tooling, and edge
inference.
