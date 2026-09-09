/**
 * Snapshot (or diff) the Atlas wire shapes.
 *
 *   bun scripts/snapshot-atlas-shapes.mjs          # write docs/atlas/wire-shapes.json
 *   bun scripts/snapshot-atlas-shapes.mjs --diff   # print a diff, write nothing
 *
 * Only field paths and value types are recorded. Values are masked HMAC
 * references and differ every run, so they are never snapshotted.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] ??= "snapshot-only-secret";

const { serialiseWireShapes, currentWireShapes } = await import("../src/lib/atlas/shapes.ts");

const target = resolve("docs/atlas/wire-shapes.json");
const next = serialiseWireShapes(currentWireShapes());
const diffMode = process.argv.includes("--diff");
const current = existsSync(target) ? readFileSync(target, "utf8") : "";

if (!diffMode) {
  writeFileSync(target, next, "utf8");
  console.log(`Wrote ${target}`);
  process.exit(0);
}

if (current === next) {
  console.log("Atlas wire shapes match the committed snapshot.");
  process.exit(0);
}

const before = new Set(current.split("\n"));
const after = new Set(next.split("\n"));
console.log("Atlas wire shapes have drifted from the committed snapshot.\n");
for (const line of next.split("\n")) if (!before.has(line) && line.trim()) console.log(`+ ${line.trim()}`);
for (const line of current.split("\n")) if (!after.has(line) && line.trim()) console.log(`- ${line.trim()}`);
console.log("\nReview each line, then run `npm run atlas:shapes` to accept.");
process.exit(1);
