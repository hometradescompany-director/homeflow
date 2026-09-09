-- 1. dead_letter as a terminal delivery state
ALTER TYPE public.atlas_sync_status ADD VALUE IF NOT EXISTS 'dead_letter';

-- 2. atlas_outbox carries the shared integration envelope
ALTER TABLE public.atlas_outbox ALTER COLUMN property_id DROP NOT NULL;
ALTER TABLE public.atlas_outbox
  ADD COLUMN IF NOT EXISTS transport TEXT NOT NULL DEFAULT 'atlas_gateway',
  ADD COLUMN IF NOT EXISTS event_type TEXT,
  ADD COLUMN IF NOT EXISTS event_version TEXT,
  ADD COLUMN IF NOT EXISTS destination TEXT,
  ADD COLUMN IF NOT EXISTS correlation_id UUID,
  ADD COLUMN IF NOT EXISTS causation_id UUID,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS purpose TEXT,
  ADD COLUMN IF NOT EXISTS subject_ref TEXT,
  ADD COLUMN IF NOT EXISTS envelope JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS atlas_outbox_idempotency_key_idx
  ON public.atlas_outbox (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS atlas_outbox_transport_status_idx
  ON public.atlas_outbox (transport, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS atlas_outbox_correlation_idx
  ON public.atlas_outbox (correlation_id);

-- 3. every delivery attempt, in either direction
CREATE TABLE public.integration_delivery_attempts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  outbox_id UUID REFERENCES public.atlas_outbox(id) ON DELETE CASCADE,
  inbound_event_id UUID,
  direction TEXT NOT NULL CHECK (direction IN ('outbound','inbound')),
  attempt INTEGER NOT NULL CHECK (attempt > 0),
  delivery_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  correlation_id UUID,
  response_status INTEGER,
  classification TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT SELECT ON public.integration_delivery_attempts TO authenticated;
GRANT ALL ON public.integration_delivery_attempts TO service_role;
ALTER TABLE public.integration_delivery_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read integration delivery attempts"
  ON public.integration_delivery_attempts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS integration_delivery_attempts_outbox_idx
  ON public.integration_delivery_attempts (outbox_id, attempt);
CREATE INDEX IF NOT EXISTS integration_delivery_attempts_created_idx
  ON public.integration_delivery_attempts (created_at DESC);

-- 4. every inbound Atlas event, recorded exactly as it arrived
CREATE TABLE public.integration_inbound_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_id UUID NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  event_version TEXT NOT NULL,
  source TEXT NOT NULL,
  destination TEXT NOT NULL,
  subject_type TEXT,
  subject_ref TEXT,
  correlation_id UUID,
  causation_id UUID,
  purpose TEXT NOT NULL,
  occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
  received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  delivery_id UUID NOT NULL,
  verification TEXT NOT NULL CHECK (verification IN ('verified','rejected')),
  envelope JSONB NOT NULL,
  processing_state TEXT NOT NULL DEFAULT 'accepted'
    CHECK (processing_state IN ('accepted','applied','refused','unmapped','conflict')),
  processing_detail TEXT,
  applied_at TIMESTAMP WITH TIME ZONE
);

GRANT SELECT ON public.integration_inbound_events TO authenticated;
GRANT ALL ON public.integration_inbound_events TO service_role;
ALTER TABLE public.integration_inbound_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read inbound Atlas events"
  ON public.integration_inbound_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS integration_inbound_events_received_idx
  ON public.integration_inbound_events (received_at DESC);
CREATE INDEX IF NOT EXISTS integration_inbound_events_correlation_idx
  ON public.integration_inbound_events (correlation_id);

ALTER TABLE public.integration_delivery_attempts
  ADD CONSTRAINT integration_delivery_attempts_inbound_fkey
  FOREIGN KEY (inbound_event_id) REFERENCES public.integration_inbound_events(id) ON DELETE CASCADE;

-- 5. a received event is a fact: it may not be rewritten or erased
CREATE OR REPLACE FUNCTION public.protect_inbound_event_record()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'inbound integration events are immutable and cannot be deleted';
  END IF;
  IF NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.envelope IS DISTINCT FROM OLD.envelope
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.delivery_id IS DISTINCT FROM OLD.delivery_id THEN
    RAISE EXCEPTION 'the received envelope and its identity are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_inbound_event_record
  BEFORE UPDATE OR DELETE ON public.integration_inbound_events
  FOR EACH ROW EXECUTE FUNCTION public.protect_inbound_event_record();
