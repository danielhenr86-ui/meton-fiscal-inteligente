-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 02/12/2026 sem arquivo no repositório.
-- A migration 20261203022526 faz alter policy sobre este nome.

drop policy if exists "perfil próprio ou colegas" on public.profiles;
drop policy if exists "perfil próprio ou colegas aprovados" on public.profiles;
create policy "perfil próprio ou colegas aprovados" on public.profiles for select to authenticated
  using (((id = (select auth.uid() as uid)) or (exists (select 1
   from (public.memberships mine
     join public.memberships target on ((target.org_id = mine.org_id)))
  where ((mine.user_id = (select auth.uid() as uid)) and mine.approved and (target.user_id = profiles.id) and (target.approved or (mine.role = 'admin'::public.org_role)))))));
