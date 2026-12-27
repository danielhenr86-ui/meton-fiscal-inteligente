-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 09/12/2026 sem arquivo no repositório:
-- allowlist de MIME do bucket documentos (criado sem allowlist em
-- database/0002_integrity.sql).

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/xml',
  'text/xml',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/csv',
  'application/vnd.ms-excel'
]::text[]
where id = 'documentos';
