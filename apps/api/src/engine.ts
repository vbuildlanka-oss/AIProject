import { evalCondition, findStartNode, isTerminal, type NodeResult, type WorkflowGraph, type WorkflowNode } from "@seswo/shared";
import type { Env } from "./env";
import { num } from "./env";
import { getSql, type Sql } from "./db";
import { getExecutor } from "./executors";

interface WorkItem { nodeId: string; input: unknown }

async function logStep(sql: Sql, runId: string, node: WorkflowNode, seq: number, status: string, attempt: number, extra: {
  input?: unknown; output?: unknown; sentiment?: number | null; geo?: unknown; error?: string | null; finished?: boolean;
}) {
  await sql`insert into step_logs (run_id, node_id, seq, status, attempt, input, output, sentiment, geo, error, finished_at)
    values (${runId}::uuid, ${node.id}, ${seq}, ${status}, ${attempt},
      ${JSON.stringify(extra.input ?? null)}::jsonb, ${JSON.stringify(extra.output ?? null)}::jsonb,
      ${extra.sentiment ?? null}, ${extra.geo ? JSON.stringify(extra.geo) : null}::jsonb,
      ${extra.error ?? null}, ${extra.finished ? new Date().toISOString() : null})`;
}

async function runNode(env: Env, sql: Sql, runId: string, node: WorkflowNode, input: unknown, seq: number): Promise<NodeResult> {
  const defaultAttempts = node.type === "ai_classify" ? 1 : 3;
  const maxAttempts = Math.max(1, Number(node.config.maxAttempts ?? defaultAttempts));
  const baseMs = Math.max(0, Number(node.config.baseMs ?? 200));
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await logStep(sql, runId, node, seq, attempt === 1 ? "started" : "retrying", attempt, { input });
    try {
      const result = await getExecutor(node.type)({ env, node, input });
      await logStep(sql, runId, node, seq, "succeeded", attempt, {
        output: result.output, sentiment: result.sentiment ?? null, geo: result.geo ?? null, finished: true,
      });
      return result;
    } catch (e) {
      lastErr = e;
      if (attempt < maxAttempts) await new Promise((r) => setTimeout(r, baseMs * 2 ** (attempt - 1)));
    }
  }
  await logStep(sql, runId, node, seq, "failed", maxAttempts, { error: String((lastErr as Error)?.message ?? lastErr), finished: true });
  throw lastErr;
}

function nextTargets(graph: WorkflowGraph, node: WorkflowNode, result: NodeResult): { targets: string[]; errorTargets: string[] } {
  const routingCtx = { ...(result.labels ?? {}), sentiment: result.sentiment, output: result.output, geo: result.geo };
  const out = graph.edges.filter((e) => e.source === node.id);
  const errorTargets = out.filter((e) => e.condition?.field === "__error").map((e) => e.target);
  const normal = out.filter((e) => e.condition?.field !== "__error");
  const targets = normal.filter((e) => !e.condition || evalCondition(e.condition, routingCtx)).map((e) => e.target);
  return { targets, errorTargets };
}

export async function execute(env: Env, runId: string, graph: WorkflowGraph, payload: unknown): Promise<void> {
  const sql = getSql(env);
  const maxSteps = num(env.MAX_STEPS, 200);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const start = findStartNode(graph);
  if (!start) { await finish(sql, runId, "failed"); return; }

  await sql`update runs set status = 'running', started_at = now() where id = ${runId}::uuid`;
  const queue: WorkItem[] = [{ nodeId: start.id, input: payload }];
  let seq = 0, failed = false;

  while (queue.length && seq < maxSteps) {
    const item = queue.shift()!;
    const node = byId.get(item.nodeId);
    if (!node) continue;
    seq++;
    try {
      const result = await runNode(env, sql, runId, node, item.input, seq);
      if (isTerminal(node.type)) continue;
      const { targets } = nextTargets(graph, node, result);
      for (const t of targets) queue.push({ nodeId: t, input: result.output });
    } catch {
      const errEdges = graph.edges.filter((e) => e.source === node.id && e.condition?.field === "__error");
      if (errEdges.length) for (const e of errEdges) queue.push({ nodeId: e.target, input: item.input });
      else failed = true;
    }
  }
  if (seq >= maxSteps) failed = true;
  await finish(sql, runId, failed ? "failed" : "completed");
}

async function finish(sql: Sql, runId: string, status: "completed" | "failed") {
  await sql`update runs set status = ${status}, finished_at = now() where id = ${runId}::uuid`;
}
