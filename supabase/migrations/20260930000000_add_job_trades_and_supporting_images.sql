alter table public.job_posts
  add column if not exists job_trades text[] not null default '{}'::text[];

update public.job_posts
set job_trades = array(
  select btrim(trade)
  from unnest(string_to_array(service_type, ',')) as trades(trade)
  where btrim(trade) <> ''
)
where cardinality(job_trades) = 0
  and service_type is not null
  and btrim(service_type) <> '';

insert into storage.buckets (id, name, public)
values ('job-supporting-images', 'job-supporting-images', true)
on conflict (id) do nothing;

drop policy if exists "Clients can upload their own job supporting images" on storage.objects;
create policy "Clients can upload their own job supporting images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'job-supporting-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Clients can delete their own job supporting images" on storage.objects;
create policy "Clients can delete their own job supporting images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'job-supporting-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );