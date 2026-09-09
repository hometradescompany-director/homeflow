CREATE POLICY "Admins can read the Atlas outbox"
  ON public.atlas_outbox FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can read the Atlas entity map"
  ON public.atlas_entity_map FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can read cached Atlas knowledge"
  ON public.atlas_knowledge_cache FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

GRANT SELECT ON public.atlas_outbox TO authenticated;
GRANT SELECT ON public.atlas_entity_map TO authenticated;
GRANT SELECT ON public.atlas_knowledge_cache TO authenticated;
