-- Optimize per-row RLS auth calls by wrapping request-stable helpers in scalar subqueries.
-- Applied to production as migration 20261203022526_optimize_auth_rls_initplans.

ALTER POLICY "admin remove membros" ON public.memberships
  USING (private.has_org_role(org_id, ARRAY['admin'::public.org_role]) AND user_id <> (SELECT auth.uid()));

ALTER POLICY membership_self_read ON public.memberships
  USING (user_id = (SELECT auth.uid()));

ALTER POLICY "editar perfil próprio" ON public.profiles
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

ALTER POLICY "inserir perfil próprio" ON public.profiles
  WITH CHECK (id = (SELECT auth.uid()));

ALTER POLICY "perfil próprio ou colegas aprovados" ON public.profiles
  USING (
    id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.memberships mine
      JOIN public.memberships target ON target.org_id = mine.org_id
      WHERE mine.user_id = (SELECT auth.uid())
        AND mine.approved
        AND target.user_id = profiles.id
        AND (target.approved OR mine.role = 'admin'::public.org_role)
    )
  );

ALTER POLICY "usuario le suas notificacoes de tarefas" ON public.task_notifications
  USING (recipient_id = (SELECT auth.uid()) AND (SELECT private.is_member(org_id)));

ALTER POLICY "usuario marca suas notificacoes" ON public.task_notifications
  USING (recipient_id = (SELECT auth.uid()) AND (SELECT private.is_member(org_id)))
  WITH CHECK (recipient_id = (SELECT auth.uid()) AND (SELECT private.is_member(org_id)));

ALTER POLICY chat_read ON public.team_chat
  USING (
    (SELECT private.is_member(org_id))
    AND (
      audience = 'all'::text
      OR sender_id = (SELECT auth.uid())
      OR (SELECT auth.uid()) = ANY (recipients)
    )
  );

ALTER POLICY chat_send ON public.team_chat
  WITH CHECK (
    (SELECT private.is_member(org_id))
    AND sender_id = (SELECT auth.uid())
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(team_chat.recipients) AS r(uid)
      WHERE r.uid = (SELECT auth.uid())
         OR NOT EXISTS (
           SELECT 1
           FROM public.memberships m
           WHERE m.org_id = team_chat.org_id
             AND m.user_id = r.uid
         )
    )
  );
