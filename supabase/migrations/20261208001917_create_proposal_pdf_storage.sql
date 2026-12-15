-- Private PDF bucket for proposal composition. Files are isolated by organization and proposal.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('proposal-pdfs','proposal-pdfs',false,10485760,array['application/pdf']::text[])
on conflict (id) do nothing;

create policy "proposal pdf member read"
on storage.objects for select to authenticated
using (
  bucket_id='proposal-pdfs'
  and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and private.is_member(((storage.foldername(name))[1])::uuid)
  and exists (
    select 1 from public.proposals p
    where p.id=((storage.foldername(name))[2])::uuid
      and p.org_id=((storage.foldername(name))[1])::uuid
  )
);

create policy "proposal pdf editor upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='proposal-pdfs'
  and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and private.can_write(((storage.foldername(name))[1])::uuid)
  and exists (
    select 1 from public.proposals p
    where p.id=((storage.foldername(name))[2])::uuid
      and p.org_id=((storage.foldername(name))[1])::uuid
      and p.status in ('draft','review')
  )
);

create policy "proposal pdf editor delete draft"
on storage.objects for delete to authenticated
using (
  bucket_id='proposal-pdfs'
  and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and private.can_write(((storage.foldername(name))[1])::uuid)
  and exists (
    select 1 from public.proposals p
    where p.id=((storage.foldername(name))[2])::uuid
      and p.org_id=((storage.foldername(name))[1])::uuid
      and p.status in ('draft','review')
  )
);
