import type { Context, Next } from "hono";
import type { Env } from "./env";
import { verifyJwt } from "./crypto";

export type AppCtx = { Bindings: Env; Variables: { userId: string } };
export type C = Context<AppCtx>;

export const err = (c: C, status: number, code: string, message?: string) =>
  c.json({ error: message ?? code, code }, status as never);

export async function auth(c: C, next: Next) {
  const header = c.req.header("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : (c.req.query("access_token") ?? "");
  const payload = token ? await verifyJwt(token, c.env.JWT_SECRET) : null;
  if (!payload || payload.typ !== "access") return err(c, 401, "unauthorized");
  c.set("userId", payload.sub);
  await next();
}

export const isEmail = (v: unknown): v is string => typeof v === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
export const isStr = (v: unknown, min = 1): v is string => typeof v === "string" && v.length >= min;
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
