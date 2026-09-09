/**
 * Drift protection for the vendored Atlas contracts.
 *
 * The three files under `src/contracts/**` are Atlas's, copied verbatim. A
 * local edit to any of them is the exact failure this reconciliation exists to
 * prevent: it would make Home Flow compile against a contract Atlas never
 * published. So each file is hashed, and the digest recorded in its SOURCE.md
 * is the authority.
 *
 * A failure here is renewed deliberately — new copy, new digest, new commit
 * recorded — never by loosening the test.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ATLAS_SOURCE_COMMIT = "6ba008eca5f286cbb388865a5095cd27a39d1afe";

const VENDORED = [
  {
    name: "atlas-knowledge/v1",
    dir: "src/contracts/atlas-knowledge/v1",
    atlasPath: "src/contracts/atlas-knowledge/v1/index.ts",
    sha256: "fe44ed18c2f0449070492de3e53d9c538a2f4036682aa3c4ad545fe95eabff24",
  },
  {
    name: "atlas-entity/v1",
    dir: "src/contracts/atlas-entity/v1",
    atlasPath: "src/modules/entity-core/lib/external-map.ts",
    sha256: "182e5efe2876a459e877f6bd12728f8c047ac2319eb86c87615edba6214a6266",
  },
  {
    name: "atlas-event/v1",
    dir: "src/contracts/atlas-event/v1",
    atlasPath: "src/modules/gateway/lib/event-ingest.ts",
    sha256: "9c0ac3450f608397e4d71f033fe216a1987cde93615e7506ace103cc8812d4e1",
  },
] as const;

function read(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("vendored Atlas contracts", () => {
  for (const contract of VENDORED) {
    it(`${contract.name} is byte-identical to the recorded Atlas copy`, () => {
      const digest = createHash("sha256").update(read(`${contract.dir}/index.ts`), "utf8").digest("hex");
      expect(
        digest,
        `${contract.dir}/index.ts has changed. Vendored Atlas contracts are never edited locally — ` +
          "adapt in src/lib/atlas/adapters.ts, or renew the copy and its SOURCE.md digest together.",
      ).toBe(contract.sha256);
    });

    it(`${contract.name} records its provenance`, () => {
      const source = read(`${contract.dir}/SOURCE.md`);
      expect(source).toContain(ATLAS_SOURCE_COMMIT);
      expect(source).toContain(contract.atlasPath);
      expect(source).toContain(contract.sha256);
      expect(source).toContain("2026-08-28");
    });
  }

  it("does not import anything from outside itself", () => {
    for (const contract of VENDORED) {
      const body = read(`${contract.dir}/index.ts`);
      expect(body, `${contract.name} gained an import`).not.toMatch(/^\s*import\s/m);
    }
  });
});
