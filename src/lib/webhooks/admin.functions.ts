/**
 * Admin server functions for the webhook boundary. Thin wrappers only.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const browseWebhookReceipts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      source?: string;
      correlationId?: string;
      from?: string;
      to?: string;
      outcome?: string;
      limit?: number;
    }) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    const { assertWebhookAdmin } = await import("./admin-auth.server");
    await assertWebhookAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { listWebhookReceipts, receiptLedgerCounts, RECEIPT_REPLAY_WINDOW_HOURS } = await import(
      "./admin.server"
    );
    const [receipts, counts] = await Promise.all([
      listWebhookReceipts(supabaseAdmin, data),
      receiptLedgerCounts(supabaseAdmin),
    ]);
    return { receipts, counts, replayWindowHours: RECEIPT_REPLAY_WINDOW_HOURS };
  });

export const getWebhookMetrics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertWebhookAdmin } = await import("./admin-auth.server");
    await assertWebhookAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { webhookMetricsSnapshot } = await import("./metrics");
    const { rateLimitSnapshot } = await import("./rate-limit");
    const { receiptLedgerCounts } = await import("./admin.server");
    return {
      generatedAt: new Date().toISOString(),
      processing: webhookMetricsSnapshot(),
      rateLimit: rateLimitSnapshot(),
      ledger: await receiptLedgerCounts(supabaseAdmin),
    };
  });

export const rerunWebhookReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { receiptId: string }) => {
    if (!input?.receiptId) throw new Error("A receipt id is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { assertWebhookAdmin } = await import("./admin-auth.server");
    await assertWebhookAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { replayWebhookReceipt } = await import("./admin.server");
    return replayWebhookReceipt(supabaseAdmin, data.receiptId, { attemptedBy: context.userId });
  });

export const getWebhookReplayAttempts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { receiptId?: string; correlationId?: string }) => input ?? {})
  .handler(async ({ data, context }) => {
    const { assertWebhookAdmin } = await import("./admin-auth.server");
    await assertWebhookAdmin(context);
    const { replayAttempts } = await import("./admin.server");
    return { attempts: replayAttempts(data) };
  });

export const exportWebhookReceiptsCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      source?: string;
      correlationId?: string;
      from?: string;
      to?: string;
      outcome?: string;
      limit?: number;
    }) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    const { assertWebhookAdmin } = await import("./admin-auth.server");
    await assertWebhookAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { listWebhookReceipts, receiptsToCsv, replayAttempts } = await import("./admin.server");
    const receipts = await listWebhookReceipts(supabaseAdmin, data);
    const attempts = replayAttempts(
      data.correlationId ? { correlationId: data.correlationId } : {},
    );
    return {
      filename: `webhook-receipts-${new Date().toISOString().slice(0, 19)}.csv`,
      csv: receiptsToCsv(receipts, attempts),
      rows: receipts.length + attempts.length,
    };
  });
