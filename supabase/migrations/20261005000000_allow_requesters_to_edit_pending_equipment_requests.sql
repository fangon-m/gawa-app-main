drop policy if exists "Requesters can edit pending equipment requests" on public.equipment_requests;
create policy "Requesters can edit pending equipment requests"
  on public.equipment_requests
  for update
  to authenticated
  using (
    requester_id = auth.uid()
    and request_status = 'pending'
  )
  with check (
    requester_id = auth.uid()
    and request_status = 'pending'
  );

revoke update on public.equipment_requests from authenticated;
grant update (requested_start_date, requested_end_date, delivery_address)
  on public.equipment_requests to authenticated;
