import type { NodeType, WorkflowEdge, WorkflowGraph, WorkflowNode } from "@seswo/shared";

const NODE_W = 168, NODE_H = 64;
const uid = () => Math.random().toString(36).slice(2, 10);

export class Editor {
  private nodes: WorkflowNode[] = [];
  private edges: WorkflowEdge[] = [];
  private svg: SVGSVGElement;
  private layer: HTMLDivElement;
  private selected: string | null = null;
  private linkFrom: string | null = null;
  onSelect: (node: WorkflowNode | null) => void = () => {};
  onChange: () => void = () => {};

  constructor(private root: HTMLElement) {
    root.classList.add("canvas");
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.classList.add("edges");
    this.layer = document.createElement("div");
    this.layer.className = "nodes";
    root.append(this.svg, this.layer);
    root.addEventListener("pointerup", () => this.endLink(null));
    document.addEventListener("keydown", (e) => {
      if ((e.key === "Delete" || e.key === "Backspace") && this.selected && !(e.target as HTMLElement).matches("input,textarea"))
        this.removeNode(this.selected);
    });
  }

  setGraph(g: WorkflowGraph) { this.nodes = structuredClone(g.nodes); this.edges = structuredClone(g.edges); this.selected = null; this.render(); }
  getGraph(): WorkflowGraph { return { nodes: structuredClone(this.nodes), edges: structuredClone(this.edges) }; }

  addNode(type: NodeType) {
    const n: WorkflowNode = { id: uid(), type, label: type, position: { x: 60 + this.nodes.length * 24 % 360, y: 60 + (this.nodes.length * 30) % 240 }, config: {} };
    this.nodes.push(n); this.select(n.id); this.render(); this.onChange();
  }

  updateSelected(patch: Partial<WorkflowNode> & { config?: Record<string, unknown> }) {
    const n = this.nodes.find((x) => x.id === this.selected);
    if (!n) return;
    if (patch.label !== undefined) n.label = patch.label;
    if (patch.config) n.config = patch.config;
    this.render(); this.onChange();
  }

  updateEdge(id: string, condition: WorkflowEdge["condition"]) {
    const e = this.edges.find((x) => x.id === id);
    if (e) { e.condition = condition; this.render(); this.onChange(); }
  }
  getEdgesFrom(nodeId: string) { return this.edges.filter((e) => e.source === nodeId); }

  private removeNode(id: string) {
    this.nodes = this.nodes.filter((n) => n.id !== id);
    this.edges = this.edges.filter((e) => e.source !== id && e.target !== id);
    this.selected = null; this.onSelect(null); this.render(); this.onChange();
  }

  private select(id: string | null) {
    this.selected = id;
    this.onSelect(id ? this.nodes.find((n) => n.id === id) ?? null : null);
  }

  private startLink(id: string) { this.linkFrom = id; }
  private endLink(targetId: string | null) {
    if (this.linkFrom && targetId && this.linkFrom !== targetId && !this.edges.some((e) => e.source === this.linkFrom && e.target === targetId))
      { this.edges.push({ id: uid(), source: this.linkFrom, target: targetId }); this.onChange(); }
    this.linkFrom = null; this.render();
  }

  highlight(activeNodeIds: Set<string>) {
    this.layer.querySelectorAll<HTMLElement>(".node").forEach((el) => el.classList.toggle("active", activeNodeIds.has(el.dataset.id!)));
  }

  private drag(el: HTMLElement, n: WorkflowNode, e: PointerEvent) {
    e.preventDefault();
    const rect = this.root.getBoundingClientRect();
    const off = { x: e.clientX - rect.left - n.position.x, y: e.clientY - rect.top - n.position.y };
    const move = (ev: PointerEvent) => {
      n.position.x = Math.max(0, ev.clientX - rect.left - off.x);
      n.position.y = Math.max(0, ev.clientY - rect.top - off.y);
      el.style.left = `${n.position.x}px`; el.style.top = `${n.position.y}px`;
      this.renderEdges();
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); this.onChange(); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  private render() {
    this.layer.innerHTML = "";
    for (const n of this.nodes) {
      const el = document.createElement("div");
      el.className = "node" + (n.id === this.selected ? " sel" : "");
      el.dataset.id = n.id;
      el.style.left = `${n.position.x}px`; el.style.top = `${n.position.y}px`;
      const lc = `${n.label ?? ""} ${n.id}`.toLowerCase();
      const tone = n.type === "terminal" ? (/(pos|good|approv|accept|happy|success)/.test(lc) ? "pos" : /(neg|bad|reject|deny|fail|sad|angry)/.test(lc) ? "neg" : "") : "";
      el.innerHTML = `<div class="node-head" data-type="${n.type}"${tone ? ` data-tone="${tone}"` : ""}>${n.type}</div><div class="node-label">${n.label ?? ""}</div><div class="port out" title="drag to connect">+</div>`;
      el.addEventListener("pointerdown", (e) => {
        if ((e.target as HTMLElement).classList.contains("port")) return;
        this.select(n.id); this.render(); this.drag(el, n, e);
      });
      el.addEventListener("pointerup", () => { if (this.linkFrom) this.endLink(n.id); });
      el.querySelector(".port")!.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.startLink(n.id); });
      this.layer.appendChild(el);
    }
    this.renderEdges();
  }

  private renderEdges() {
    const byId = new Map(this.nodes.map((n) => [n.id, n]));
    const paths = this.edges.map((e) => {
      const s = byId.get(e.source), t = byId.get(e.target);
      if (!s || !t) return "";
      const x1 = s.position.x + NODE_W, y1 = s.position.y + NODE_H / 2;
      const x2 = t.position.x, y2 = t.position.y + NODE_H / 2;
      const mx = (x1 + x2) / 2;
      const cond = e.condition ? `<title>${e.condition.field} ${e.condition.op} ${JSON.stringify(e.condition.value)}</title>` : "";
      const mid = e.condition ? `<circle cx="${mx}" cy="${(y1 + y2) / 2}" r="4" class="cond"/>` : "";
      return `<path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" class="edge">${cond}</path>${mid}`;
    });
    this.svg.innerHTML = `<defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#64748b"/></marker></defs>${paths.join("")}`;
  }
}
