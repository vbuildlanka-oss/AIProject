import { domainOf, type Phase } from "@deepscope/shared";
import { getSql, type Sql } from "../db";
import { num, type Env } from "../env";
import { callLlm, LlmUnavailable, parseJson } from "../llm";
import { extractiveSummary, heuristicPlan, heuristicReport, keywords } from "../fallback";
import { invokeTool } from "../mcp/registry";
import {
  bumpLlmCalls, claimRun, finishRun, getAllSources, getRun, getSourcesFor, getSubQuestions,
  insertSource, insertSubQuestion, logStep, markFallback, releaseRun, saveSourceContent,
  setCursor, setPhase, setSubQuestionStatus, type SourceRow,
} from "./store";

interface Ctx {
  env: Env;
  sql: Sql;
  runId: string;
}

const PLANNER_SYSTEM =
  "You are the planning agent in a multi-agent research system. You decompose a research topic into " +
  "focused, non-overlapping sub-questions that together give comprehensive coverage. " +
  "Prefer questions answerable from public sources. Respond with JSON only.";

const ANALYST_SYSTEM =
  "You are the analyst agent. You read raw source excerpts and extract only the factual, " +
  "decision-relevant findings that answer the given sub-question. Be specific and cite nothing - " +
  "citation happens downstream. Respond with JSON only.";

const SYNTH_SYSTEM =
  "You are the synthesis agent. You write a rigorous, well-structured research report in GitHub-flavoured " +
  "Markdown. You must ground every claim in the supplied findings, note disagreements, and never invent sources.";

/* ------------------------------------------------------------------ phase 1 */

async function runPlanner(ctx: Ctx): Promise<Phase> {
  const { sql, env, runId } = ctx;
  const run = await getRun(sql, runId);
  if (!run) throw new Error("run_not_found");
  const max = Math.max(2, Math.min(num(env.MAX_SUB_QUESTIONS, 4), run.depth));

  await logStep(sql, runId, {
    agent: "orchestrator", phase: "plan", title: "Research run started",
    detail: `Query: "${run.query}" · target ${max} research threads`,
  });

  const prompt =
    `Decompose this research topic into exactly ${max} focused sub-questions.\n\n` +
    `TOPIC: ${run.query}\n\n` +
    `Return JSON: {"sub_questions":[{"question":"...","rationale":"why this matters"}]}`;

  const started = Date.now();
  try {
    const res = await callLlm(env, prompt, { json: true, system: PLANNER_SYSTEM, maxOutputTokens: 900 });
    await bumpLlmCalls(sql, runId);
    const parsed = parseJson<{ sub_questions?: { question?: string; rationale?: string }[] }>(res.text);
    const list = (parsed?.sub_questions ?? [])
      .map((s) => ({ question: String(s.question ?? "").trim(), rationale: String(s.rationale ?? "").trim() }))
      .filter((s) => s.question.length > 8)
      .slice(0, max);
    if (!list.length) throw new LlmUnavailable("planner_empty");

    for (const [i, s] of list.entries()) await insertSubQuestion(sql, runId, i, s.question, s.rationale || null);
    await logStep(sql, runId, {
      agent: "planner", phase: "plan", title: `Decomposed into ${list.length} research threads`,
      detail: list.map((s, i) => `${i + 1}. ${s.question}`).join("\n"),
      model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, latencyMs: Date.now() - started,
    });
  } catch (e) {
    if (!(e instanceof LlmUnavailable)) throw e;
    const list = heuristicPlan(run.query, max);
    for (const [i, s] of list.entries()) await insertSubQuestion(sql, runId, i, s.question, s.rationale);
    await markFallback(sql, runId);
    await logStep(sql, runId, {
      agent: "planner", phase: "plan", title: `Decomposed into ${list.length} threads (deterministic fallback)`,
      detail: `LLM unavailable (${e.detail}). Used rule-based decomposition.\n` +
        list.map((s, i) => `${i + 1}. ${s.question}`).join("\n"),
      status: "warn", latencyMs: Date.now() - started,
    });
  }
  return "search";
}

/* ------------------------------------------------------------------ phase 2 */

async function runSearch(ctx: Ctx): Promise<Phase> {
  const { sql, env, runId } = ctx;
  const run = await getRun(sql, runId);
  if (!run) throw new Error("run_not_found");
  const subs = await getSubQuestions(sql, runId);
  const idx = run.cursor;
  if (idx >= subs.length) return "scrape";

  const sub = subs[idx];
  const limit = Math.max(2, num(env.SOURCES_PER_QUESTION, 3));
  const started = Date.now();
  try {
    // Ask for extra candidates so run-level de-duplication still leaves choices.
    const { data, summary } = await invokeTool("search_web", { query: sub.question, limit: limit + 4 });
    const hits = (data as { hits: { url: string; title: string; snippet: string; provider: string }[] }).hits ?? [];

    // Threads overlap, so the same page is often the top hit for several of
    // them. Without run-level de-duplication every thread cites one URL and the
    // report ends up grounded in a single page.
    const existing = new Set(
      (await getAllSources(sql, runId)).map((s) => s.url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase())
    );
    let added = 0;
    for (const h of hits) {
      if (added >= limit) break;
      const key = h.url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
      if (existing.has(key)) continue;
      existing.add(key);
      await insertSource(sql, runId, sub.id, {
        url: h.url, title: h.title || domainOf(h.url), snippet: h.snippet ?? "",
        provider: h.provider, domain: domainOf(h.url),
      });
      added++;
    }
    await setSubQuestionStatus(sql, sub.id, "searched");
    await logStep(sql, runId, {
      agent: "researcher", phase: "search",
      title: `Added ${added} new source(s) · thread ${idx + 1}/${subs.length}`,
      detail: `${sub.question}\n${summary}` +
        (added < hits.length ? `\n${hits.length - added} duplicate(s) already cited by another thread` : ""),
      toolName: "search_web",
      status: added ? "ok" : "warn", latencyMs: Date.now() - started,
    });
  } catch (e) {
    await setSubQuestionStatus(sql, sub.id, "searched");
    await logStep(sql, runId, {
      agent: "researcher", phase: "search", title: `Search failed · thread ${idx + 1}/${subs.length}`,
      detail: (e as Error).message, toolName: "search_web", status: "error", latencyMs: Date.now() - started,
    });
  }

  const next = idx + 1;
  if (next >= subs.length) { await setPhase(sql, runId, "scrape", 0); return "scrape"; }
  await setCursor(sql, runId, next);
  return "search";
}

/* ------------------------------------------------------------------ phase 3 */

async function runScrape(ctx: Ctx): Promise<Phase> {
  const { sql, runId } = ctx;
  const run = await getRun(sql, runId);
  if (!run) throw new Error("run_not_found");
  const pending = (await getAllSources(sql, runId)).filter((s) => !s.fetched);
  if (!pending.length) { await setPhase(sql, runId, "analyze", 0); return "analyze"; }

  // Read a couple of sources per tick to stay inside the CPU budget.
  const batch = pending.slice(0, 2);
  for (const src of batch) {
    const started = Date.now();
    try {
      const { data } = await invokeTool("scrape_content", { url: src.url, max_chars: 6000 });
      const r = data as { text: string; chars: number; strategy: string; title?: string };
      await saveSourceContent(sql, src.id, r.text);
      await logStep(sql, runId, {
        agent: "researcher", phase: "scrape", title: `Read ${src.domain} (${r.chars.toLocaleString()} chars)`,
        detail: `${src.title}\n${src.url}\nstrategy: ${r.strategy}`, toolName: "scrape_content",
        latencyMs: Date.now() - started,
      });
    } catch (e) {
      // Keep the snippet as a degraded but usable evidence payload.
      await saveSourceContent(sql, src.id, src.snippet ?? "");
      await logStep(sql, runId, {
        agent: "researcher", phase: "scrape", title: `Could not read ${src.domain} · using snippet`,
        detail: `${src.url}\n${(e as Error).message}`, toolName: "scrape_content",
        status: "warn", latencyMs: Date.now() - started,
      });
    }
  }
  const left = pending.length - batch.length;
  if (left <= 0) { await setPhase(sql, runId, "analyze", 0); return "analyze"; }
  return "scrape";
}

/* ------------------------------------------------------------------ phase 4 */

function evidenceBlock(sources: SourceRow[], perSource = 1800): string {
  return sources
    .map((s, i) => `[S${i + 1}] ${s.title} (${s.domain})\n${(s.content ?? s.snippet ?? "").slice(0, perSource)}`)
    .join("\n\n---\n\n");
}

async function runAnalyst(ctx: Ctx): Promise<Phase> {
  const { sql, env, runId } = ctx;
  const run = await getRun(sql, runId);
  if (!run) throw new Error("run_not_found");
  const subs = await getSubQuestions(sql, runId);
  const idx = run.cursor;
  if (idx >= subs.length) { await setPhase(sql, runId, "synthesize", 0); return "synthesize"; }

  const sub = subs[idx];
  const sources = (await getSourcesFor(sql, sub.id)).filter((s) => (s.content ?? s.snippet ?? "").length > 40);
  const started = Date.now();

  if (!sources.length) {
    await setSubQuestionStatus(sql, sub.id, "analyzed", null);
    await logStep(sql, runId, {
      agent: "analyst", phase: "analyze", title: `No usable evidence · thread ${idx + 1}/${subs.length}`,
      detail: sub.question, status: "warn",
    });
  } else {
    const prompt =
      `SUB-QUESTION: ${sub.question}\n\nSOURCE EXCERPTS:\n${evidenceBlock(sources)}\n\n` +
      `Extract the 3-6 most important findings that answer the sub-question. ` +
      `Return JSON: {"findings":["...","..."]}`;
    try {
      const res = await callLlm(env, prompt, { json: true, system: ANALYST_SYSTEM, maxOutputTokens: 1000 });
      await bumpLlmCalls(sql, runId);
      const parsed = parseJson<{ findings?: string[] }>(res.text);
      const findings = (parsed?.findings ?? []).map((f) => String(f).trim()).filter((f) => f.length > 20);
      if (!findings.length) throw new LlmUnavailable("analyst_empty");
      await setSubQuestionStatus(sql, sub.id, "analyzed", findings.join("\n"));
      await logStep(sql, runId, {
        agent: "analyst", phase: "analyze", title: `Extracted ${findings.length} findings · thread ${idx + 1}/${subs.length}`,
        detail: `${sub.question}\n\n${findings.map((f) => `• ${f}`).join("\n")}`,
        model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, latencyMs: Date.now() - started,
      });
    } catch (e) {
      if (!(e instanceof LlmUnavailable)) throw e;
      const corpus = sources.map((s) => s.content ?? s.snippet ?? "").join("\n\n");
      const picked = extractiveSummary(corpus, sub.question, 5);
      await setSubQuestionStatus(sql, sub.id, "analyzed", picked.join("\n"));
      await markFallback(sql, runId);
      await logStep(sql, runId, {
        agent: "analyst", phase: "analyze",
        title: `Extracted ${picked.length} findings (extractive fallback) · thread ${idx + 1}/${subs.length}`,
        detail: `LLM unavailable (${e.detail}). Used TF-weighted extractive summarisation.\n\n` +
          picked.map((f) => `• ${f}`).join("\n"),
        status: "warn", latencyMs: Date.now() - started,
      });
    }
  }

  const next = idx + 1;
  if (next >= subs.length) { await setPhase(sql, runId, "synthesize", 0); return "synthesize"; }
  await setCursor(sql, runId, next);
  return "analyze";
}

/* ------------------------------------------------------------------ phase 5 */

async function runSynthesizer(ctx: Ctx): Promise<Phase> {
  const { sql, env, runId } = ctx;
  const run = await getRun(sql, runId);
  if (!run) throw new Error("run_not_found");
  const subs = await getSubQuestions(sql, runId);
  const allSources = await getAllSources(sql, runId);
  const started = Date.now();

  const citations = allSources.map((s, i) => `[${i + 1}] ${s.title || s.domain} — ${s.url}`).join("\n");
  const threads = subs
    .map((s, i) => `## Thread ${i + 1}: ${s.question}\nFindings:\n${s.findings || "(none)"}`)
    .join("\n\n");

  const prompt =
    `RESEARCH TOPIC: ${run.query}\n\n${threads}\n\nAVAILABLE SOURCES:\n${citations}\n\n` +
    `Write the final research report in Markdown with this structure:\n` +
    `# (title)\n## Executive Summary (3-5 sentences)\n## Key Findings (bullets, grouped)\n` +
    `## Analysis (2-4 short subsections)\n## Open Questions & Limitations\n## Sources (numbered list of the URLs above)\n\n` +
    `Cite sources inline as [1], [2] matching the numbering above. Do not invent sources or facts.`;

  try {
    const res = await callLlm(env, prompt, { system: SYNTH_SYSTEM, maxOutputTokens: 3200, temperature: 0.4 });
    await bumpLlmCalls(sql, runId);
    let md = res.text.replace(/^\s*```(?:markdown)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
    if (md.length < 200) throw new LlmUnavailable("synth_short");
    md += `\n\n---\n\n*Generated by DeepScope · ${res.model} · VBUILD™*`;
    await logStep(sql, runId, {
      agent: "synthesizer", phase: "synthesize", title: "Final report synthesised",
      detail: `${md.length.toLocaleString()} chars · ${allSources.length} sources · model ${res.model}`,
      model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, latencyMs: Date.now() - started,
    });
    await finishRun(sql, runId, "completed", md, null);
  } catch (e) {
    if (!(e instanceof LlmUnavailable)) throw e;
    const md = heuristicReport(
      run.query,
      subs.map((s) => ({ question: s.question, findings: s.findings })),
      allSources.map((s) => ({ title: s.title, url: s.url, domain: s.domain }))
    );
    await markFallback(sql, runId);
    await logStep(sql, runId, {
      agent: "synthesizer", phase: "synthesize", title: "Report assembled (deterministic fallback)",
      detail: `LLM unavailable (${e.detail}). Composed cited report from extracted findings. ` +
        `Themes: ${keywords(subs.map((s) => s.findings ?? "").join(" "), 6).join(", ")}`,
      status: "warn", latencyMs: Date.now() - started,
    });
    await finishRun(sql, runId, "completed", md, null);
  }
  return "done";
}

/* --------------------------------------------------------------- driver */

const HANDLERS: Record<Exclude<Phase, "done">, (c: Ctx) => Promise<Phase>> = {
  plan: runPlanner,
  search: runSearch,
  scrape: runScrape,
  analyze: runAnalyst,
  synthesize: runSynthesizer,
};

/**
 * Advances a run for as long as the CPU budget allows, then reports whether
 * more work remains. Callers re-invoke to continue, which keeps every single
 * Worker invocation well inside free-tier limits while allowing the overall
 * research task to run for minutes.
 */
export async function advanceRun(env: Env, runId: string): Promise<{ done: boolean; phase: Phase; busy?: boolean }> {
  const sql = getSql(env);
  const budget = num(env.STEP_BUDGET_MS, 18000);
  const maxSteps = num(env.MAX_STEPS, 80);
  const ctx: Ctx = { env, sql, runId };

  let run = await getRun(sql, runId);
  if (!run) return { done: true, phase: "done" };
  if (run.status === "completed" || run.status === "failed") return { done: true, phase: run.phase };

  // Cooperative lease: only one invocation advances a run at a time.
  const leaseSeconds = Math.ceil(budget / 1000) + 12;
  if (!(await claimRun(sql, runId, leaseSeconds))) {
    return { done: false, phase: run.phase, busy: true };
  }

  const deadline = Date.now() + budget;
  let guard = 0;
  let phase = run.phase;
  try {
    while (phase !== "done" && Date.now() < deadline && guard < maxSteps) {
      guard++;
      const handler = HANDLERS[phase as Exclude<Phase, "done">];
      if (!handler) break;
      const next = await handler(ctx);
      if (next !== phase) {
        // Phase transitions inside handlers already persist; keep state aligned.
        const fresh = await getRun(sql, runId);
        if (fresh && fresh.phase !== next && fresh.status === "running") await setPhase(sql, runId, next, 0);
        phase = next;
      }
      if (phase === "done") break;
    }
  } catch (e) {
    const msg = (e as Error).message?.slice(0, 500) ?? "unknown_error";
    await logStep(sql, runId, {
      agent: "orchestrator", phase, title: "Run failed", detail: msg, status: "error",
    });
    await finishRun(sql, runId, "failed", null, msg);
    await releaseRun(sql, runId);
    return { done: true, phase: "done" };
  }

  await releaseRun(sql, runId);
  run = await getRun(sql, runId);
  const done = !run || run.status === "completed" || run.status === "failed" || run.phase === "done";
  return { done, phase: run?.phase ?? "done" };
}

/** Cron entry point: resumes any run whose lease lapsed (e.g. browser closed). */
export async function sweepStalledRuns(env: Env, limit = 3): Promise<number> {
  const sql = getSql(env);
  const { findStalledRuns } = await import("./store");
  const stalled = await findStalledRuns(sql, limit);
  for (const r of stalled) await advanceRun(env, r.id);
  return stalled.length;
}
