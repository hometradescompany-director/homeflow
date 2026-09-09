/**
 * Vendor webhook ledger panel.
 *
 * Answers, in one screen: what arrived, from whom, when, what happened to it,
 * and — for anything recorded but never applied — whether it can safely be run
 * again. Payload bytes never appear here; a hash stands in their place.
 */
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  browseWebhookReceipts,
  exportWebhookReceiptsCsv,
  getWebhookMetrics,
  getWebhookReplayAttempts,
  rerunWebhookReceipt,
} from "@/lib/webhooks/admin.functions";
import { WEBHOOK_SOURCES } from "@/lib/webhooks/payloads";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminGate } from "@/components/admin-gate";
import { WebhookSecretsPanel } from "@/components/webhook-secrets-panel";

export const Route = createFileRoute("/dev/webhooks")({
  head: () => ({
    meta: [
      { title: "Webhook Receipts — Home Flow" },
      {
        name: "description",
        content:
          "Operator view of inbound vendor webhooks: receipts by source and date, duplicate and refused outcomes, processing counters and safe replay.",
      },
      { property: "og:title", content: "Webhook Receipts — Home Flow" },
      {
        property: "og:description",
        content: "Receipts by source and date, outcomes, processing counters and safe replay.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <AdminGate>
      <WebhookLedgerPanel />
    </AdminGate>
  ),
  errorComponent: () => (
    <Shell>
      <p className="text-sm text-muted-foreground">
        This panel is for administrators. If you should have access and do not, ask an administrator to add you.
      </p>
    </Shell>
  ),
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-12">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">Webhook receipts</h1>
      <p className="mb-8 max-w-2xl text-sm text-muted-foreground">
        Every delivery is recorded before anything changes, so this ledger is the record of what arrived — and a
        redelivery of the same event is recognised rather than applied twice.
      </p>
      {children}
    </main>
  );
}

const OUTCOMES = ["all", "applied", "pending", "duplicate", "unmapped", "refused"] as const;

function outcomeTone(outcome: string) {
  if (outcome === "applied") return "default" as const;
  if (outcome === "refused" || outcome === "unmapped") return "destructive" as const;
  return "secondary" as const;
}

function download(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Same bytes, new outcome: the diff proves the replay ran over the stored
 * payload and shows only the fields that legitimately moved.
 */
function ReplayDiff({ receiptId }: { receiptId: string }) {
  const attemptsFn = useServerFn(getWebhookReplayAttempts);
  const attempts = useQuery({
    queryKey: ["webhook-replay-attempts", receiptId],
    queryFn: () => attemptsFn({ data: { receiptId } }),
  });

  if (attempts.isLoading) return <p className="mt-3 text-xs text-muted-foreground">Reading attempts…</p>;
  const rows = attempts.data?.attempts ?? [];
  if (rows.length === 0) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        No re-run recorded on this server instance for that receipt yet.
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-3">
      {rows.map((attempt) => (
        <div key={attempt.attemptId} className="rounded-md border bg-muted/40 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={attempt.diff.hashMatches ? "secondary" : "destructive"}>
              {attempt.diff.hashMatches ? "payload hash identical" : "payload hash differs"}
            </Badge>
            <span className="text-muted-foreground">{new Date(attempt.attemptedAt).toLocaleString()}</span>
          </div>
          <p className="mt-2 break-all font-mono text-[11px] text-muted-foreground">
            {attempt.diff.hashBefore}
            {attempt.diff.hashMatches ? null : ` → ${attempt.diff.hashAfter}`}
          </p>
          {attempt.diff.changed.length === 0 ? (
            <p className="mt-2 text-muted-foreground">No envelope field changed.</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {attempt.diff.changed.map((change) => (
                <li key={change.field}>
                  <span className="font-medium">{change.field}: </span>
                  <span className="text-muted-foreground line-through">{change.before ?? "—"}</span>
                  <span> → </span>
                  <span>{change.after ?? "—"}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-muted-foreground">
            Unchanged: {attempt.diff.unchanged.join(", ") || "none"}
          </p>
        </div>
      ))}
    </div>
  );
}

function WebhookLedgerPanel() {
  const browse = useServerFn(browseWebhookReceipts);
  const metrics = useServerFn(getWebhookMetrics);
  const rerun = useServerFn(rerunWebhookReceipt);
  const exportCsv = useServerFn(exportWebhookReceiptsCsv);
  const queryClient = useQueryClient();

  const [source, setSource] = React.useState<string>("all");
  const [outcome, setOutcome] = React.useState<string>("all");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [correlationDraft, setCorrelationDraft] = React.useState("");
  const [correlationId, setCorrelationId] = React.useState("");
  const [diffFor, setDiffFor] = React.useState<string | null>(null);

  const filters = React.useMemo(
    () => ({
      ...(source === "all" ? {} : { source }),
      ...(outcome === "all" ? {} : { outcome }),
      ...(correlationId ? { correlationId } : {}),
      ...(from ? { from: new Date(from).toISOString() } : {}),
      ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
    }),
    [source, outcome, from, to, correlationId],
  );

  const ledger = useQuery({
    queryKey: ["webhook-receipts", filters],
    queryFn: () => browse({ data: filters }),
  });

  const counters = useQuery({
    queryKey: ["webhook-metrics"],
    queryFn: () => metrics({ data: undefined as never }),
    refetchInterval: 30_000,
  });

  const replay = useMutation({
    mutationFn: (receiptId: string) => rerun({ data: { receiptId } }),
    onSuccess: (result) => {
      if (result.ok) {
        setDiffFor(result.receiptId);
        void queryClient.invalidateQueries({ queryKey: ["webhook-replay-attempts", result.receiptId] });
        toast.success(`Replayed: ${result.state}`);
      }
      else toast.error(`Not replayed: ${result.reason.replace(/_/g, " ")}`);
      void queryClient.invalidateQueries({ queryKey: ["webhook-receipts"] });
      void queryClient.invalidateQueries({ queryKey: ["webhook-metrics"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const csv = useMutation({
    mutationFn: () => exportCsv({ data: filters }),
    onSuccess: (result) => {
      download(result.csv, result.filename, "text/csv");
      toast.success(`Exported ${result.rows} rows`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function searchCorrelation(value: string) {
    const trimmed = value.trim();
    setCorrelationDraft(trimmed);
    setCorrelationId(trimmed);
    if (trimmed) {
      setSource("all");
      setOutcome("all");
    }
  }

  function exportMetrics() {
    download(
      JSON.stringify(counters.data ?? {}, null, 2),
      `webhook-metrics-${new Date().toISOString().slice(0, 19)}.json`,
      "application/json",
    );
  }

  const processing = counters.data?.processing;

  return (
    <Shell>
      <div className="space-y-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <CardTitle className="text-base">Processing counters</CardTitle>
            <Button size="sm" variant="outline" onClick={exportMetrics} disabled={!counters.data}>
              Export JSON
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {(
                ["accepted", "duplicate", "refused", "validation_failed", "signature_failed"] as const
              ).map((metric) => (
                <div key={metric} className="rounded-lg border p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">
                    {metric.replace(/_/g, " ")}
                  </p>
                  <p className="text-2xl font-semibold">{processing?.totals?.[metric] ?? 0}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Counters are live for this server instance since {processing?.since ?? "startup"}. The durable
              record of what arrived is the receipt ledger below.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Rate limit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">rate limited</p>
                <p className="text-2xl font-semibold">{processing?.totals?.rate_limited ?? 0}</p>
              </div>
              <div className="rounded-lg border p-3 sm:col-span-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">hits by source · tenant</p>
                {Object.keys(counters.data?.rateLimit?.hitsByKey ?? {}).length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">No caller has been turned away.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-sm">
                    {Object.entries(counters.data?.rateLimit?.hitsByKey ?? {}).map(([key, count]) => (
                      <li key={key} className="flex justify-between gap-4">
                        <span className="font-mono text-xs">{key}</span>
                        <span className="font-medium">{count}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Allowances are per source and per tenant:{" "}
              {Object.entries(counters.data?.rateLimit?.rules ?? {})
                .map(([key, rule]) => `${key} ${rule.limit}/${rule.windowSeconds}s`)
                .join(" · ") || "loading"}
              . Callers over the limit receive 429 with Retry-After before their body is read.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <CardTitle className="text-base">Receipts</CardTitle>
            <Button size="sm" variant="outline" onClick={() => csv.mutate()} disabled={csv.isPending}>
              Export CSV
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-muted-foreground">
                Source
                <select
                  className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm"
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                >
                  <option value="all">All</option>
                  {WEBHOOK_SOURCES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Outcome
                <select
                  className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm"
                  value={outcome}
                  onChange={(event) => setOutcome(event.target.value)}
                >
                  {OUTCOMES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Correlation id
                <div className="mt-1 flex gap-2">
                  <Input
                    className="w-64"
                    placeholder="paste a correlation id"
                    value={correlationDraft}
                    onChange={(event) => setCorrelationDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") searchCorrelation(correlationDraft);
                    }}
                  />
                  <Button size="sm" variant="secondary" onClick={() => searchCorrelation(correlationDraft)}>
                    Search
                  </Button>
                  {correlationId ? (
                    <Button size="sm" variant="ghost" onClick={() => searchCorrelation("")}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </label>
              <label className="text-xs text-muted-foreground">
                From
                <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
              </label>
              <label className="text-xs text-muted-foreground">
                To
                <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
              </label>
            </div>

            {ledger.isLoading ? (
              <p className="text-sm text-muted-foreground">Reading the ledger…</p>
            ) : (ledger.data?.receipts.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No receipts match those filters.</p>
            ) : (
              <div className="space-y-3">
                {ledger.data?.receipts.map((receipt) => (
                  <div key={receipt.id} className="rounded-lg border p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={outcomeTone(receipt.outcome)}>{receipt.outcome}</Badge>
                      <span className="text-sm font-medium">{receipt.event}</span>
                      <span className="text-xs text-muted-foreground">{receipt.source}</span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {new Date(receipt.receivedAt).toLocaleString()}
                      </span>
                    </div>
                    <dl className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <div>
                        <dt className="inline font-medium">event id: </dt>
                        <dd className="inline break-all">{receipt.eventId}</dd>
                      </div>
                      <div>
                        <dt className="inline font-medium">correlation id: </dt>
                        <dd className="inline break-all">
                          {receipt.correlationId ? (
                            <button
                              type="button"
                              className="underline underline-offset-2"
                              onClick={() => searchCorrelation(receipt.correlationId as string)}
                            >
                              {receipt.correlationId}
                            </button>
                          ) : (
                            "—"
                          )}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="inline font-medium">payload sha256: </dt>
                        <dd className="inline break-all font-mono">{receipt.payloadSha256}</dd>
                      </div>
                      {receipt.processingDetail ? (
                        <div className="sm:col-span-2">
                          <dt className="inline font-medium">detail: </dt>
                          <dd className="inline">{receipt.processingDetail}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <div className="mt-3 flex items-center gap-3">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!receipt.replayable || replay.isPending}
                        onClick={() => replay.mutate(receipt.id)}
                      >
                        Re-run handling
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDiffFor(diffFor === receipt.id ? null : receipt.id)}
                      >
                        {diffFor === receipt.id ? "Hide diff" : "Compare re-runs"}
                      </Button>
                      {receipt.replayable ? null : (
                        <span className="text-xs text-muted-foreground">
                          {receipt.replayBlockedReason?.replace(/_/g, " ")}
                        </span>
                      )}
                    </div>
                    {diffFor === receipt.id ? <ReplayDiff receiptId={receipt.id} /> : null}
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Replay is available for {ledger.data?.replayWindowHours ?? 24} hours after a delivery, and never for
              a receipt that was already applied.
            </p>
          </CardContent>
        </Card>
      </div>
      <div className="mt-10">
        <WebhookSecretsPanel />
      </div>
    </Shell>
  );
}
