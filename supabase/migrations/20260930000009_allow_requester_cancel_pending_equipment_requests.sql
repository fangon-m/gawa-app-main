drop policy if exists "Requesters can cancel pending equipment requests" on public.equipment_requests;
create policy "Requesters can cancel pending equipment requests"
  on public.equipment_requests
  for delete
  to authenticated
  using (
    requester_id = auth.uid()
    and request_status = 'pending'
  );