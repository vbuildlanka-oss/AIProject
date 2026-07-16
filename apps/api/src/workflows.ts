import { Hono } from "hono";
import { validateGraph, type WorkflowGraph } from "@seswo/shared";
import type { AppCtx } from "./lib";
import { err, isObj, isStr } from "./lib";
import { getSql } from "./db";

const app = new Hono<AppCtx>();

const asGraph = (v: unknown): WorkflowGraph | null =>
  isObj(v) && Array.isArray(v.nodes) && Array.isArray(v.edges) ? (v as unknown as WorkflowGraph) : null;

app.get("/", async (c) => {
  const page = Math.max(1, Number(c.req.query("page") ?? 1));
  const limit = 20;
  const rows = await getSql(c.env)`select id, name, latest_version, created_at from workflows
    where user_id = ${c.get("userId")}::uuid order by created_at desc limit ${limit} offset ${(page - 1) * limit}`;
  return c.json({ items: rows, page });
});

app.post("/", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const graph = asGraph(b.graph);
  if (!isStr(b.name) || !graph) return err(c, 400, "invalid_input", "name and graph required");
  if (validateGraph(graph).some((i) => i.level === "error")) return err(c, 400, "invalid_graph");
  const sql = getSql(c.env);
  const wf = (await sql`insert into workflows (user_id, name) values (${c.get("userId")}::uuid, ${b.name}) returning id`) as { id: string }[];
  await sql`insert into workflow_versions (workflow_id, version, graph) values (${wf[0].id}::uuid, 1, ${JSON.stringify(graph)}::jsonb)`;
  return c.json({ id: wf[0].id, version: 1 }, 201);
});

app.get("/:id", async (c) => {
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const wf = (await sql`select id, name, user_id, latest_version from workflows where id = ${id}::uuid`) as
    { id: string; name: string; user_id: string; latest_version: number }[];
  if (!wf.length) return err(c, 404, "not_found");
  if (wf[0].user_id !== c.get("userId")) return err(c, 403, "forbidden");
  const ver = (await sql`select graph from workflow_versions where workflow_id = ${id}::uuid and version = ${wf[0].latest_version}`) as { graph: WorkflowGraph }[];
  return c.json({ id: wf[0].id, name: wf[0].name, version: wf[0].latest_version, graph: ver[0]?.graph ?? { nodes: [], edges: [] } });
});

app.put("/:id", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const graph = asGraph(b.graph);
  if (!graph) return err(c, 400, "invalid_input");
  if (validateGraph(graph).some((i) => i.level === "error")) return err(c, 400, "invalid_graph");
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const wf = (await sql`select user_id, latest_version from workflows where id = ${id}::uuid`) as { user_id: string; latest_version: number }[];
  if (!wf.length) return err(c, 404, "not_found");
  if (wf[0].user_id !== c.get("userId")) return err(c, 403, "forbidden");
  const next = wf[0].latest_version + 1;
  await sql`insert into workflow_versions (workflow_id, version, graph) values (${id}::uuid, ${next}, ${JSON.stringify(graph)}::jsonb)`;
  if (isStr(b.name)) await sql`update workflows set latest_version = ${next}, name = ${b.name} where id = ${id}::uuid`;
  else await sql`update workflows set latest_version = ${next} where id = ${id}::uuid`;
  return c.json({ id, version: next });
});

app.get("/:id/runs", async (c) => {
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const wf = (await sql`select user_id from workflows where id = ${id}::uuid`) as { user_id: string }[];
  if (!wf.length) return err(c, 404, "not_found");
  if (wf[0].user_id !== c.get("userId")) return err(c, 403, "forbidden");
  const page = Math.max(1, Number(c.req.query("page") ?? 1));
  const limit = 20;
  const items = await sql`select id, status, workflow_version, created_at, started_at, finished_at from runs
    where workflow_id = ${id}::uuid order by created_at desc limit ${limit} offset ${(page - 1) * limit}`;
  return c.json({ items, page });
});

app.delete("/:id", async (c) => {
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const wf = (await sql`select user_id from workflows where id = ${id}::uuid`) as { user_id: string }[];
  if (!wf.length) return err(c, 404, "not_found");
  if (wf[0].user_id !== c.get("userId")) return err(c, 403, "forbidden");
  await sql`delete from workflows where id = ${id}::uuid`;
  return c.body(null, 204);
});

export default app;
