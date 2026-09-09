/**
 * Audit portal-related database functions.
 *
 *   bun run db:audit-portal
 *
 * Cross-project CI has referenced RPCs such as `portal_publish_quote` that this
 * database may not hold at all. Rather than guessing, this prints what actually
 * exists — from the live schema when database credentials are present, and from
 * the committed migrations either way — so the mismatch can be settled by
 * evidence instead of by memory.
 *
 * Read-only. It never writes, and it prints no row data.
 */
import { execFileSync } from "node:child_process";

import { readRpcSignatures } from "../src/lib/db/rpc-signatures.ts";

const PATTERN = process.argv[2] ?? "portal";

function heading(text) {
  console.log(`\n== ${text} ==`);
}

heading(`Committed migrations matching "${PATTERN}"`);
const declared = readRpcSignatures(process.cwd()).filter((signature) =>
  signature.name.includes(PATTERN.toLowerCase()),
);
if (declared.length === 0) {
  console.log(`No public function name contains "${PATTERN}" in supabase/migrations.`);
} else {
  for (const signature of declared) {
    console.log(
      `${signature.name}(${signature.args.join(", ")}) -> ${signature.returns}` +
        `${signature.securityDefiner ? "  [security definer]" : ""}`,
    );
  }
}

heading(`Live schema matching "${PATTERN}"`);
if (!process.env["PGHOST"]) {
  console.log("No database connection in this environment (PGHOST unset); migrations only.");
  process.exit(0);
}

const sql = `
  SELECT n.nspname || '.' || p.proname AS name,
         pg_get_function_identity_arguments(p.oid) AS args,
         pg_get_function_result(p.oid) AS returns,
         p.prosecdef AS security_definer,
         coalesce(array_to_string(p.proconfig, ' '), '') AS settings
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND p.proname ILIKE '%${PATTERN.replace(/[^a-z0-9_]/gi, "")}%'
  ORDER BY 1;
`;

try {
  const out = execFileSync("psql", ["-X", "-A", "-F", " | ", "-c", sql], { encoding: "utf8" });
  console.log(out.trim() || "No matching function in the live schema.");
} catch (cause) {
  console.log(`Could not query the live schema: ${cause instanceof Error ? cause.message : cause}`);
}
