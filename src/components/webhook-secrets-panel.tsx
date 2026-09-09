/**
 * Signing secrets, as a rotation rather than a value.
 *
 * Shows which of the three slots — current, next, previous — is filled for each
 * signing relationship, which variable holds it, and a non-reversible
 * fingerprint so two slots can be compared. Secrets are never displayed, and
 * Home Flow will not sign a sample for you: it only tells you which slot a
 * signature the caller already produced actually matches.
 */
import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  getWebhookSecretStatus,
  verifyWebhookSample,
} from "@/lib/webhooks/secrets-admin.functions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const REASONS: Record<string, string> = {
  unknown_group: "That signing relationship is not one Home Flow knows.",
  not_verifiable: "That secret is used for signing outbound calls, so there is nothing to check against.",
  no_secrets_configured: "No secret is configured for that relationship yet.",
  no_matching_secret: "None of the active secrets produced that signature.",
};

export function WebhookSecretsPanel() {
  const readStatus = useServerFn(getWebhookSecretStatus);
  const verify = useServerFn(verifyWebhookSample);

  const status = useQuery({ queryKey: ["webhook-secret-status"], queryFn: () => readStatus() });

  const [groupId, setGroupId] = React.useState("");
  const [rawBody, setRawBody] = React.useState("");
  const [timestamp, setTimestamp] = React.useState("");
  const [deliveryId, setDeliveryId] = React.useState("");
  const [signature, setSignature] = React.useState("");

  const check = useMutation({
    mutationFn: () =>
      verify({
        data: {
          groupId: groupId || (status.data?.groups.find((group) => group.verifiable)?.id ?? ""),
          rawBody,
          timestamp,
          signature,
          ...(deliveryId ? { deliveryId } : {}),
        },
      }),
  });

  if (status.isLoading) {
    return <p className="text-sm text-muted-foreground">Reading the rotation…</p>;
  }
  if (status.isError || !status.data) {
    return <p className="text-sm text-muted-foreground">Signing secrets are visible to administrators only.</p>;
  }

  const verifiable = status.data.groups.filter((group) => group.verifiable);
  const selected = groupId || verifiable[0]?.id || "";
  const instructions = status.data.groups.find((group) => group.id === selected)?.instructions ?? null;
  const result = check.data;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Signing secrets</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {status.data.groups.map((group) => (
            <div key={group.id} className="rounded-lg border border-border/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{group.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {group.direction === "inbound" ? "Verifies arrivals" : "Signs departures"} ·{" "}
                    {group.activeCount} active
                  </p>
                </div>
                {group.duplicateSlots.length > 0 ? (
                  <Badge variant="secondary">
                    Same value in {group.duplicateSlots.join(" and ")}
                  </Badge>
                ) : null}
              </div>

              <div className="mt-3 space-y-2">
                {group.slots.map((slot) => (
                  <div
                    key={slot.slot}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-2 text-sm last:border-0 last:pb-0"
                  >
                    <span className="capitalize text-muted-foreground">{slot.slot}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {slot.envVar ?? slot.candidates[0] ?? "—"}
                    </span>
                    <span className="flex items-center gap-2">
                      {slot.fingerprint ? (
                        <span className="font-mono text-xs">{slot.fingerprint}</span>
                      ) : null}
                      {slot.usingSharedFallback ? <Badge variant="secondary">Shared fallback</Badge> : null}
                      <Badge variant={slot.configured ? "default" : "secondary"}>
                        {slot.configured ? "Set" : "Not set"}
                      </Badge>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            A fingerprint is a one-way digest, not a secret. Rotate by filling the <em>next</em> slot, letting the
            caller switch, then moving the old value to <em>previous</em> and removing it once no deliveries match it.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Verify a sample payload</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Paste a delivery the caller already signed. Home Flow reports which slot matched — it will not produce a
            signature for you.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Relationship</span>
              <select
                value={selected}
                onChange={(event) => setGroupId(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {verifiable.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Timestamp header</span>
              <Input value={timestamp} onChange={(event) => setTimestamp(event.target.value)} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Delivery id (Atlas only)</span>
              <Input value={deliveryId} onChange={(event) => setDeliveryId(event.target.value)} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Signature header</span>
              <Input value={signature} onChange={(event) => setSignature(event.target.value)} />
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">Raw body, exactly as sent</span>
            <Textarea
              value={rawBody}
              onChange={(event) => setRawBody(event.target.value)}
              rows={5}
              className="font-mono text-xs"
            />
          </label>
          {instructions ? (
            <p className="text-xs text-muted-foreground">
              {instructions.scheme} over <code>{instructions.signedMaterial}</code>. Headers:{" "}
              {instructions.headers.join(", ")}.
            </p>
          ) : null}
          <div className="flex items-center gap-3">
            <Button
              onClick={() => check.mutate()}
              disabled={check.isPending || !rawBody || !timestamp || !signature}
            >
              {check.isPending ? "Checking…" : "Check signature"}
            </Button>
            {check.isError ? (
              <span className="text-sm text-muted-foreground">{(check.error as Error).message}</span>
            ) : null}
            {result ? (
              <span className="text-sm">
                {result.ok ? (
                  <>
                    Matched the <strong className="capitalize">{result.matchedSlot}</strong> secret (
                    <span className="font-mono text-xs">{result.fingerprint}</span>).
                  </>
                ) : (
                  REASONS[result.reason] ?? result.reason
                )}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
