do $$
declare
  status_check text;
begin
  select pg_get_expr(conbin, conrelid)
    into status_check
  from pg_constraint
  where conrelid = 'public.equipment_requests'::regclass
    and conname = 'equipment_requests_request_status_check';

  if status_check is not null and status_check not like '%cancelled%' then
    execute 'alter table public.equipment_requests drop constraint equipment_requests_request_status_check';
    execute format(
      'alter table public.equipment_requests add constraint equipment_requests_request_status_check check ((%s) or request_status = %L)',
      status_check,
      'cancelled'
    );
  end if;
end
$$;

drop policy if exists "Equipment owners can cancel accepted requests" on public.equipment_requests;
create policy "Equipment owners can cancel accepted requests"
  on public.equipment_requests
  for update
  to authenticated
  using (
    owner_id = auth.uid()
    and request_status = 'approved'
  )
  with check (
    owner_id = auth.uid()
    and request_status = 'cancelled'
  );
