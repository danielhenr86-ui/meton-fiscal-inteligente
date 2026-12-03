-- Consolidate equivalent permissive RLS policies.
-- can_write(org_id) already grants admin and analyst roles, so separate
-- admin DELETE policies were redundant. Membership self-read remains available
-- to pending members, while approved org members can read the org roster.
-- Task INSERT retains the narrower reviewer-generated obligation path.

DROP POLICY "admin exclui" ON public.contacts;
DROP POLICY "admin exclui" ON public.news_companies;

ALTER POLICY membership_self_read ON public.memberships
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_member(org_id)));
DROP POLICY "membros veem membros" ON public.memberships;

ALTER POLICY "editores inserem" ON public.tasks
  WITH CHECK (
    public.can_write(org_id)
    OR (
      private.has_org_role(org_id, ARRAY['admin'::public.org_role, 'revisor'::public.org_role])
      AND assessment_id IS NOT NULL
      AND status = 'em_revisao'::text
      AND prazo_definitivo = false
    )
  );
DROP POLICY "revisores criam tarefas de obrigação" ON public.tasks;
