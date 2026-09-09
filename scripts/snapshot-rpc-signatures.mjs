/**
 * Regenerate — or just inspect — the committed SQL/RPC signature snapshot.
 *
 *   bun run db:diff-rpc      # prints the diff, writes nothing
 *   bun run db:snapshot-rpc  # accepts the diff into docs/db/rpc-signatures.json
 *
 * Rewrite the snapshot deliberately, only after intentionally changing a
 * function's arguments, return type, or its security/search_path settings. The
 * snapshot test fails until then, which is the point: an argument-list change
 * at the authenticated boundary should be a decision. See
 * docs/db/rpc-signature-snapshot.md for how to read a diff safely.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { readRpcSignatures } from "../src/lib/db/rpc-signatures.ts";

const diffOnly = process.argv.includes("--diff");
const root = process.cwd();
const target = path.join(root, "docs/db/rpc-signatures.json");
const signatures = readRpcSignatures(root);
const next = `${JSON.stringify(signatures, null, 2)}\n`;
const current = existsSync(target) ? readFileSync(target, "utf8") : "";

const describe = (signature) =>
  `  ${signature.name}(${signature.args.join(", ")}) -> ${signature.returns}` +
  `${signature.securityDefiner ? "  [security definer]" : ""}` +
  `${signature.searchPath ? `  search_path=${signature.searchPath}` : ""}`;

if (diffOnly) {
  if (current === next) {
    console.log(`Snapshot is up to date — ${signatures.length} function signatures match.`);
    for (const signature of signatures) console.log(describe(signature));
  } else {
    const before = current.split("\n");
    const after = next.split("\n");
    console.log("Snapshot differs from the current migrations:\n");
    for (let line = 0; line < Math.max(before.length, after.length); line += 1) {
      if (before[line] === after[line]) continue;
      if (before[line] !== undefined) console.log(`- ${before[line]}`);
      if (after[line] !== undefined) console.log(`+ ${after[line]}`);
    }
    console.log(
      "\nRead docs/db/rpc-signature-snapshot.md before accepting this." +
        "\nIf every line is intended: bun run db:snapshot-rpc",
    );
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, next, "utf8");
  console.log(`Wrote ${signatures.length} function signatures to docs/db/rpc-signatures.json`);
  for (const signature of signatures) console.log(describe(signature));
}
