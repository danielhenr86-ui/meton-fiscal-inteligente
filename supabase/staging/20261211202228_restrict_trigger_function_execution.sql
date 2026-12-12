-- Trigger entry points are not RPC APIs; keep execution to the owner.
revoke execute on function public.touch_updated() from public, anon, authenticated, service_role;
revoke execute on function private.cap_proposal_document_expiry() from public, anon, authenticated, service_role;
revoke execute on function private.guard_proposal_lock() from public, anon, authenticated, service_role;
