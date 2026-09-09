/**
 * Integration health panel.
 *
 * Answers, in one screen, the only questions that matter during an outage:
 * is the link configured, what is waiting, what gave up, what came back, and
 * what Atlas sent that Home Flow recorded but refused to apply.
 */
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";

import { AdminGate } from "@/components/admin-gate";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  exportIntegrationAudit,
  getInboundExceptions,
  getIntegrationHealth,
  replayInboundEvent,
  replayOutboundEvent,
  requestAtlasResync,
} from "@/lib/integration/health.functions";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/dev/integration")({
  head: () => ({
    meta: [
      { title: "Atlas Integration Health — Home Flow" },
      {
        name: "description",
        content:
          "Operator view of the Home Flow to Atlas link: configuration, queued events, delivery attempts and events received from Atlas.",
      },
      { property: "og:title", content: "Atlas Integration Health — Home Flow" },
      {
        property: "og:description",
        content: "Configuration, queued events, delivery attempts and inbound Atlas events.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <AdminGate>
      <IntegrationHealthPanel />
    </AdminGate>
  ),
  errorComponent: () => (
    <Shell>
      <p className="text-sm text-muted-foreground">
        This panel is for administrators. If you should have access and do not, ask an administrator to add you.
      </p>
    </Shell>
  ),
  notFoundComponent: () => (
    <Shell>
      <p className="text-sm text-muted-foreground">Nothing here.</p>
    </Shell>
  ),
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-12">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">Atlas integration health</h1>
      <p className="mb-8 max-w-2xl text-sm text-muted-foreground">
        Home Flow records its own events first and delivers them separately, so nothing here can hold up a
        walkthrough. What is waiting is waiting safely.
      </p>
      {children}
    </main>
  );
}

function State({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/60 py-2 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={ok ? "default" : "secondary"}>{ok ? "Configured" : "Not set"}</Badge>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border/60 p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function IntegrationHealthPanel() {
  const fetchHealth = useServerFn(getIntegrationHealth);
  const replay = useServerFn(replayOutboundEvent);
  const queryClient = useQueryClient();

  const health = useQuery({
    queryKey: ["integration-health"],
    queryFn: () => fetchHealth(),
    refetchInterval: 30_000,
  });

  const replayMutation = useMutation({
    mutationFn: (outboxId: string) => replay({ data: { outboxId } }),
    onSuccess: (result) => {
      toast.success(result.ok ? "Replayed that event." : `Could not replay it: ${result.reason}.`);
      void queryClient.invalidateQueries({ queryKey: ["integration-health"] });
    },
    onError: (cause: Error) => toast.error(cause.message),
  });

  if (health.isLoading) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">Reading the link…</p>
      </Shell>
    );
  }

  if (health.isError || !health.data) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">
          This panel is for administrators. Sign in with an administrator account to see it.
        </p>
      </Shell>
    );
  }

  const data = health.data;

  return (
    <Shell>
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <State ok={data.configuration.atlasEndpointConfigured} label="Atlas endpoint" />
            <State ok={data.configuration.outboundSecretConfigured} label="Signing secret, Home Flow to Atlas" />
            <State ok={data.configuration.inboundSecretConfigured} label="Signing secret, Atlas to Home Flow" />
            <State ok={data.configuration.subjectMaskConfigured} label="Subject masking key" />
            <State ok={data.configuration.drainSecretConfigured} label="Scheduler secret" />
            <div className="flex items-center justify-between gap-4 pt-2 text-sm">
              <span className="text-muted-foreground">Replay window</span>
              <span className="tabular-nums">{data.configuration.replayToleranceSeconds}s</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Outbound to Atlas</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-3">
            <Metric label="Waiting" value={data.outbound.pending} />
            <Metric label="Delivered" value={data.outbound.synced} />
            <Metric label="Gave up" value={data.outbound.deadLetter} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inbound from Atlas</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Metric label="Received" value={data.inbound.received} />
            <Metric label="Applied" value={data.inbound.applied} />
            <Metric label="Recorded only" value={data.inbound.unmapped} />
            <Metric label="Refused" value={data.inbound.refused} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Gave up, awaiting a decision</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.stalled.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing has given up.</p>
            ) : (
              data.stalled.map((row) => (
                <div key={row.id} className="rounded-lg border border-border/60 p-3 text-sm">
                  <p className="font-medium">{row.eventType ?? "event"}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.attempts} attempts · {row.lastError ?? "no reason recorded"}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    disabled={replayMutation.isPending}
                    onClick={() => replayMutation.mutate(row.id)}
                  >
                    Send it again
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Recent delivery attempts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.recentAttempts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attempts recorded yet.</p>
          ) : (
            data.recentAttempts.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-3 border-b border-border/60 py-2 text-sm last:border-0">
                <Badge variant="outline">{row.direction}</Badge>
                <span className="font-medium">{row.eventType}</span>
                <span className="text-muted-foreground">attempt {row.attempt}</span>
                <span className="text-muted-foreground">{row.classification}</span>
                {row.responseStatus ? <span className="tabular-nums text-muted-foreground">{row.responseStatus}</span> : null}
                {row.detail ? <span className="text-xs text-muted-foreground">{row.detail}</span> : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <InboundExceptions />

      <AuditExport />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Events received from Atlas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.recentInbound.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing received yet.</p>
          ) : (
            data.recentInbound.map((row) => (
              <div key={row.id} className="border-b border-border/60 py-2 text-sm last:border-0">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium">{row.eventType}</span>
                  <Badge variant={row.processingState === "applied" ? "default" : "secondary"}>
                    {row.processingState}
                  </Badge>
                </div>
                {row.processingDetail ? (
                  <p className="mt-1 text-xs text-muted-foreground">{row.processingDetail}</p>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </Shell>
  );
}

/**
 * What Atlas said that Home Flow could not act on.
 *
 * Every row names the exact event, the exact reason, and one safe next step:
 * ask Atlas again. Nothing here edits what Atlas sent.
 */
function InboundExceptions() {
  const fetchExceptions = useServerFn(getInboundExceptions);
  const replayInbound = useServerFn(replayInboundEvent);
  const resync = useServerFn(requestAtlasResync);
  const queryClient = useQueryClient();

  const groups = useQuery({
    queryKey: ["inbound-exceptions"],
    queryFn: () => fetchExceptions(),
    refetchInterval: 60_000,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["inbound-exceptions"] });
    void queryClient.invalidateQueries({ queryKey: ["integration-health"] });
  };

  const replayMutation = useMutation({
    mutationFn: (eventId: string) => replayInbound({ data: { eventId } }),
    onSuccess: (result) => {
      toast[result.ok ? "success" : "error"](
        result.ok
          ? `Mapped again: ${result.previousState} → ${result.processingState}.`
          : `Not replayed: ${result.reason}.`,
      );
      refresh();
    },
    onError: (cause: Error) => toast.error(cause.message),
  });

  const resyncMutation = useMutation({
    mutationFn: (eventId: string) => resync({ data: { eventId } }),
    onSuccess: (result) => {
      toast[result.ok ? "success" : "error"](
        result.ok ? "Asked Atlas to resend what it knows." : `Could not ask: ${result.reason}.`,
      );
      refresh();
    },
    onError: (cause: Error) => toast.error(cause.message),
  });

  const data = groups.data ?? [];

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">Recorded but not applied</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {groups.isLoading ? (
          <p className="text-sm text-muted-foreground">Reading disagreements…</p>
        ) : data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing is unresolved. Everything Atlas sent has either been applied or has no bearing on Home Flow
            state.
          </p>
        ) : (
          data.map((group) => (
            <div key={group.subjectRef ?? "unattributed"} className="rounded-lg border border-border/60 p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {group.subjectType ?? "no subject"} · {group.subjectRef ? "reference" : "unattributed"}
              </p>
              <p className="break-all font-mono text-xs">{group.subjectRef ?? "—"}</p>
              <div className="mt-3 space-y-3">
                {group.events.map((event) => (
                  <div key={event.id} className="border-t border-border/60 pt-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{event.eventType}</span>
                      <Badge variant="secondary">{event.processingState}</Badge>
                      {event.resyncRequested ? <Badge variant="outline">Resync asked</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{event.reason}</p>
                    <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                      event_id {event.eventId}
                      {event.correlationId ? ` · correlation ${event.correlationId}` : ""}
                    </p>
                    {event.dataKeys.length > 0 ? (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        fields: {event.dataKeys.join(", ")}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={replayMutation.isPending}
                        onClick={() => replayMutation.mutate(event.eventId)}
                      >
                        Try mapping again
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={resyncMutation.isPending}
                        onClick={() => resyncMutation.mutate(event.eventId)}
                      >
                        Ask Atlas to resync
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

/** One file an auditor can keep: attempts and received events, unaltered. */
function AuditExport() {
  const exportAudit = useServerFn(exportIntegrationAudit);
  const [correlationId, setCorrelationId] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  const download = useMutation({
    mutationFn: () =>
      exportAudit({
        data: {
          correlationId: correlationId.trim() || null,
          from: from ? new Date(from).toISOString() : null,
          to: to ? new Date(to).toISOString() : null,
        },
      }),
    onSuccess: (bundle) => {
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `integration-audit-${bundle.generated_at.replace(/[:.]/g, "-")}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(
        `${bundle.counts.delivery_attempts} attempts and ${bundle.counts.inbound_events} received events exported.`,
      );
    },
    onError: (cause: Error) => toast.error(cause.message),
  });

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">Audit evidence</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Delivery attempts and the immutable records of what Atlas sent, for one correlation or one window, as a
          single JSON bundle. Envelope bodies are exported as shapes, not contents.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            placeholder="Correlation id (optional)"
            value={correlationId}
            onChange={(event) => setCorrelationId(event.target.value)}
          />
          <Input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <Button disabled={download.isPending} onClick={() => download.mutate()}>
          {download.isPending ? "Assembling…" : "Download bundle"}
        </Button>
      </CardContent>
    </Card>
  );
}
