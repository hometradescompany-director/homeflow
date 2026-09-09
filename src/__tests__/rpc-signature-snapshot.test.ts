/**
 * SQL/RPC signature snapshot.
 *
 * Fails when any `public` function's argument list, return type, or its
 * RLS-relevant settings (security definer, pinned search_path) change without
 * the snapshot being regenerated on purpose:
 *
 *   bun run db:snapshot-rpc
 *
 * This is the guard against the class of cross-project CI failure where one
 * side calls an RPC with an argument list the database no longer has.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { parseRpcSignatures, readRpcSignatures, type RpcSignature } from "@/lib/db/rpc-signatures";

const root = process.cwd();
const snapshot = JSON.parse(
  readFileSync(path.join(root, "docs/db/rpc-signatures.json"), "utf8"),
) as RpcSignature[];

describe("SQL/RPC signature snapshot", () => {
  it("matches the committed snapshot exactly", () => {
    expect(readRpcSignatures(root)).toEqual(snapshot);
  });

  it("keeps every security definer function on a pinned search_path", () => {
    for (const signature of readRpcSignatures(root)) {
      if (!signature.securityDefiner) continue;
      expect(signature.searchPath, `${signature.name} needs SET search_path`).toBeTruthy();
    }
  });

  it("notices an argument list change", () => {
    const before = parseRpcSignatures(
      `CREATE OR REPLACE FUNCTION public.owns_property(_property_id UUID)
       RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT true $$;`,
    );
    const after = parseRpcSignatures(
      `CREATE OR REPLACE FUNCTION public.owns_property(_property_id UUID, _actor UUID)
       RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT true $$;`,
    );
    expect(before[0]!.args).toEqual(["_property_id uuid"]);
    expect(after).not.toEqual(before);
  });

  it("notices a lost security definer or search_path", () => {
    const [weakened] = parseRpcSignatures(
      `CREATE OR REPLACE FUNCTION public.owns_property(_property_id UUID)
       RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT true $$;`,
    );
    expect(weakened!.securityDefiner).toBe(false);
    expect(weakened!.searchPath).toBeNull();
  });
});
