-- STAGING ONLY: remove direct anonymous table access and isolate session state.
revoke all privileges on all tables in schema public from anon;
revoke all privileges on table public.active_sessions from authenticated;

-- Session registration and status are authenticated-only RPCs.
revoke execute on function public.claim_active_session(text) from public, anon;
revoke execute on function public.is_active_session() from public, anon;
grant execute on function public.claim_active_session(text) to authenticated, service_role;
grant execute on function public.is_active_session() to authenticated, service_role;
