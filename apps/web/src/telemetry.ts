import type { RunView, StepLog, TelemetryEvent } from "@seswo/shared";
import { api } from "./api";

type Handler = (ev: TelemetryEvent) => void;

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

export function renderTimeline(container: HTMLElement, run: RunView | null, steps: StepLog[]) {
  const status = run ? `<span class="badge ${run.status}">${run.status}</span>` : "";
  const dedupe = new Map<string, StepLog>();
  for (const s of steps) {
    const key = `${s.node_id}_${s.seq}`;
    const existing = dedupe.get(key);
    if (!existing || s.status === "succeeded" || s.status === "failed" || (s.status === "retrying" && existing.status === "started"))
      dedupe.set(key, s);
  }
  const display = [...dedupe.values()].sort((a, b) => a.seq - b.seq);
  const rows = display.map((s) => `
    <div class="step ${s.status}">
      <span class="dot"></span>
      <b>#${s.seq} ${s.node_id}</b>
      <span class="badge ${s.status}">${s.status}${s.attempt > 1 ? ` a${s.attempt}` : ""}</span>
      ${s.sentiment != null ? `<span class="sent">sentiment ${Number(s.sentiment).toFixed(2)}</span>` : ""}
      ${s.error ? `<span class="err">${s.error}</span>` : ""}
    </div>`).join("");
  container.innerHTML = `<div class="tl-head">Run ${status}</div>${rows || '<div class="muted">No steps yet.</div>'}`;
}
