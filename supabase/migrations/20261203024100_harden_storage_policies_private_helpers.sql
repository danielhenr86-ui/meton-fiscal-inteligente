ALTER POLICY "admin remove docs" ON storage.objects
USING (
  bucket_id = 'documentos'
  AND private.has_org_role(((storage.foldername(name))[1])::uuid, ARRAY['admin'::public.org_role])
);

ALTER POLICY "chat_member_upload" ON storage.objects
WITH CHECK (
  bucket_id = 'documentos'
  AND split_part(name, '/', 2) = 'chat'
  AND split_part(name, '/', 3) = (SELECT auth.uid())::text
  AND (SELECT private.is_member((split_part(name, '/', 1))::uuid))
  AND lower(storage.extension(name)) = 'pdf'
);

ALTER POLICY "membros leem docs" ON storage.objects
USING (
  bucket_id = 'documentos'
  AND (SELECT private.is_member(((storage.foldername(name))[1])::uuid))
);
