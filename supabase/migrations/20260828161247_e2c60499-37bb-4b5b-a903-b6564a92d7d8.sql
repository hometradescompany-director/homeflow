CREATE INDEX IF NOT EXISTS webhook_receipts_correlation_id_idx
  ON public.webhook_receipts (correlation_id, received_at DESC)
  WHERE correlation_id IS NOT NULL;