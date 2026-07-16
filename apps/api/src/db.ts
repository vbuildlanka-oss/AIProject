import { neon, neonConfig } from "@neondatabase/serverless";
import type { Env } from "./env";

neonConfig.fetchConnectionCache = true;

export type Sql = ReturnType<typeof neon>;

export const getSql = (env: Env): Sql => neon(env.DATABASE_URL);
