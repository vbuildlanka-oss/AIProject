import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppCtx } from "./lib";
import { auth } from "./lib";
import authRouter from "./auth";
import workflowRouter from "./workflows";
import triggerRouter from "./trigger";
import runsRouter from "./runs";

const app = new Hono<AppCtx>();

app.use("*", async (c, next) => cors({ origin: c.env.CORS_ORIGIN || "*", allowHeaders: ["authorization", "content-type"], allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"] })(c, next));

app.get("/health", (c) => c.json({ ok: true, service: "SESWO", vendor: "VBUILD(TM)" }));

app.route("/auth", authRouter);
app.use("/workflows/*", auth);
app.route("/workflows", workflowRouter);
app.use("/workflows/:id/trigger", auth);
app.route("/workflows", triggerRouter);
app.use("/runs/*", auth);
app.route("/runs", runsRouter);

app.onError((e, c) => c.json({ error: e.message, code: "internal" }, 500));

export default app;
