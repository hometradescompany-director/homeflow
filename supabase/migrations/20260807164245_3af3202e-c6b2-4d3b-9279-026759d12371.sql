-- 1. Guest-owned properties + shareable link
ALTER TABLE public.properties ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS guest_token uuid;
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS share_token text;
CREATE UNIQUE INDEX IF NOT EXISTS properties_guest_token_key ON public.properties (guest_token) WHERE guest_token IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS properties_share_token_key ON public.properties (share_token) WHERE share_token IS NOT NULL;

-- 2. Room observations
CREATE TABLE public.room_observations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  twin_element_id uuid REFERENCES public.twin_elements(id) ON DELETE SET NULL,
  source_evidence_id uuid REFERENCES public.property_evidence(id) ON DELETE SET NULL,
  entity_type text NOT NULL DEFAULT 'room_observation',
  observation_kind text NOT NULL,
  statement text NOT NULL,
  basis text NOT NULL,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  confidence numeric NOT NULL DEFAULT 0.35,
  stewardship_boundary text NOT NULL DEFAULT 'home_flow',
  atlas_entity_id uuid,
  atlas_sync_status atlas_sync_status NOT NULL DEFAULT 'local',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_observations TO authenticated;
GRANT ALL ON public.room_observations TO service_role;

ALTER TABLE public.room_observations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage observations for their properties"
  ON public.room_observations FOR ALL TO authenticated
  USING (public.owns_property(property_id))
  WITH CHECK (public.owns_property(property_id));

CREATE POLICY "Admins view all observations"
  ON public.room_observations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_room_observations_updated_at
  BEFORE UPDATE ON public.room_observations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX room_observations_property_idx ON public.room_observations (property_id);
CREATE INDEX room_observations_element_idx ON public.room_observations (twin_element_id);

-- 3. Renovation pathways
CREATE TABLE public.renovation_pathways (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  twin_element_id uuid REFERENCES public.twin_elements(id) ON DELETE SET NULL,
  entity_type text NOT NULL DEFAULT 'renovation_pathway',
  pathway_tier text NOT NULL,
  intent text NOT NULL,
  scope_summary text NOT NULL,
  indicative_effort text NOT NULL,
  answers_observation_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  is_chosen boolean NOT NULL DEFAULT false,
  chosen_at timestamp with time zone,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  confidence numeric NOT NULL DEFAULT 0.35,
  stewardship_boundary text NOT NULL DEFAULT 'home_flow',
  atlas_entity_id uuid,
  atlas_sync_status atlas_sync_status NOT NULL DEFAULT 'local',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.renovation_pathways TO authenticated;
GRANT ALL ON public.renovation_pathways TO service_role;

ALTER TABLE public.renovation_pathways ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage pathways for their properties"
  ON public.renovation_pathways FOR ALL TO authenticated
  USING (public.owns_property(property_id))
  WITH CHECK (public.owns_property(property_id));

CREATE POLICY "Admins view all pathways"
  ON public.renovation_pathways FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_renovation_pathways_updated_at
  BEFORE UPDATE ON public.renovation_pathways
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX renovation_pathways_property_idx ON public.renovation_pathways (property_id);
CREATE INDEX renovation_pathways_element_idx ON public.renovation_pathways (twin_element_id);

-- 4. Retire the duplicate lead store; renders now land on the property timeline
DROP TABLE IF EXISTS public.render_submissions;