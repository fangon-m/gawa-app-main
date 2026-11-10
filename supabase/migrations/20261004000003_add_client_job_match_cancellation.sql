create or replace function public.cancel_job_match(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set status = 'cancelled'
  where assignment_id = p_assignment_id
    and client_id = auth.uid()
    and status = 'active'
    and client_check_in_confirmed_at is null;

  if not found then
    raise exception 'This job match cannot be cancelled.';
  end if;
end;
$$;

revoke all on function public.cancel_job_match(uuid) from public;
grant execute on function public.cancel_job_match(uuid) to authenticated;
