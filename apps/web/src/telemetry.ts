import type { RunView, StepLog, TelemetryEvent } from "@seswo/shared";
import { api } from "./api";

type Handler = (ev: TelemetryEvent) => void;
export interface NodeMeta { label: string; type: string }

export function subscribe(runId: string, onEvent: Handler): () => void {
  const es = new EventSource(api.telemetryUrl(runId));
  const parse = (e: MessageEvent, type: TelemetryEvent["type"]) => {
    try { onEvent({ type, ...JSON.parse(e.data) } as TelemetryEvent); } catch { /* ignore */ }
  };
  es.addEventListener("run.snapshot", (e) => parse(e as MessageEvent, "run.snapshot"));
  es.addEventListener("step", (e) => parse(e as MessageEvent, "step"));
  es.addEventListener("run.done", (e) => { parse(e as MessageEvent, "run.done"); es.close(); });
  es.onerror = () => es.close();
  return () => es.close();
}

const esc = (v: unknown) => String(v).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const nice = (s: string) => s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function outputLabel(output: unknown): string | null {
  if (output && typeof output === "object" && "label" in output) {
    const l = (output as { label: unknown }).label;
    if (typeof l === "string" && l) return l;
  }
  return null;
}

function outputVia(output: unknown): string | null {
  if (output && typeof output === "object" && "via" in output) {
    const v = (output as { via: unknown }).via;
    if (v === "gemini") return "Gemini 2.5 Flash";
    if (v === "fallback") return "local classifier";
  }
  return null;
}

function outputSentiment(output: unknown): number | null {
  if (output && typeof output === "object" && "sentiment" in output) {
    const s = (output as { sentiment: unknown }).sentiment;
    if (typeof s === "number") return s;
  }
  return null;
}

const TONE_ICON: Record<string, string> = { pos: "&#128522;", neg: "&#128542;", neutral: "&#128528;" };

function sentimentMeter(sentiment: number, tone: string): string {
  const pct = Math.max(0, Math.min(100, ((sentiment + 1) / 2) * 100));
  return `<div class="meter">
    <div class="meter-track"><div class="meter-marker ${tone}" style="left:${pct.toFixed(1)}%"></div></div>
    <div class="meter-scale"><span>&minus;1 Negative</span><span>0 Neutral</span><span>+1 Positive</span></div>
  </div>`;
}

function resultBanner(display: StepLog[], meta: Map<string, NodeMeta>, done: boolean): string {
  const rev = [...display].reverse();
  const ai = rev.find((s) => meta.get(s.node_id)?.type === "ai_classify" && s.status === "succeeded")
    ?? rev.find((s) => s.sentiment != null)
    ?? rev.find((s) => outputLabel(s.output));
  const terminals = display.filter((s) => meta.get(s.node_id)?.type === "terminal" && s.status === "succeeded");
  const failedStep = display.find((s) => s.status === "failed");

  if (failedStep) {
    const name = meta.get(failedStep.node_id)?.label ?? failedStep.node_id;
    return `<div class="verdict fail">
      <div class="verdict-hero"><div class="verdict-icon">&#9888;&#65039;</div>
      <div class="verdict-text"><div class="verdict-word">Failed</div>
      <div class="verdict-label">at ${esc(name)}${failedStep.error ? ` &mdash; ${esc(failedStep.error)}` : ""}</div></div></div>
    </div>`;
  }
  if (!ai && !terminals.length) return "";

  const label = ai ? outputLabel(ai.output) : null;
  const via = ai ? outputVia(ai.output) : null;
  const sentiment = ai ? (ai.sentiment ?? outputSentiment(ai.output)) : null;
  const tone = sentiment == null ? "neutral" : sentiment >= 0.2 ? "pos" : sentiment <= -0.2 ? "neg" : "neutral";
  const toneWord = tone === "pos" ? "Positive" : tone === "neg" ? "Negative" : "Neutral";
  const outcomeNames = terminals.map((t) => nice(meta.get(t.node_id)?.label ?? t.node_id));
  const outcome = outcomeNames.length ? outcomeNames.join(", ") : done ? "Completed" : "In progress";
  const scoreStr = sentiment != null ? `${sentiment > 0 ? "+" : ""}${Number(sentiment).toFixed(2)}` : "";

  return `<div class="verdict ${tone}">
    <div class="verdict-hero">
      <div class="verdict-icon">${TONE_ICON[tone]}</div>
      <div class="verdict-text">
        <div class="verdict-word">${toneWord}</div>
        ${label && nice(label).toLowerCase() !== toneWord.toLowerCase() ? `<div class="verdict-label">${esc(nice(label))}</div>` : ""}
      </div>
      ${scoreStr ? `<div class="verdict-score">${scoreStr}</div>` : ""}
    </div>
    ${sentiment != null ? sentimentMeter(sentiment, tone) : ""}
    <div class="verdict-meta">
      <span>Path taken <b>${esc(outcome)}</b></span>
      ${via ? `<span>Classified by <b>${esc(via)}</b></span>` : ""}
    </div>
  </div>`;
}

export function renderTimeline(container: HTMLElement, run: RunView | null, steps: StepLog[], meta: Map<string, NodeMeta> = new Map()) {
  const dedupe = new Map<string, StepLog>();
  for (const s of steps) {
    const key = `${s.node_id}_${s.seq}`;
    const existing = dedupe.get(key);
    if (!existing || s.status === "succeeded" || s.status === "failed" || (s.status === "retrying" && existing.status === "started"))
      dedupe.set(key, s);
  }
  const display = [...dedupe.values()].sort((a, b) => a.seq - b.seq);
  const done = run?.status === "completed" || run?.status === "failed";
  const status = run ? `<span class="badge ${run.status}">${run.status}</span>` : "";
  const banner = display.length ? resultBanner(display, meta, done) : "";

  const rows = display.map((s) => {
    const m = meta.get(s.node_id);
    const name = m?.label ? nice(m.label) : s.node_id;
    const lbl = outputLabel(s.output);
    const sv = s.sentiment ?? outputSentiment(s.output);
    const tone = sv == null ? "" : sv >= 0.2 ? "pos" : sv <= -0.2 ? "neg" : "neutral";
    return `
    <div class="step ${s.status}">
      <span class="dot"></span>
      <b>#${s.seq} ${esc(name)}</b>
      ${m?.type ? `<span class="ntype" data-type="${m.type}">${m.type}</span>` : ""}
      <span class="badge ${s.status}">${s.status}${s.attempt > 1 ? ` a${s.attempt}` : ""}</span>
      ${lbl && m?.type === "ai_classify" ? `<span class="ai-label">${esc(nice(lbl))}</span>` : ""}
      ${s.sentiment != null ? `<span class="sent ${tone}">${Number(s.sentiment).toFixed(2)}</span>` : ""}
      ${s.error ? `<span class="err">${esc(s.error)}</span>` : ""}
    </div>`;
  }).join("");

  container.innerHTML = `<div class="tl-head">Run ${status}</div>${banner}${rows || '<div class="muted">No steps yet.</div>'}`;
}
