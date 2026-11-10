insert into storage.buckets (id, name, public)
values ('equipment-listing-images', 'equipment-listing-images', true)
on conflict (id) do nothing;

drop policy if exists "Equipment owners can upload their listing images" on storage.objects;
create policy "Equipment owners can upload their listing images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'equipment-listing-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Equipment owners can delete their listing images" on storage.objects;
create policy "Equipment owners can delete their listing images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'equipment-listing-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
