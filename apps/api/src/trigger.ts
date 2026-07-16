import { Hono } from "hono";
import { validateGraph, type WorkflowGraph } from "@seswo/shared";
import type { AppCtx } from "./lib";
import { err, isStr } from "./lib";
import { getSql } from "./db";
import { execute } from "./engine";

const app = new Hono<AppCtx>();

app.post("/:id/trigger", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  if (b.payload === undefined) return err(c, 400, "invalid_input", "payload required");
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const wf = (await sql`select user_id, latest_version from workflows where id = ${id}::uuid`) as { user_id: string; latest_version: number }[];
  if (!wf.length) return err(c, 404, "not_found");
  if (wf[0].user_id !== c.get("userId")) return err(c, 403, "forbidden");

  const idemKey = isStr(b.idempotencyKey) ? b.idempotencyKey : null;
  if (idemKey) {
    const dup = (await sql`select id from runs where workflow_id = ${id}::uuid and idempotency_key = ${idemKey}`) as { id: string }[];
    if (dup.length) return c.json({ runId: dup[0].id, deduplicated: true }, 202);
  }

  const ver = (await sql`select graph from workflow_versions where workflow_id = ${id}::uuid and version = ${wf[0].latest_version}`) as { graph: WorkflowGraph }[];
  const graph = ver[0]?.graph;
  if (!graph || validateGraph(graph).some((i) => i.level === "error")) return err(c, 400, "invalid_graph");

  const run = (await sql`insert into runs (workflow_id, workflow_version, user_id, status, idempotency_key, trigger_payload)
    values (${id}::uuid, ${wf[0].latest_version}, ${c.get("userId")}::uuid, 'queued', ${idemKey}, ${JSON.stringify(b.payload)}::jsonb)
    returning id`) as { id: string }[];

  c.executionCtx.waitUntil(execute(c.env, run[0].id, graph, b.payload));
  return c.json({ runId: run[0].id }, 202);
});

export default app;
