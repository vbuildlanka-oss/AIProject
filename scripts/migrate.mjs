#!/usr/bin/env node
/**
 * Applies apps/api/migrations/*.sql to the Neon database in DATABASE_URL.
 * Usage: DATABASE_URL="postgres://..." npm run migrate
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required.\n  DATABASE_URL='postgres://...' npm run migrate");
  process.exit(1);
}

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "api", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
if (!files.length) {
  console.error(`No .sql files found in ${dir}`);
  process.exit(1);
}

const sql = neon(url);
let applied = 0;

for (const file of files) {
  const content = readFileSync(join(dir, file), "utf8");
  // Split on semicolons at statement boundaries (migrations contain no functions/DO blocks).
  const statements = content
    .split(/;\s*(?:\r?\n|$)/)
    // Strip leading comment lines so a commented statement is not skipped.
    .map((s) =>
      s
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim()
    )
    .filter((s) => s.length);

  console.log(`\n▸ ${file} (${statements.length} statements)`);
  for (const stmt of statements) {
    const label = stmt.replace(/\s+/g, " ").slice(0, 66);
    try {
      await sql(stmt);
      applied++;
      console.log(`  ✓ ${label}…`);
    } catch (e) {
      console.error(`  ✗ ${label}…\n    ${e.message}`);
      process.exit(1);
    }
  }
}

console.log(`\n✅ Migration complete — ${applied} statements applied.`);
