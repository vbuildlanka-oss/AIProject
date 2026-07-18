import "./styles.css";
import type { CompareOp, NodeType, StepLog, WorkflowNode } from "@seswo/shared";
import { validateGraph } from "@seswo/shared";
import { api, isAuthed } from "./api";
import { Editor } from "./editor";
import { GeoMap } from "./map";
import { subscribe, renderTimeline } from "./telemetry";

const app = document.getElementById("app")!;
const $ = <T extends HTMLElement = HTMLElement>(sel: string, r: ParentNode = document) => r.querySelector(sel) as T;
const h = (html: string) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };

const NODE_TYPES: NodeType[] = ["start", "http", "transform", "ai_classify", "geolocate", "branch", "delay", "terminal"];

let editor: Editor;
let geo: GeoMap | null = null;
let currentId: string | null = null;
let unsub: (() => void) | null = null;

function renderAuth() {
  app.innerHTML = "";
  const form = h(`<div class="auth">
    <h1>SESWO</h1><p class="muted">Serverless Event-Driven Smart-Workflow Orchestrator</p>
    <input id="email" type="email" placeholder="email" autocomplete="username"/>
    <input id="pass" type="password" placeholder="password (8+)" autocomplete="current-password"/>
    <div class="row"><button id="login">Login</button><button id="register" class="ghost">Register</button></div>
    <div id="auth-err" class="err"></div>
    <footer>VBUILD&trade;</footer>
  </div>`);
  app.appendChild(form);
  const email = $<HTMLInputElement>("#email"), pass = $<HTMLInputElement>("#pass"), er = $("#auth-err");
  const run = async (fn: () => Promise<void>) => { er.textContent = ""; try { await fn(); } catch (e) { er.textContent = (e as Error).message; } };
  $("#login").onclick = () => run(async () => { await api.login(email.value, pass.value); renderApp(); });
  $("#register").onclick = () => run(async () => { await api.register(email.value, pass.value); await api.login(email.value, pass.value); renderApp(); });
}

function renderApp() {
  app.innerHTML = "";
  app.appendChild(h(`<div class="shell">
    <header><b>SESWO</b><span class="muted">Smart-Workflow Orchestrator</span><div class="grow"></div>
      <span id="wf-name" class="muted"></span>
      <button id="logout" class="ghost">Logout</button></header>
    <div class="body">
      <aside class="left">
        <div class="panel"><div class="ph">Workflows</div><div id="wf-list"></div><button id="new-wf" class="wide">+ New Workflow</button></div>
        <div class="panel"><div class="ph">Node Palette</div><div id="palette" class="palette"></div></div>
      </aside>
      <main><div id="canvas"></div></main>
      <aside class="right">
        <div class="panel"><div class="ph">Inspector</div><div id="inspector"><div class="muted">Select a node.</div></div></div>
        <div class="panel"><div class="ph">Execute</div>
          <textarea id="payload" rows="3" placeholder='{"text":"I love this!"}'>{"text":"I love this product!"}</textarea>
          <div class="row"><button id="save">Save</button><button id="trigger">Trigger</button></div>
          <div id="run-err" class="err"></div>
        </div>
        <div class="panel"><div class="ph">Telemetry</div><div id="timeline"></div></div>
        <div class="panel"><div class="ph">Geolocation</div><div id="map"></div></div>
      </aside>
    </div>
    <footer class="bar">VBUILD&trade; &middot; zero-cost edge orchestration</footer>
  </div>`));

  editor = new Editor($("#canvas"));
  editor.onSelect = renderInspector;
  editor.onChange = () => {};
  geo = new GeoMap($("#map"));

  const palette = $("#palette");
  NODE_TYPES.forEach((t) => { const b = h(`<button class="chip" data-type="${t}">${t}</button>`); b.onclick = () => editor.addNode(t); palette.appendChild(b); });

  $("#logout").onclick = async () => { await api.logout(); renderAuth(); };
  $("#new-wf").onclick = () => newWorkflow();
  $("#save").onclick = save;
  $("#trigger").onclick = trigger;

  editor.setGraph(sampleGraph());
  loadWorkflows();
  syncMapFromGraph();
}

function sampleGraph() {
  const s = { id: "n_start", type: "start" as NodeType, label: "trigger", position: { x: 40, y: 60 }, config: {} };
  const a = { id: "n_ai", type: "ai_classify" as NodeType, label: "classify", position: { x: 260, y: 60 }, config: { source: "text" } };
  const pos = { id: "n_pos", type: "terminal" as NodeType, label: "positive", position: { x: 500, y: 20 }, config: {} };
  const neg = { id: "n_neg", type: "terminal" as NodeType, label: "negative", position: { x: 500, y: 140 }, config: {} };
  return {
    nodes: [s, a, pos, neg],
    edges: [
      { id: "e0", source: "n_start", target: "n_ai" },
      { id: "e1", source: "n_ai", target: "n_pos", condition: { field: "sentiment", op: ">=" as CompareOp, value: 0.2 } },
      { id: "e2", source: "n_ai", target: "n_neg", condition: { field: "sentiment", op: "<" as CompareOp, value: 0.2 } },
    ],
  };
}

async function loadWorkflows() {
  const list = $("#wf-list"); list.innerHTML = "";
  try {
    const { items } = await api.listWorkflows();
    if (!items.length) list.innerHTML = '<div class="muted">None yet.</div>';
    items.forEach((w) => {
      const el = h(`<div class="wf-item ${w.id === currentId ? "sel" : ""}"><span>${w.name}</span><small>v${w.latest_version}</small></div>`);
      el.onclick = () => openWorkflow(w.id, w.name);
      list.appendChild(el);
    });
  } catch { list.innerHTML = '<div class="muted">Login required.</div>'; }
}

async function openWorkflow(id: string, name: string) {
  const wf = await api.getWorkflow(id);
  currentId = id; $("#wf-name").textContent = `${name} (v${wf.version})`;
  editor.setGraph(wf.graph); syncMapFromGraph(); loadWorkflows(); renderInspector(null);
}

function newWorkflow() { currentId = null; $("#wf-name").textContent = "(unsaved)"; editor.setGraph(sampleGraph()); syncMapFromGraph(); }

async function save() {
  const g = editor.getGraph();
  const errs = validateGraph(g);
  const err = $("#run-err"); err.textContent = "";
  const blocking = errs.filter((i) => i.level === "error");
  if (blocking.length) { err.textContent = blocking.map((i) => i.message).join("; "); return; }
  const warns = errs.filter((i) => i.level === "warning");
  if (warns.length) err.innerHTML = `<span class="warn">${warns.map((i) => i.message).join("; ")}</span>`;
  const name = ($("#wf-name").textContent || "Workflow").replace(/\s*\(.*\)$/, "") || "Workflow";
  const res = currentId ? await api.updateWorkflow(currentId, name, g) : await api.createWorkflow(name === "(unsaved)" ? prompt("Workflow name?") || "Workflow" : name, g);
  currentId = res.id; $("#wf-name").textContent = `${name === "(unsaved)" ? "Workflow" : name} (v${res.version})`;
  loadWorkflows();
}

async function trigger() {
  const err = $("#run-err"); err.textContent = "";
  if (!currentId) { await save(); if (!currentId) return; }
  let payload: unknown;
  try { payload = JSON.parse($<HTMLTextAreaElement>("#payload").value); } catch { err.textContent = "Payload must be valid JSON"; return; }
  try {
    const { runId } = await api.trigger(currentId!, payload, crypto.randomUUID());
    watchRun(runId);
  } catch (e) { err.textContent = (e as Error).message; }
}

function watchRun(runId: string) {
  unsub?.(); geo?.clear();
  const tl = $("#timeline");
  const steps: StepLog[] = [];
  const active = new Set<string>();
  const meta = new Map<string, { label: string; type: string }>();
  editor.getGraph().nodes.forEach((n) => meta.set(n.id, { label: n.label ?? n.id, type: n.type }));
  let lastRun: import("@seswo/shared").RunView | null = null;
  unsub = subscribe(runId, (ev) => {
    if (ev.type === "run.snapshot") { lastRun = ev.run; steps.splice(0, steps.length, ...ev.steps); renderTimeline(tl, ev.run, steps, meta); ev.steps.forEach(plot); }
    else if (ev.type === "step") {
      const i = steps.findIndex((s) => s.id === ev.step.id);
      if (i >= 0) steps[i] = ev.step; else steps.push(ev.step);
      if (ev.step.status === "started" || ev.step.status === "retrying") active.add(ev.step.node_id); else active.delete(ev.step.node_id);
      editor.highlight(active); renderTimeline(tl, lastRun, steps, meta); plot(ev.step);
    } else if (ev.type === "run.done") { lastRun = ev.run; active.clear(); editor.highlight(active); renderTimeline(tl, ev.run, steps, meta); geo?.fit(); }
  });
}

function plot(s: StepLog) { if (s.geo) geo?.set(s.id, s.geo.lat, s.geo.lng, s.node_id, s.status === "succeeded"); }

function syncMapFromGraph() {
  geo?.clear();
  editor.getGraph().nodes.forEach((n) => {
    if (n.type === "geolocate") { const lat = Number(n.config.lat), lng = Number(n.config.lng); if (Number.isFinite(lat) && Number.isFinite(lng)) geo?.set(n.id, lat, lng, n.label ?? n.id); }
  });
  geo?.fit(); geo?.invalidate();
}

function renderInspector(node: WorkflowNode | null) {
  const box = $("#inspector");
  if (!node) { box.innerHTML = '<div class="muted">Select a node.</div>'; return; }
  const c = node.config;
  const fields: string[] = [`<label>Label<input data-k="label" value="${node.label ?? ""}"/></label>`];
  const cfg = (k: string, ph = "", val = c[k]) => `<label>${k}<input data-c="${k}" value="${val ?? ""}" placeholder="${ph}"/></label>`;
  const cfgArea = (k: string, ph = "") => `<label>${k}<textarea data-c="${k}" rows="2" placeholder="${ph}">${c[k] != null ? (typeof c[k] === "string" ? c[k] : JSON.stringify(c[k])) : ""}</textarea></label>`;
  if (node.type === "http") fields.push(cfg("url", "https://..."), cfg("method", "GET"), cfgArea("body", '{"k":"v"} or omit'));
  if (node.type === "transform") fields.push(cfg("pick", "path.to.field"), cfgArea("set", '{"stage":"done"}'));
  if (node.type === "ai_classify") fields.push(cfg("source", "text"), cfgArea("instruction", "optional prompt"));
  if (node.type === "geolocate") fields.push(cfg("source", "payload path (optional)"), cfg("lat", "6.9271"), cfg("lng", "79.8612"));
  if (node.type === "delay") fields.push(cfg("ms", "1000"));
  if (node.type !== "start" && node.type !== "terminal") fields.push(cfg("maxAttempts", "3"), cfg("baseMs", "300"));

  const edges = editor.getEdgesFrom(node.id);
  const ops: CompareOp[] = ["==", "!=", ">", ">=", "<", "<=", "in", "contains"];
  const edgeHtml = edges.map((e) => {
    const cd = e.condition;
    return `<div class="edge-cfg" data-e="${e.id}"><small>&rarr; ${e.target}</small>
      <div class="row3"><input class="ef" placeholder="field (e.g. sentiment)" value="${cd?.field ?? ""}"/>
      <select class="eo">${ops.map((o) => `<option ${cd?.op === o ? "selected" : ""}>${o}</option>`).join("")}</select>
      <input class="ev" placeholder="value" value="${cd ? (typeof cd.value === "string" ? cd.value : JSON.stringify(cd.value)) : ""}"/></div></div>`;
  }).join("");

  box.innerHTML = `<div class="type-tag" data-type="${node.type}">${node.type}</div>${fields.join("")}
    ${edges.length ? `<div class="ph2">Outgoing conditions</div>${edgeHtml}<div class="hint">Leave field blank for unconditional. Sentiment is in [-1,1].</div>` : ""}`;

  box.querySelectorAll<HTMLElement>("[data-k],[data-c]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const label = ($('[data-k="label"]', box) as HTMLInputElement).value;
      const cfgOut: Record<string, unknown> = {};
      box.querySelectorAll<HTMLInputElement>("[data-c]").forEach((f) => {
        const v = f.value.trim(); if (!v) return;
        cfgOut[f.dataset.c!] = /^(\{|\[|-?\d)/.test(v) ? safe(v) : v;
      });
      editor.updateSelected({ label, config: cfgOut });
      if (node.type === "geolocate") syncMapFromGraph();
    });
  });
  box.querySelectorAll<HTMLElement>(".edge-cfg").forEach((row) => {
    const id = row.dataset.e!;
    const apply = () => {
      const field = ($(".ef", row) as HTMLInputElement).value.trim();
      const op = ($(".eo", row) as HTMLSelectElement).value as CompareOp;
      const raw = ($(".ev", row) as HTMLInputElement).value.trim();
      editor.updateEdge(id, field ? { field, op, value: /^(\{|\[|-?\d|true|false)/.test(raw) ? safe(raw) : raw } : undefined);
    };
    row.querySelectorAll("input,select").forEach((el) => el.addEventListener("change", apply));
  });
}

const safe = (v: string): unknown => { try { return JSON.parse(v); } catch { return v; } };

isAuthed() ? renderApp() : renderAuth();
