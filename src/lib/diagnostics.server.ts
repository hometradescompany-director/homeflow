/**
 * Server side of the diagnostics export and the developer snapshot panel.
 *
 * Read-only: it reports what already happened at the Atlas boundary and what
 * the committed RPC signature snapshot says. It never sends anything to Atlas
 * and never enables retries or sync.
 */
import { atlasSyncEnabled } from "./atlas/client.server";
import { atlasLogEntries } from "./atlas/log.server";
import type { DiagnosticLogEntry } from "./atlas/diagnostics";

export function atlasBoundaryLog(): { log: DiagnosticLogEntry[]; atlasSyncEnabled: boolean } {
  const log = atlasLogEntries().map((entry) => ({
    at: entry.at,
    level: entry.level,
    action: entry.action,
    entityType: entry.entityType,
    subjectRef: entry.subjectRef ?? null,
    recordId: entry.recordId ?? null,
    reasonCode: entry.reasonCode,
    detail: entry.detail,
    problems: entry.problems,
  }));
  return { log, atlasSyncEnabled: atlasSyncEnabled() };
}

export type RpcSnapshotStatus = {
  verified: boolean;
  functionCount: number;
  snapshotCount: number;
  drift: string[];
  snapshotPath: string;
  checkedAt: string;
  verifyCommand: string;
  diffCommand: string;
};

/**
 * Compare the committed snapshot with the signatures parsed out of the
 * migrations, exactly as the CI test does, and report the difference by name.
 */
export async function rpcSnapshotStatus(): Promise<RpcSnapshotStatus> {
  const snapshotPath = "docs/db/rpc-signatures.json";
  const commands = {
    verifyCommand: "npm run db:verify-rpc",
    diffCommand: "npm run db:diff-rpc",
  };
  try {
    const { readRpcSignatures } = await import("./db/rpc-signatures");
    const { readFileSync } = await import("node:fs");
    const current = readRpcSignatures();
    const committed = JSON.parse(readFileSync(snapshotPath, "utf8")) as {
      functions?: { name: string; args?: string[]; returns?: string }[];
    };
    const committedList = committed.functions ?? [];
    const key = (fn: { name: string; args?: string[]; returns?: string }) =>
      `${fn.name}(${(fn.args ?? []).join(", ")}) -> ${fn.returns ?? "?"}`;
    const currentKeys = new Set(current.map(key));
    const committedKeys = new Set(committedList.map(key));
    const drift = [
      ...[...currentKeys].filter((k) => !committedKeys.has(k)).map((k) => `only in migrations: ${k}`),
      ...[...committedKeys].filter((k) => !currentKeys.has(k)).map((k) => `only in snapshot: ${k}`),
    ];
    return {
      verified: drift.length === 0,
      functionCount: current.length,
      snapshotCount: committedList.length,
      drift: drift.slice(0, 20),
      snapshotPath,
      checkedAt: new Date().toISOString(),
      ...commands,
    };
  } catch (cause) {
    return {
      verified: false,
      functionCount: 0,
      snapshotCount: 0,
      drift: [`Could not read the snapshot: ${cause instanceof Error ? cause.message : String(cause)}`],
      snapshotPath,
      checkedAt: new Date().toISOString(),
      ...commands,
    };
  }
}
