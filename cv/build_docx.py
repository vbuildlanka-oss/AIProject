#!/usr/bin/env python3
"""Generate a clean, editable Word CV for Lathurshan Muralitharan."""

from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

INK       = RGBColor(0x14, 0x18, 0x1D)
INK_SOFT  = RGBColor(0x3C, 0x45, 0x50)
INK_MUTE  = RGBColor(0x6B, 0x76, 0x83)
ACCENT    = RGBColor(0x0F, 0x5C, 0x8C)

FONT = "Calibri"

doc = Document()

# ---------- page setup ----------
for s in doc.sections:
    s.top_margin = Inches(0.5)
    s.bottom_margin = Inches(0.5)
    s.left_margin = Inches(0.62)
    s.right_margin = Inches(0.62)

# ---------- base style ----------
normal = doc.styles["Normal"]
normal.font.name = FONT
normal.font.size = Pt(9.5)
normal.font.color.rgb = INK_SOFT
normal._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
pf = normal.paragraph_format
pf.space_after = Pt(0)
pf.space_before = Pt(0)
pf.line_spacing = 1.06


def _border(paragraph, size=6, color="14181D", kind="bottom"):
    p = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    el = OxmlElement(f"w:{kind}")
    el.set(qn("w:val"), "single")
    el.set(qn("w:sz"), str(size))
    el.set(qn("w:space"), "3")
    el.set(qn("w:color"), color)
    borders.append(el)
    p.append(borders)


def para(space_before=0, space_after=0, spacing=1.06):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = spacing
    return p


def run(p, text, size=9.5, bold=False, italic=False, color=INK_SOFT, font=FONT):
    r = p.add_run(text)
    r.font.name = font
    r.font.size = Pt(size)
    r.bold = bold
    r.italic = italic
    r.font.color.rgb = color
    r._element.rPr.rFonts.set(qn("w:eastAsia"), font)
    return r


def rich(p, segments, size=9.5, color=INK_SOFT):
    """segments: list of (text, bold) or (text, bold, italic)."""
    for seg in segments:
        text, bold = seg[0], seg[1]
        italic = seg[2] if len(seg) > 2 else False
        run(p, text, size=size, bold=bold, italic=italic,
            color=INK if bold else color)


def heading(text):
    p = para(space_before=11, space_after=5)
    run(p, text.upper(), size=8.5, bold=True, color=INK)
    for r in p.runs:
        r.font.all_caps = True
        rPr = r._element.get_or_add_rPr()
        sp = OxmlElement("w:spacing")
        sp.set(qn("w:val"), "30")
        rPr.append(sp)
    _border(p, size=4, color="C9D0D8")
    return p


def bullet(segments, size=9.5):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.space_before = Pt(0.5)
    p.paragraph_format.space_after = Pt(1.5)
    p.paragraph_format.line_spacing = 1.06
    p.paragraph_format.left_indent = Inches(0.21)
    p.paragraph_format.first_line_indent = Inches(-0.14)
    rich(p, segments, size=size)
    return p


def entry_head(title, at="", when=""):
    """Role/company left, dates right via a right-aligned tab stop."""
    p = para(space_before=7, space_after=0)
    from docx.enum.text import WD_TAB_ALIGNMENT
    usable = Inches(8.5 - 1.24)
    p.paragraph_format.tab_stops.add_tab_stop(usable, WD_TAB_ALIGNMENT.RIGHT)
    run(p, title, size=10.5, bold=True, color=INK)
    if at:
        run(p, at, size=10.5, bold=False, color=INK_MUTE)
    if when:
        run(p, "\t" + when, size=8.5, color=INK_MUTE)
    return p


def meta(text):
    p = para(space_before=1, space_after=0)
    run(p, text, size=9, italic=True, color=INK_MUTE)
    return p


def stack(text):
    p = para(space_before=2, space_after=0)
    run(p, text, size=8.5, color=ACCENT, font="Consolas")
    return p


def lede(segments, size=9.5):
    p = para(space_before=3, space_after=0)
    rich(p, segments, size=size)
    return p


# =========================================================
# HEADER
# =========================================================
p = para(space_after=1)
run(p, "Lathurshan Muralitharan", size=24, bold=True, color=INK)

p = para(space_after=3)
run(p, "AI Engineer & IT Consultant", size=11.5, bold=True, color=ACCENT)

p = para(space_after=0)
run(p, "Sri Lanka (Remote)  ·  Working globally  ·  lath.worksl@gmail.com  ·  "
       "+94 71 221 9298  ·  vbuild.dev  ·  github.com/vbuildlanka-oss",
    size=9, color=INK_SOFT)
_border(p, size=14, color="14181D")

# =========================================================
# SUMMARY
# =========================================================
heading("Professional Summary")

lede([("AI Engineer and IT Consultant who builds production LLM systems — not prompts. I design "
       "multi-agent pipelines, tool-calling architectures, and the unglamorous machinery around them: "
       "retry and fallback layers, resumable orchestration, evaluation harnesses, and observability that "
       "shows exactly where a run degraded and why.", False)])

lede([("Two years inside the AI data supply chain at ", False), ("xAI", True), (", ", False),
      ("Scale AI", True), (", and ", False), ("TELUS Digital", True),
      (" taught me what model failure actually looks like at scale — hallucination patterns, edge cases, "
       "annotation drift, guideline ambiguity. I now build on the other side of that lens, as founder of ",
       False),
      ("VBUILD", True),
      (", an independent studio shipping AI agents, intelligent integrations, and custom software for "
       "clients.", False)])

lede([("I work the full width of the problem — architecture and engineering, then the consulting layer: "
       "discovery, documentation, and translating technical constraints for non-technical stakeholders. "
       "Fully remote, across time zones, since 2022.", False)])

# =========================================================
# CORE COMPETENCIES
# =========================================================
heading("Core Competencies")

COMPS = [
    ("Agentic AI", "Multi-agent orchestration, Model Context Protocol (MCP), tool & function calling, "
                   "planner–executor patterns, resumable state machines"),
    ("LLM Engineering", "Prompt architecture, JSON-mode structured output, grounding & citation "
                        "enforcement, model rotation, graceful degradation, token & latency budgeting"),
    ("Evaluation & Safety", "LLM output evaluation, red-teaming edge cases, RLHF-style human feedback "
                            "loops, dataset validation, quality rubrics at scale"),
    ("Retrieval", "Federated search, relevance ranking & term weighting, semantic/embedding search "
                  "(CLIP), de-duplication, multi-stage content extraction"),
    ("Systems", "Edge & serverless architecture, serverless Postgres, cooperative DB leasing, cron "
                "reconciliation, idempotent workers, REST & JSON-RPC API design"),
    ("IT Consulting", "Technical discovery, systems troubleshooting, integration & workflow repair, "
                      "SOPs and knowledge bases, stakeholder communication, ticket-based support"),
]

t = doc.add_table(rows=0, cols=2)
t.alignment = WD_TABLE_ALIGNMENT.LEFT
t.autofit = False
for k, v in COMPS:
    row = t.add_row()
    row.cells[0].width = Inches(1.62)
    row.cells[1].width = Inches(5.62)

    cp = row.cells[0].paragraphs[0]
    cp.paragraph_format.space_before = Pt(2)
    cp.paragraph_format.space_after = Pt(2)
    cp.paragraph_format.line_spacing = 1.06
    run(cp, k, size=9.3, bold=True, color=INK)

    cp = row.cells[1].paragraphs[0]
    cp.paragraph_format.space_before = Pt(2)
    cp.paragraph_format.space_after = Pt(2)
    cp.paragraph_format.line_spacing = 1.06
    run(cp, v, size=9.3, color=INK_SOFT)

for cell in t.columns[0].cells:
    cell.width = Inches(1.62)
for cell in t.columns[1].cells:
    cell.width = Inches(5.62)

# =========================================================
# TECHNICAL SKILLS
# =========================================================
heading("Technical Skills")

SKILLS = [
    ("Languages", "TypeScript · JavaScript (ES2022+) · Python · SQL · HTML/CSS"),
    ("AI & ML", "Model Context Protocol (MCP) · Google Gemini · OpenAI · Anthropic Claude · "
                "Transformers.js · CLIP · Embeddings & vector search · RAG · Function calling · "
                "Structured output · Eval design"),
    ("Frameworks", "React 18 · Next.js · Node.js · Hono · Vite · Tailwind CSS · GSAP · Three.js · Lenis"),
    ("Infrastructure", "Cloudflare Workers & Pages · Vercel · AWS · Neon Serverless Postgres · "
                       "PostgreSQL · Wrangler · Stripe · Cron triggers · CI/CD"),
    ("Practices", "Monorepo workspaces · TypeScript strict mode · Schema-first tool contracts · "
                  "Observability & structured logging · Technical writing · Git"),
]
for k, v in SKILLS:
    p = para(space_before=2, space_after=0)
    run(p, k + "  ", size=9.3, bold=True, color=INK)
    run(p, v, size=9.3, color=INK_SOFT)

# =========================================================
# SELECTED PROJECTS
# =========================================================
heading("Selected Projects")

entry_head("DeepScope", " — Multi-Agent Deep Research Orchestrator")
stack("TypeScript · MCP · Cloudflare Workers · Hono · Neon Postgres · Gemini · React")
p = para(space_before=2, space_after=0)
run(p, "deepscope.pages.dev  ·  github.com/vbuildlanka-oss/AIProject", size=8.8, color=ACCENT)
lede([("A research system that decomposes a question into focused threads, gathers evidence from the open "
       "web through MCP tools, and synthesises a cited Markdown report — with the full agent trace "
       "streamed live to the UI.", False)])
bullet([("Architected ", False), ("four cooperating agents", True),
        (" (Planner, Researcher, Analyst, Synthesizer) behind a phase state machine, holding a full run "
         "to ", False), ("~5–6 LLM calls", True),
        (" by delegating evidence gathering to deterministic tools rather than the model.", False)])
bullet([("Built an ", False), ("MCP JSON-RPC 2.0 server", True),
        (" where tools are declared once with JSON Schema and generate both the external MCP transport "
         "and the Gemini function declarations — the contract cannot drift between consumers, and any "
         "third-party MCP client can drive the same tools.", False)])
bullet([("Engineered a ", False), ("three-layer LLM resilience stack", True),
        (": rotation across six model ids (free-tier quota is metered ", False),
        ("per model", False, True), (", not per project), exponential backoff with full jitter, and a "
         "deterministic local fallback using heuristic planning plus TF-weighted extractive "
         "summarisation. A run can never fail on quota — it degrades to a lower-quality but still-cited "
         "report, and the UI labels which engine produced each step.", False)])
bullet([("Solved ", False), ("long-running work on a short-lived runtime", True),
        (" by modelling research as a resumable phase + cursor state machine in Postgres, advanced by "
         "three redundant drivers (in-process waitUntil, UI polling, and a one-minute cron sweep) made "
         "idempotent by a ", False), ("cooperative DB lease", True), (".", False)])
bullet([("Designed ", False), ("federated search across six key-less providers", True),
        (" after empirically measuring provider behaviour ", False),
        ("from inside the Worker", False, True),
        (" (shared cloud egress IPs are treated very differently than a laptop), then raised precision "
         "with ", False),
        ("intent routing, alphanumeric-aware term weighting, saturating coverage scoring, and a "
         "must-match rule", True),
        (" — eliminating a class of failure where a query for a car model returned astronomy papers and "
         "local dealerships.", False)])
bullet([("Instrumented every agent action with phase, tool, model, token counts, and latency, rendered as "
         "a live execution log — so degradation is always visible rather than silent. Entire system runs "
         "on a ", False), ("$0 infrastructure budget", True), (".", False)])

entry_head("Iris", " — Neural Photo Search")
stack("CLIP · Transformers.js · React")
lede([("A semantic image search engine that retrieves photos from a plain-language description — no tags, "
       "no filenames. Runs CLIP inference ", False), ("entirely client-side", True),
      (" via Transformers.js, embedding images and query text into a shared vector space so search happens "
       "with zero server cost and no photo ever leaving the user's device.", False)])

entry_head("Beacon", " — Real-Time Website Auditor")
stack("Node.js · Web Performance · Security Auditing")
lede([("A tool that scores any URL live across ", False),
      ("performance, SEO, security, and best practices", True),
      (", turning a scattered set of audit heuristics into one actionable report. Built as a consulting "
       "asset — it gives clients an evidence-based starting point instead of an opinion.", False)])

entry_head("Aura One", " — Spatial Computing Product Experience")
stack("React · GSAP · Scroll Choreography · 3D")
p = para(space_before=2, space_after=0)
run(p, "aura-genesis-plum.vercel.app", size=8.8, color=ACCENT)
lede([("A high-fidelity 3D product launch experience for a spatial-computing visor, structured as ", False),
      ("eight chaptered scenes", True),
      (" — design, internals, optics, immersion, specifications, finishes — driven by scroll position with "
       "a persistent progress rail. An exploded 71-part component walkthrough and an animated optical-path "
       "visualisation carry genuinely dense technical content (micro-OLED panel specs, pancake optics, "
       "12-camera sensing) without losing narrative pace. A study in making engineering detail feel "
       "effortless.", False)])

entry_head("Shelby GT500", " — Interactive 3D Parallax Experience")
stack("GSAP · Lenis · Canvas")
lede([("A cinematic scroll-and-cursor-reactive web experience built on canvas sequencing with "
       "smooth-scroll interpolation, tuned for sustained frame rate under continuous animation.", False)])

entry_head("Brew & Bloom", " — Scroll-Driven Marketing Site")
stack("React · GSAP · Tailwind CSS")
lede([("A single-page site for a specialty coffee roastery, built around scroll-driven animation with a "
       "strong conversion path.", False)])

# =========================================================
# EXPERIENCE
# =========================================================
heading("Professional Experience")

entry_head("Founder & AI Engineer", " — VBUILD", "2025 – Present")
meta("Independent AI & Software Studio · Remote, Global")
bullet([("Founded and run an independent studio delivering ", False),
        ("AI agents, LLM integrations, custom software, and high-performance web products", True),
        (" end to end — strategy, architecture, engineering, and deployment.", False)])
bullet([("Own the full client lifecycle: discovery and scoping, technical architecture, weekly demo "
         "cadence, launch, and post-launch support.", False)])
bullet([("Ship production systems on ", False),
        ("Cloudflare Workers, Vercel, and serverless Postgres", True),
        (", with AI capability built on Gemini, OpenAI, and Anthropic models.", False)])
bullet([("Advise clients on ", False), ("how deep AI integration should actually go", True),
        (" — where an agent adds leverage and where a deterministic tool is the correct, cheaper "
         "answer.", False)])

entry_head("IT Consultant & Technical Lead", " — LA Projects", "Nov 2023 – Present")
meta("Self-Employed · Remote")
bullet([("Deliver technical consulting and hands-on support across web platforms, software systems, and "
         "automation tooling for a distributed client base.", False)])
bullet([("Diagnose and resolve ", False),
        ("system faults, third-party integration failures, and broken workflows", True),
        (", from triage through root-cause fix.", False)])
bullet([("Introduce automation into manual client processes, reducing repeat support volume.", False)])
bullet([("Produce clear documentation, SOPs, and runbooks that let non-technical users operate "
         "confidently without escalation.", False)])

entry_head("AI Tutor / Model Evaluation Specialist", " — xAI", "Oct 2024 – Sep 2025")
meta("Contract · Remote")
bullet([("Evaluated and annotated ", False), ("LLM-generated output", True),
        (" for factual accuracy, safety, reasoning quality, and real-world usability, directly shaping "
         "model behaviour through structured human feedback.", False)])
bullet([("Probed models for ", False), ("failure modes and edge cases", True),
        (", documenting reproducible cases with the precision needed for engineering follow-up — "
         "effectively applied red-teaming.", False)])
bullet([("Worked across ", False), ("text, image, audio, and video", True),
        (" annotation workflows under strict, evolving guidelines.", False)])
bullet([("Collaborated with distributed research and operations teams to sharpen guidelines and improve "
         "pipeline throughput and data quality.", False)])

entry_head("Data Annotator / Quality Analyst", " — TELUS International AI Data Solutions",
           "Feb 2024 – Jan 2025")
meta("Contract · Remote")
bullet([("Labelled, validated, and QA-reviewed ", False), ("large-scale training datasets", True),
        (" using internal annotation platforms.", False)])
bullet([("Diagnosed recurring data and process defects, driving measurable gains in labelling "
         "consistency and inter-annotator agreement.", False)])
bullet([("Fed structured feedback into guideline revisions, reducing downstream rework.", False)])

entry_head("Data Annotator, Technical Focus", " — Scale AI", "Jan 2024 – Oct 2024")
meta("Freelance · Remote")
bullet([("Handled ", False), ("technically demanding annotation", True),
        (" including code debugging tasks and error classification.", False)])
bullet([("Reviewed structured and unstructured data against strict compliance and quality "
         "standards.", False)])
bullet([("Supported model performance through precise labelling and rigorous QA.", False)])

entry_head("Teaching Assistant, Technical Support", " — University of Waterloo", "Mar 2022 – Apr 2024")
meta("Part-Time · Remote")
bullet([("Supported students through technical issues on coursework platforms and development "
         "environments.", False)])
bullet([("Delivered structured explanations of technical concepts, building the habit of pitching depth "
         "to the audience — the same skill consulting runs on.", False)])

# =========================================================
# EDUCATION
# =========================================================
heading("Education")
entry_head("Bachelor of Science (B.Sc.), Computer Science", "", "Jan 2020 – Jun 2024")
meta("University of Waterloo · transfer student")
lede([("Foundation in systems, algorithms, software engineering, and applied problem-solving.", False)])

# =========================================================
# ADDITIONAL
# =========================================================
heading("Additional")
lede([("Four years of fully remote, contract-based delivery across global teams, with strong asynchronous "
       "written communication. Bias toward ", False), ("measured decisions over assumed ones", True),
      (" — benchmark from the environment that will actually run the code. Focus areas: agentic systems, "
       "MCP tooling, and edge inference.", False)])

# ---------- properties ----------
doc.core_properties.title = "Lathurshan Muralitharan — CV"
doc.core_properties.author = "Lathurshan Muralitharan"
doc.core_properties.subject = "AI Engineer & IT Consultant"

OUT = "/projects/sandbox/AIProject/cv/Lathurshan-Muralitharan-CV.docx"
doc.save(OUT)
print("saved:", OUT)
