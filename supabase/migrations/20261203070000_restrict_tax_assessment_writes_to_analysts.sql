drop policy if exists "membros gravam comparativos tributarios" on public.tax_regime_assessments;
create policy "analistas gravam comparativos tributarios" on public.tax_regime_assessments
 for insert to authenticated with check (
  created_by=(select auth.uid())
  and exists (
   select 1 from public.memberships m
   where m.org_id=tax_regime_assessments.org_id
     and m.user_id=(select auth.uid())
     and m.approved=true
     and m.role in ('admin','analista')
  )
 );
