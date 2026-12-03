ALTER POLICY "editores enviam docs" ON storage.objects
WITH CHECK (
  bucket_id = 'documentos'
  AND private.can_write(((storage.foldername(name))[1])::uuid)
  AND lower(COALESCE(storage.extension(name), ''::text))
      <> ALL (ARRAY['pfx'::text,'p12'::text,'pem'::text,'key'::text,'cer'::text,'crt'::text])
);
