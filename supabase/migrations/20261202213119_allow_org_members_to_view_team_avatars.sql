-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 02/12/2026 sem arquivo no repositório.

drop policy if exists "avatar colleagues read" on storage.objects;
create policy "avatar colleagues read" on storage.objects for select to authenticated
  using (((bucket_id = 'avatars'::text) and (exists (select 1
   from (public.memberships mine
     join public.memberships target on ((target.org_id = mine.org_id)))
  where ((mine.user_id = auth.uid()) and (mine.approved = true) and ((target.user_id)::text = (storage.foldername(objects.name))[1]) and ((target.approved = true) or (mine.role = 'admin'::public.org_role)))))));
