/**
 * The CI drift gate: the shapes Home Flow builds must equal the committed
 * snapshot byte-for-byte. Adding a field to an outbound request is a decision,
 * never an accident.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { currentWireShapes, serialiseWireShapes } from "@/lib/atlas/shapes";

const SNAPSHOT_PATH = resolve("docs/atlas/wire-shapes.json");

describe("atlas wire shape snapshot", () => {
  it("matches the committed snapshot byte-for-byte", () => {
    const committed = readFileSync(SNAPSHOT_PATH, "utf8");
    expect(serialiseWireShapes(currentWireShapes())).toBe(committed);
  });

  it("carries no identifying field path", () => {
    const shapes = currentWireShapes();
    const paths = [...Object.keys(shapes.entity), ...Object.keys(shapes.event)].join(" ").toLowerCase();
    for (const forbidden of [
      "address",
      "latitude",
      "longitude",
      "photo",
      "owner",
      "email",
      "phone",
      "storage_path",
      "signed_url",
      "full_name",
      "customer_name",
    ]) {
      expect(paths).not.toContain(forbidden);
    }
  });
});
