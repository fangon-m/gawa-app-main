alter table public.equipment_requests enable row level security;

drop policy if exists "Equipment request participants can view requests" on public.equipment_requests;
create policy "Equipment request participants can view requests"
  on public.equipment_requests
  for select
  to authenticated
  using (
    requester_id = auth.uid()
    or owner_id = auth.uid()
  );

drop policy if exists "Requesters can create equipment requests" on public.equipment_requests;
create policy "Requesters can create equipment requests"
  on public.equipment_requests
  for insert
  to authenticated
  with check (
    requester_id = auth.uid()
    and owner_id <> auth.uid()
    and request_status = 'pending'
    and exists (
      select 1
      from public.equipment_listings as listing
      where listing.listing_id = equipment_requests.listing_id
        and listing.owner_id = equipment_requests.owner_id
        and listing.status = 'available'
        and listing.stock > 0
    )
  );