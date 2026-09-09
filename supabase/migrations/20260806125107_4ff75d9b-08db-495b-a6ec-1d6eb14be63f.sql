-- Shared enums / conventions (Heartbeat4)
CREATE TYPE public.atlas_sync_status AS ENUM ('local', 'pending', 'synced', 'diverged');
CREATE TYPE public.evidence_source AS ENUM ('street_view', 'aerial', 'client_upload', 'ai_render', 'council_plan', 'lidar', 'other');
CREATE TYPE public.twin_element_kind AS ENUM ('site', 'building', 'level', 'room', 'wall', 'opening', 'roof_plane', 'outdoor_zone', 'fixture', 'service');
CREATE TYPE public.material_source_kind AS ENUM ('curated', 'supplier_api', 'manufacturer_catalogue', 'bim_object', 'spec_sheet', 'user_created');

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- PROPERTIES
CREATE TABLE public.properties (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'property',
  display_name TEXT,
  formatted_address TEXT NOT NULL,
  place_id TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  lot_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  source public.evidence_source NOT NULL DEFAULT 'client_upload',
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.properties TO authenticated;
GRANT ALL ON public.properties TO service_role;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage their properties" ON public.properties FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Admins view all properties" ON public.properties FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_properties_updated_at BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Helper: does the current user own this property?
CREATE OR REPLACE FUNCTION public.owns_property(_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = _property_id AND p.owner_id = auth.uid()
  )
$$;

-- PROPERTY EVIDENCE
CREATE TABLE public.property_evidence (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'property_evidence',
  source public.evidence_source NOT NULL,
  storage_bucket TEXT,
  storage_path TEXT,
  external_url TEXT,
  media_type TEXT,
  captured_at TIMESTAMPTZ,
  heading NUMERIC,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.property_evidence TO authenticated;
GRANT ALL ON public.property_evidence TO service_role;
ALTER TABLE public.property_evidence ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage evidence for their properties" ON public.property_evidence FOR ALL TO authenticated
  USING (public.owns_property(property_id)) WITH CHECK (public.owns_property(property_id));
CREATE POLICY "Admins view all evidence" ON public.property_evidence FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_property_evidence_updated_at BEFORE UPDATE ON public.property_evidence
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX idx_property_evidence_property ON public.property_evidence(property_id);

-- TWIN ELEMENTS
CREATE TABLE public.twin_elements (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  parent_element_id UUID REFERENCES public.twin_elements(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'twin_element',
  kind public.twin_element_kind NOT NULL,
  label TEXT,
  geometry JSONB NOT NULL DEFAULT '{}'::jsonb,
  relationships JSONB NOT NULL DEFAULT '{}'::jsonb,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  source public.evidence_source NOT NULL DEFAULT 'client_upload',
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.twin_elements TO authenticated;
GRANT ALL ON public.twin_elements TO service_role;
ALTER TABLE public.twin_elements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage twin elements for their properties" ON public.twin_elements FOR ALL TO authenticated
  USING (public.owns_property(property_id)) WITH CHECK (public.owns_property(property_id));
CREATE POLICY "Admins view all twin elements" ON public.twin_elements FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_twin_elements_updated_at BEFORE UPDATE ON public.twin_elements
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX idx_twin_elements_property ON public.twin_elements(property_id);
CREATE INDEX idx_twin_elements_parent ON public.twin_elements(parent_element_id);

-- MATERIAL IDENTITIES
CREATE TABLE public.material_identities (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_type TEXT NOT NULL DEFAULT 'material_identity',
  manufacturer TEXT,
  product_family TEXT,
  sku TEXT,
  display_name TEXT NOT NULL,
  category TEXT NOT NULL,
  trade TEXT,
  colour TEXT,
  finish TEXT,
  texture_url TEXT,
  physical JSONB NOT NULL DEFAULT '{}'::jsonb,
  relationships JSONB NOT NULL DEFAULT '{}'::jsonb,
  commercial JSONB NOT NULL DEFAULT '{}'::jsonb,
  supplier_name TEXT,
  is_curated BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES auth.users ON DELETE SET NULL,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_identities TO authenticated;
GRANT ALL ON public.material_identities TO service_role;
ALTER TABLE public.material_identities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated read material library" ON public.material_identities FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "Users create their own materials" ON public.material_identities FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = created_by AND is_curated = false);
CREATE POLICY "Users update their own materials" ON public.material_identities FOR UPDATE TO authenticated
  USING (auth.uid() = created_by) WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Users delete their own materials" ON public.material_identities FOR DELETE TO authenticated
  USING (auth.uid() = created_by);
CREATE POLICY "Admins manage all materials" ON public.material_identities FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_material_identities_updated_at BEFORE UPDATE ON public.material_identities
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX idx_material_identities_category ON public.material_identities(category);

-- MATERIAL SOURCES
CREATE TABLE public.material_sources (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  material_identity_id UUID NOT NULL REFERENCES public.material_identities(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'material_source',
  kind public.material_source_kind NOT NULL,
  source_reference TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_sources TO authenticated;
GRANT ALL ON public.material_sources TO service_role;
ALTER TABLE public.material_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated read material sources" ON public.material_sources FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "Admins manage material sources" ON public.material_sources FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_material_sources_updated_at BEFORE UPDATE ON public.material_sources
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX idx_material_sources_identity ON public.material_sources(material_identity_id);

-- MATERIAL APPLICATIONS
CREATE TABLE public.material_applications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  twin_element_id UUID REFERENCES public.twin_elements(id) ON DELETE CASCADE,
  material_identity_id UUID NOT NULL REFERENCES public.material_identities(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL DEFAULT 'material_application',
  surface TEXT,
  quantity NUMERIC,
  unit TEXT,
  status TEXT NOT NULL DEFAULT 'proposed',
  installed_at TIMESTAMPTZ,
  performance_notes TEXT,
  warranty JSONB NOT NULL DEFAULT '{}'::jsonb,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.50,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_applications TO authenticated;
GRANT ALL ON public.material_applications TO service_role;
ALTER TABLE public.material_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage applications for their properties" ON public.material_applications FOR ALL TO authenticated
  USING (public.owns_property(property_id)) WITH CHECK (public.owns_property(property_id));
CREATE POLICY "Admins view all applications" ON public.material_applications FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_material_applications_updated_at BEFORE UPDATE ON public.material_applications
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX idx_material_applications_property ON public.material_applications(property_id);
CREATE INDEX idx_material_applications_element ON public.material_applications(twin_element_id);

-- PROPERTY EVENTS (append-only)
CREATE TABLE public.property_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL DEFAULT 'property_event',
  subject_entity_type TEXT,
  subject_entity_id UUID,
  event_name TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id UUID REFERENCES auth.users ON DELETE SET NULL,
  source public.evidence_source NOT NULL DEFAULT 'client_upload',
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 1.00,
  stewardship_boundary TEXT NOT NULL DEFAULT 'home_flow',
  atlas_entity_id UUID,
  atlas_sync_status public.atlas_sync_status NOT NULL DEFAULT 'local',
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.property_events TO authenticated;
GRANT ALL ON public.property_events TO service_role;
ALTER TABLE public.property_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read events for their properties" ON public.property_events FOR SELECT TO authenticated
  USING (public.owns_property(property_id));
CREATE POLICY "Owners append events for their properties" ON public.property_events FOR INSERT TO authenticated
  WITH CHECK (public.owns_property(property_id));
CREATE POLICY "Admins read all events" ON public.property_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX idx_property_events_property ON public.property_events(property_id, occurred_at DESC);