alter table public.equipment_requests
  add column if not exists requester_archived_at timestamptz;

create or replace function public.archive_equipment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.equipment_requests%rowtype;
begin
  select *
  into request_row
  from public.equipment_requests
  where request_id = p_request_id
  for update;

  if not found
    or request_row.requester_id is distinct from auth.uid() then
    raise exception 'You are not allowed to archive this equipment request.';
  end if;

  if request_row.request_status in ('pending', 'approved')
    and request_row.returned_at is null then
    raise exception 'Only closed equipment requests and rentals can be archived.';
  end if;

  update public.equipment_requests
  set requester_archived_at = coalesce(requester_archived_at, now())
  where request_id = p_request_id;
end;
$$;

revoke all on function public.archive_equipment_request(uuid) from public, anon;
grant execute on function public.archive_equipment_request(uuid) to authenticated;
