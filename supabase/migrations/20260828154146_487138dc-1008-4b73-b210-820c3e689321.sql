CREATE TABLE public.webhook_receipts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('render','supplier','scheduler')),
  event_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  reference TEXT,
  correlation_id TEXT,
  occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
  received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  payload JSONB NOT NULL,
  processing_state TEXT NOT NULL DEFAULT 'accepted'
    CHECK (processing_state IN ('accepted','applied','unmapped','refused')),
  processing_detail TEXT,
  applied_at TIMESTAMP WITH TIME ZONE,
  CONSTRAINT webhook_receipts_source_event_unique UNIQUE (source, event_id)
);

GRANT SELECT ON public.webhook_receipts TO authenticated;
GRANT ALL ON public.webhook_receipts TO service_role;
ALTER TABLE public.webhook_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read webhook receipts"
  ON public.webhook_receipts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS webhook_receipts_received_idx
  ON public.webhook_receipts (received_at DESC);
CREATE INDEX IF NOT EXISTS webhook_receipts_source_state_idx
  ON public.webhook_receipts (source, processing_state);

CREATE OR REPLACE FUNCTION public.protect_webhook_receipt_record()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'webhook receipts are immutable and cannot be deleted';
  END IF;
  IF NEW.source IS DISTINCT FROM OLD.source
     OR NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.event_name IS DISTINCT FROM OLD.event_name
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'the received webhook payload and its identity are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_webhook_receipt_record
  BEFORE UPDATE OR DELETE ON public.webhook_receipts
  FOR EACH ROW EXECUTE FUNCTION public.protect_webhook_receipt_record();