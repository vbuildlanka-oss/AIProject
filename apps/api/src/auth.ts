import { Hono } from "hono";
import type { AppCtx } from "./lib";
import { err, isEmail, isStr, auth } from "./lib";
import { getSql } from "./db";
import { num } from "./env";
import { hashPassword, verifyPassword, signJwt, verifyJwt, nowSec } from "./crypto";

const app = new Hono<AppCtx>();

async function issue(env: AppCtx["Bindings"], userId: string, family: string) {
  const sql = getSql(env);
  const accessTtl = num(env.ACCESS_TTL_SECONDS, 900);
  const refreshTtl = num(env.REFRESH_TTL_SECONDS, 604800);
  const rt = (await sql`insert into refresh_tokens (family, user_id, expires_at)
    values (${family}::uuid, ${userId}::uuid, to_timestamp(${nowSec() + refreshTtl})) returning jti`) as { jti: string }[];
  const jti = rt[0].jti;
  const access = await signJwt({ sub: userId, typ: "access", iat: nowSec(), exp: nowSec() + accessTtl }, env.JWT_SECRET);
  const refresh = await signJwt({ sub: userId, typ: "refresh", jti, family, iat: nowSec(), exp: nowSec() + refreshTtl }, env.JWT_SECRET);
  return { access, refresh };
}

app.post("/register", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  if (!isEmail(b.email) || !isStr(b.password, 8)) return err(c, 400, "invalid_input", "Valid email and 8+ char password required");
  const sql = getSql(c.env);
  const exists = (await sql`select 1 from users where email = ${b.email}`) as unknown[];
  if (exists.length) return err(c, 409, "email_taken");
  const hash = await hashPassword(b.password);
  const rows = (await sql`insert into users (email, password_hash) values (${b.email}, ${hash}) returning id`) as { id: string }[];
  await sql`insert into profiles (user_id, display_name) values (${rows[0].id}::uuid, ${b.email})`;
  return c.json({ userId: rows[0].id }, 201);
});

app.post("/login", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  if (!isEmail(b.email) || !isStr(b.password)) return err(c, 400, "invalid_input");
  const sql = getSql(c.env);
  const rows = (await sql`select id, password_hash from users where email = ${b.email}`) as { id: string; password_hash: string }[];
  if (!rows.length || !(await verifyPassword(b.password, rows[0].password_hash))) return err(c, 401, "invalid_credentials");
  return c.json(await issue(c.env, rows[0].id, crypto.randomUUID()));
});

app.post("/refresh", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const payload = isStr(b.refresh) ? await verifyJwt(b.refresh, c.env.JWT_SECRET) : null;
  if (!payload || payload.typ !== "refresh") return err(c, 401, "invalid_token");
  const sql = getSql(c.env);
  const jti = String(payload.jti), family = String(payload.family);
  const rows = (await sql`select used, revoked, expires_at from refresh_tokens where jti = ${jti}::uuid`) as
    { used: boolean; revoked: boolean; expires_at: string }[];
  const row = rows[0];
  if (!row || row.revoked || new Date(row.expires_at).getTime() < Date.now()) return err(c, 401, "invalid_token");
  if (row.used) {
    await sql`update refresh_tokens set revoked = true where family = ${family}::uuid`;
    return err(c, 401, "token_reuse_detected");
  }
  await sql`update refresh_tokens set used = true where jti = ${jti}::uuid`;
  return c.json(await issue(c.env, String(payload.sub), family));
});

app.post("/logout", auth, async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const payload = isStr(b.refresh) ? await verifyJwt(b.refresh, c.env.JWT_SECRET) : null;
  if (payload?.family) await getSql(c.env)`update refresh_tokens set revoked = true where family = ${String(payload.family)}::uuid`;
  return c.body(null, 204);
});

export default app;
