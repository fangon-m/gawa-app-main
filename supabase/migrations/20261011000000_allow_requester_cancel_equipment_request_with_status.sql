grant update (request_status) on public.equipment_requests to authenticated;

drop policy if exists "Requesters can cancel pending equipment requests" on public.equipment_requests;
create policy "Requesters can cancel pending equipment requests"
  on public.equipment_requests
  for update
  to authenticated
  using (
    requester_id = auth.uid()
    and request_status = 'pending'
  )
  with check (
    requester_id = auth.uid()
    and request_status = 'cancelled'
  );
