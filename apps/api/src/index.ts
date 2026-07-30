import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AgentStep, RunDetail, RunSummary, Source, SubQuestion } from "@deepscope/shared";
import type { Env } from "./env";
import { getSql, rows } from "./db";
import { advanceRun, sweepStalledRuns } from "./agents/orchestrator";
import { getRun, getSubQuestions } from "./agents/store";
import { handleMcp } from "./mcp/server";
import { toolDescriptors } from "./mcp/registry";

type App = { Bindings: Env };
const app = new Hono<App>();

app.use("*", (c, next) =>
  cors({
    origin: c.env.CORS_ORIGIN || "*",
    allowHeaders: ["content-type", "x-internal-secret", "mcp-protocol-version"],
    allowMethods: ["GET", "POST", "OPTIONS"],
  })(c, next)
);

/**
 * Continues a run in the background of the current invocation.
 *
 * A Worker cannot reliably fetch its own hostname (subrequest loop protection),
 * so continuation runs in-process via waitUntil instead of an HTTP hop. The
 * work is I/O bound, and a cooperative DB lease keeps concurrent triggers safe.
 */
function scheduleContinuation(
  ctx: { env: Env; waitUntil: (p: Promise<unknown>) => void },
  runId: string
) {
  ctx.waitUntil(advanceRun(ctx.env, runId).catch(() => undefined));
}

/** Adapts a Hono context into the shape scheduleContinuation expects. */
const cont = (c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } }) => ({
  env: c.env,
  waitUntil: (p: Promise<unknown>) => c.executionCtx.waitUntil(p),
});

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    service: "DeepScope",
    vendor: "VBUILD(TM)",
    mcp: { endpoint: "/mcp", tools: toolDescriptors().map((t) => t.name) },
  })
);

/* ----------------------------------------------------------------- research */

app.post("/api/research", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const query = String((body as { query?: unknown }).query ?? "").trim();
  const depth = Math.max(2, Math.min(4, Number((body as { depth?: unknown }).depth ?? 3) || 3));
  if (query.length < 8) return c.json({ error: "Query must be at least 8 characters", code: "invalid_query" }, 400);
  if (query.length > 400) return c.json({ error: "Query too long (max 400)", code: "invalid_query" }, 400);

  const sql = getSql(c.env);
  const created = await rows<{ id: string }>(
    sql`insert into research_runs (query, depth, status, phase) values (${query}, ${depth}, 'queued', 'plan') returning id`
  );
  const runId = created[0].id;
  scheduleContinuation(cont(c), runId);
  return c.json({ runId }, 202);
});

app.get("/api/research", async (c) => {
  const sql = getSql(c.env);
  const items = await rows<RunSummary>(
    sql`select id, query, status, phase, created_at from research_runs order by created_at desc limit 12`
  );
  return c.json({ items });
});

app.get("/api/research/:id", async (c) => {
  const sql = getSql(c.env);
  const id = c.req.param("id");
  const run = await getRun(sql, id).catch(() => null);
  if (!run) return c.json({ error: "Run not found", code: "not_found" }, 404);

  const [steps, subQuestions, sources] = await Promise.all([
    rows<AgentStep>(sql`
      select id, run_id, seq, agent, phase, title, detail, status, tool_name, tokens_in, tokens_out, model, latency_ms, created_at
      from agent_steps where run_id = ${id}::uuid order by seq asc`),
    getSubQuestions(sql, id) as Promise<SubQuestion[]>,
    rows<Source>(sql`
      select id, run_id, sub_question_id, url, title, snippet, provider, domain, content_chars, fetched
      from sources where run_id = ${id}::uuid order by created_at asc`),
  ]);

  // Polling doubles as the continuation driver: each read keeps the run moving.
  // The DB lease makes this a no-op when another invocation already holds it.
  if ((run.status === "running" || run.status === "queued") && run.phase !== "done") {
    scheduleContinuation(cont(c), id);
  }

  const detail: RunDetail = { run, steps, subQuestions, sources };
  return c.json(detail);
});

app.post("/api/research/:id/advance", async (c) => {
  const id = c.req.param("id");
  const result = await advanceRun(c.env, id);
  if (!result.done) scheduleContinuation(cont(c), id);
  return c.json(result);
});

/** Internal continuation hook. Guarded by a shared secret. */
app.post("/api/internal/advance", async (c) => {
  if ((c.req.header("x-internal-secret") ?? "") !== (c.env.INTERNAL_SECRET ?? "")) {
    return c.json({ error: "forbidden", code: "forbidden" }, 403);
  }
  const { runId } = (await c.req.json().catch(() => ({}))) as { runId?: string };
  if (!runId) return c.json({ error: "runId required", code: "invalid" }, 400);
  const result = await advanceRun(c.env, runId);
  if (!result.done) scheduleContinuation(cont(c), runId);
  return c.json(result);
});

/* ---------------------------------------------------------------------- MCP */

app.get("/mcp", (c) =>
  c.json({
    name: "deepscope-mcp",
    version: "1.0.0",
    protocol: "2024-11-05",
    transport: "http+jsonrpc",
    tools: toolDescriptors(),
  })
);

app.post("/mcp", async (c) => {
  const payload = await c.req.json().catch(() => null);
  if (payload === null) return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);

  if (Array.isArray(payload)) {
    const out = await Promise.all(payload.map((p) => handleMcp(p)));
    const bodies = out.filter((o) => !o.notification).map((o) => o.body);
    return bodies.length ? c.json(bodies) : c.body(null, 202);
  }
  const { body, notification } = await handleMcp(payload);
  return notification ? c.body(null, 202) : c.json(body as Record<string, unknown>);
});

app.onError((e, c) => c.json({ error: e.message, code: "internal" }, 500));
app.notFound((c) => c.json({ error: "Not found", code: "not_found" }, 404));

/**
 * Cron sweeper: resumes runs whose lease lapsed (e.g. the browser was closed
 * mid-run), giving the pipeline true autonomy without any always-on compute.
 */
export default {
  fetch: app.fetch,
  scheduled: async (_event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(sweepStalledRuns(env, 3).then(() => undefined).catch(() => undefined));
  },
};
