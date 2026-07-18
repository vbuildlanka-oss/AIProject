import { Hono } from "hono";
import type { RunView, StepLog } from "@seswo/shared";
import type { AppCtx } from "./lib";
import { err } from "./lib";
import { getSql, type Sql } from "./db";

const app = new Hono<AppCtx>();

const runOwned = async (sql: Sql, id: string, userId: string): Promise<RunView | null | "forbidden"> => {
  const rows = (await sql`select id, workflow_id, workflow_version, user_id, status, created_at, started_at, finished_at
    from runs where id = ${id}::uuid`) as (RunView & { user_id: string })[];
  if (!rows.length) return null;
  if (rows[0].user_id !== userId) return "forbidden";
  const { user_id, ...view } = rows[0];
  return view;
};

const stepsOf = async (sql: Sql, runId: string): Promise<StepLog[]> =>
  (await sql`select id, run_id, node_id, seq, status, attempt, input, output, sentiment, geo, error, started_at, finished_at
    from step_logs where run_id = ${runId}::uuid order by seq asc, started_at asc`) as unknown as StepLog[];

app.get("/:id", async (c) => {
  const sql = getSql(c.env);
  const run = await runOwned(sql, c.req.param("id"), c.get("userId"));
  if (run === null) return err(c, 404, "not_found");
  if (run === "forbidden") return err(c, 403, "forbidden");
  return c.json({ run, steps: await stepsOf(sql, run.id) });
});

app.get("/:id/telemetry", async (c) => {
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const run = await runOwned(sql, id, c.get("userId"));
  if (run === null) return err(c, 404, "not_found");
  if (run === "forbidden") return err(c, 403, "forbidden");

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (type: string, data: unknown) => ctrl.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
      const beat = () => ctrl.enqueue(encoder.encode(`: hb\n\n`));
      let snap = run;
      let steps = await stepsOf(sql, id);
      send("run.snapshot", { run: snap, steps });
      if (snap.status === "completed" || snap.status === "failed") { send("run.done", { run: snap }); ctrl.close(); return; }
      let lastCount = steps.length;
      const deadline = Date.now() + 110_000;
      try {
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1000));
          const cur = (await runOwned(sql, id, c.get("userId"))) as RunView;
          steps = await stepsOf(sql, id);
          for (let i = lastCount; i < steps.length; i++) send("step", steps[i]);
          lastCount = steps.length;
          if (cur.status === "completed" || cur.status === "failed") { send("run.done", { run: cur }); break; }
          if (cur.status !== snap.status) { snap = cur; }
          beat();
        }
      } catch { /* client disconnect */ } finally { ctrl.close(); }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" },
  });
});

export default app;
