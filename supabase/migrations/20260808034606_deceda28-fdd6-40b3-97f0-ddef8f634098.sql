ALTER TYPE public.atlas_sync_status ADD VALUE IF NOT EXISTS 'failed';

CREATE TABLE public.atlas_entity_map (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  external_id text NOT NULL,
  atlas_entity_id uuid,
  contract_version text NOT NULL DEFAULT 'atlas-entity/v1',
  sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT atlas_entity_map_local_unique UNIQUE (entity_type, entity_id),
  CONSTRAINT atlas_entity_map_external_unique UNIQUE (external_id)
);

GRANT ALL ON public.atlas_entity_map TO service_role;
ALTER TABLE public.atlas_entity_map ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.atlas_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  subject_entity_type text NOT NULL,
  subject_entity_id uuid,
  event_name text NOT NULL,
  occurred_at timestamp with time zone NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_sequence bigserial NOT NULL,
  contract_version text NOT NULL DEFAULT 'atlas-event/v1',
  status public.atlas_sync_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamp with time zone NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT ALL ON public.atlas_outbox TO service_role;
ALTER TABLE public.atlas_outbox ENABLE ROW LEVEL SECURITY;

CREATE INDEX atlas_outbox_due_idx ON public.atlas_outbox (status, next_attempt_at);

CREATE OR REPLACE FUNCTION public.atlas_outbox_payload_is_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
     OR NEW.payload::text IS DISTINCT FROM OLD.payload::text
     OR NEW.event_name IS DISTINCT FROM OLD.event_name
     OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.subject_entity_type IS DISTINCT FROM OLD.subject_entity_type
     OR NEW.subject_entity_id IS DISTINCT FROM OLD.subject_entity_id THEN
    RAISE EXCEPTION 'atlas_outbox queued events are immutable; only delivery metadata may change';
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER atlas_outbox_immutable
BEFORE UPDATE ON public.atlas_outbox
FOR EACH ROW EXECUTE FUNCTION public.atlas_outbox_payload_is_immutable();

CREATE TRIGGER update_atlas_entity_map_updated_at
BEFORE UPDATE ON public.atlas_entity_map
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.atlas_knowledge_cache (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  domain text NOT NULL,
  query_key text NOT NULL,
  contract_version text NOT NULL,
  knowledge_version text NOT NULL,
  payload jsonb NOT NULL,
  fetched_at timestamp with time zone NOT NULL DEFAULT now(),
  stale_after timestamp with time zone NOT NULL DEFAULT (now() + interval '6 hours'),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT atlas_knowledge_cache_identity UNIQUE (domain, query_key, contract_version, knowledge_version)
);

GRANT ALL ON public.atlas_knowledge_cache TO service_role;
ALTER TABLE public.atlas_knowledge_cache ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_atlas_knowledge_cache_updated_at
BEFORE UPDATE ON public.atlas_knowledge_cache
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();