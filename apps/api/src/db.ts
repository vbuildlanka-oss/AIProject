import { neon, neonConfig } from "@neondatabase/serverless";
import type { Env } from "./env";

neonConfig.fetchConnectionCache = true;

export type Sql = ReturnType<typeof neon>;

export const getSql = (env: Env): Sql => neon(env.DATABASE_URL);

/** Neon's tagged-template client returns rows; this narrows the type at call sites. */
export const rows = async <T>(p: unknown): Promise<T[]> => (await p) as unknown as T[];
