CREATE POLICY "Users read own property evidence files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'property-evidence'
  AND (
    public.owns_property(NULLIF(split_part(name, '/', 1), '')::uuid)
    OR public.has_role(auth.uid(), 'admin')
  )
);

CREATE POLICY "Users write own property evidence files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-evidence'
  AND public.owns_property(NULLIF(split_part(name, '/', 1), '')::uuid)
);

CREATE POLICY "Users delete own property evidence files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'property-evidence'
  AND public.owns_property(NULLIF(split_part(name, '/', 1), '')::uuid)
);