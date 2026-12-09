-- STAGING ONLY.
-- Direct authenticated inserts are intentionally disabled. PDF bytes and
-- metadata must be created by validate-and-upload-proposal-pdf after
-- user-scoped authorization and server-side PDF/CNPJ validation.
drop policy if exists "proposal pdf editor upload" on storage.objects;
drop policy if exists "proposal_documents_editor_insert" on public.proposal_documents;
