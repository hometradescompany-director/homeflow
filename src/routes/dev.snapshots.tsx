import { createFileRoute } from "@tanstack/react-router";

import { AdminGate } from "@/components/admin-gate";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { rpcSnapshotStatusFn } from "@/lib/diagnostics.functions";
import type { RpcSnapshotStatus } from "@/lib/diagnostics.server";

export const Route = createFileRoute("/dev/snapshots")({
  head: () => ({
    meta: [
      { title: "Contract Snapshots — Home Flow Developer Tools" },
      {
        name: "description",
        content:
          "Local check of the committed database function signature snapshot, with the commands to diff and verify it.",
      },
      { property: "og:title", content: "Contract Snapshots — Home Flow Developer Tools" },
      {
        property: "og:description",
        content: "Whether the committed RPC signature snapshot matches the migrations in this checkout.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminGate>
      <DevSnapshots />
    </AdminGate>
  ),
});

function DevSnapshots() {
  const load = useServerFn(rpcSnapshotStatusFn);
  const [status, setStatus] = useState<RpcSnapshotStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void load()
      .then((result) => setStatus(result as RpcSnapshotStatus))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [load]);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12">
      <h1 className="text-2xl font-semibold">Contract snapshots</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Nothing here touches the live database or the wider knowledge base. It compares the committed
        snapshot with the migrations in this checkout.
      </p>

      <section className="mt-8 rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-medium">Database function signatures</h2>
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        {!status && !error && <p className="mt-2 text-sm text-muted-foreground">Checking…</p>}
        {status && (
          <>
            <p className="mt-2 text-sm" data-testid="snapshot-verdict">
              {status.verified
                ? `Verified locally — ${status.functionCount} function signatures match the snapshot.`
                : `Not verified — ${status.drift.length} difference(s) between the migrations and the snapshot.`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Snapshot: <code>{status.snapshotPath}</code> · checked{" "}
              {new Date(status.checkedAt).toLocaleString()}
            </p>
            {status.drift.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                {status.drift.map((line) => (
                  <li key={line} className="font-mono">
                    {line}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 space-y-1 text-xs">
              <p>
                Review a diff: <code>{status.diffCommand}</code>
              </p>
              <p>
                Verify against migrations: <code>{status.verifyCommand}</code>
              </p>
              <p className="text-muted-foreground">
                How to regenerate and review safely: <code>docs/db/rpc-signature-snapshot.md</code>
              </p>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
