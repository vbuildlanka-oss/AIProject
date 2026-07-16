export type NodeType =
  | "start"
  | "http"
  | "transform"
  | "ai_classify"
  | "geolocate"
  | "branch"
  | "delay"
  | "terminal";

export type CompareOp = "==" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "contains";

export interface EdgeCondition {
  field: string;
  op: CompareOp;
  value: unknown;
}

export interface WorkflowNode {
  id: string;
  type: NodeType;
  label?: string;
  position: { x: number; y: number };
  config: Record<string, unknown>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  condition?: EdgeCondition;
}

export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export type RunStatus = "queued" | "running" | "completed" | "failed";
export type StepStatus = "started" | "succeeded" | "failed" | "retrying";

export interface StepLog {
  id: string;
  run_id: string;
  node_id: string;
  seq: number;
  status: StepStatus;
  attempt: number;
  input: unknown;
  output: unknown;
  sentiment: number | null;
  geo: { lat: number; lng: number } | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface RunView {
  id: string;
  workflow_id: string;
  workflow_version: number;
  status: RunStatus;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export type TelemetryEvent =
  | { type: "run.snapshot"; run: RunView; steps: StepLog[] }
  | { type: "step"; step: StepLog }
  | { type: "run.done"; run: RunView };

export interface NodeResult {
  output: unknown;
  labels?: Record<string, unknown>;
  sentiment?: number;
  geo?: { lat: number; lng: number };
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

const NODE_TYPES: NodeType[] = ["start", "http", "transform", "ai_classify", "geolocate", "branch", "delay", "terminal"];
const TERMINAL_TYPES: NodeType[] = ["terminal"];

export function getFieldValue(obj: unknown, path: string): unknown {
  if (path === "" || obj == null) return obj;
  return path.split(".").reduce<unknown>((acc, key) => (acc == null ? undefined : (acc as Record<string, unknown>)[key]), obj);
}

export function evalCondition(cond: EdgeCondition, ctx: unknown): boolean {
  const left = getFieldValue(ctx, cond.field);
  const right = cond.value;
  switch (cond.op) {
    case "==": return left === right;
    case "!=": return left !== right;
    case ">": return Number(left) > Number(right);
    case ">=": return Number(left) >= Number(right);
    case "<": return Number(left) < Number(right);
    case "<=": return Number(left) <= Number(right);
    case "in": return Array.isArray(right) && right.includes(left);
    case "contains": return typeof left === "string" && left.includes(String(right));
    default: return false;
  }
}

export function findStartNode(g: WorkflowGraph): WorkflowNode | undefined {
  return g.nodes.find((n) => n.type === "start") ?? g.nodes.find((n) => !g.edges.some((e) => e.target === n.id));
}

export interface ValidationIssue { level: "error" | "warning"; nodeId?: string; message: string }

export function validateGraph(g: WorkflowGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!g.nodes.length) { issues.push({ level: "error", message: "Workflow has no nodes" }); return issues; }
  const ids = new Set(g.nodes.map((n) => n.id));
  for (const n of g.nodes) if (!NODE_TYPES.includes(n.type)) issues.push({ level: "error", nodeId: n.id, message: `Unknown node type: ${n.type}` });
  for (const e of g.edges) {
    if (!ids.has(e.source)) issues.push({ level: "error", message: `Edge ${e.id} has unknown source` });
    if (!ids.has(e.target)) issues.push({ level: "error", message: `Edge ${e.id} has unknown target` });
  }
  const start = findStartNode(g);
  if (!start) { issues.push({ level: "error", message: "No start node (a node with no incoming edges)" }); return issues; }

  const reachable = new Set<string>();
  const stack = [start.id];
  while (stack.length) {
    const id = stack.pop()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const e of g.edges) if (e.source === id && !reachable.has(e.target)) stack.push(e.target);
  }
  for (const n of g.nodes) {
    if (!reachable.has(n.id)) issues.push({ level: "warning", nodeId: n.id, message: `Node "${n.label ?? n.id}" is unreachable` });
    const outgoing = g.edges.some((e) => e.source === n.id);
    if (!outgoing && !TERMINAL_TYPES.includes(n.type)) issues.push({ level: "warning", nodeId: n.id, message: `Node "${n.label ?? n.id}" has no outgoing path` });
    if (n.type === "geolocate") {
      const lat = (n.config.lat as number | undefined), lng = (n.config.lng as number | undefined);
      const hasSource = typeof n.config.source === "string" && (n.config.source as string).length > 0;
      if (!hasSource && (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)))
        issues.push({ level: "warning", nodeId: n.id, message: `Geolocation node "${n.label ?? n.id}" has invalid coordinates` });
    }
  }
  return issues;
}

export function isTerminal(type: NodeType): boolean { return TERMINAL_TYPES.includes(type); }
