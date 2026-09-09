/**
 * Structured logging for the vendor webhook boundary. Server-only.
 *
 * One JSON line per decision, with the source, the moment, the correlation and
 * event identifiers, and a stable reason code. Nothing identifying is logged:
 * payload bodies, URLs and signatures stay out, so a log can be read and shared
 * without leaking what a customer sent.
 *
 * Refusals also reach an optional alert hook. The hook is a local seam, not a
 * network call — whoever wires it decides where an alert goes, and a throwing
 * hook can never take the endpoint down with it.
 */
export type WebhookLogLevel = "info" | "warn" | "error";

export type WebhookLogEntry = {
  level: WebhookLogLevel;
  action:
    | "webhook.received"
    | "webhook.rejected"
    | "webhook.duplicate"
    | "webhook.accepted"
    | "webhook.applied"
    | "webhook.unmapped"
    | "webhook.failed";
  source: string;
  reasonCode: string;
  eventId?: string;
  event?: string;
  correlationId?: string;
  receiptId?: string;
  problems?: string[];
  detail?: string;
};

export type WebhookAlert = WebhookLogEntry & { at: string };

type AlertHook = (alert: WebhookAlert) => void;

const alertHooks = new Set<AlertHook>();

/** Register a listener for refusals. Returns the function that removes it. */
export function onWebhookAlert(hook: AlertHook): () => void {
  alertHooks.add(hook);
  return () => alertHooks.delete(hook);
}

/** Test seam: drop every registered hook. */
export function clearWebhookAlertHooks(): void {
  alertHooks.clear();
}

const ALERTING_ACTIONS = new Set(["webhook.rejected", "webhook.failed"]);

export function webhookLog(entry: WebhookLogEntry): WebhookAlert {
  const line: WebhookAlert = { at: new Date().toISOString(), boundary: "webhook", ...entry } as WebhookAlert & {
    boundary: string;
  };

  const serialised = JSON.stringify(line);
  if (entry.level === "error") console.error(serialised);
  else if (entry.level === "warn") console.warn(serialised);
  else console.info(serialised);

  if (ALERTING_ACTIONS.has(entry.action)) {
    for (const hook of alertHooks) {
      try {
        hook(line);
      } catch {
        // An alert channel that fails must not fail the delivery it describes.
      }
    }
  }

  return line;
}
