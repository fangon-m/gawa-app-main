alter table public.job_assignments
  add column if not exists check_in_latitude double precision,
  add column if not exists check_in_longitude double precision;

create or replace function public.check_in_to_job(
  p_assignment_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set check_in_at = now(),
      check_in_latitude = p_latitude,
      check_in_longitude = p_longitude
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and status = 'active'
    and check_in_at is null;
  if not found then
    raise exception 'This job cannot be checked in.';
  end if;
end;
$$;

revoke all on function public.check_in_to_job(uuid, double precision, double precision) from public;
grant execute on function public.check_in_to_job(uuid, double precision, double precision) to authenticated;
