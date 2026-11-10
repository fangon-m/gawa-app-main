create or replace function public.finish_per_day_job_assignment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  assignment_row public.job_assignments%rowtype;
begin
  select *
  into assignment_row
  from public.job_assignments
  where assignment_id = p_assignment_id
  for update;

  if not found or assignment_row.worker_id <> auth.uid() then
    raise exception 'You are not allowed to finish this job.';
  end if;

  if assignment_row.status <> 'active' or assignment_row.price_type <> 'per_day' then
    raise exception 'This per-day job cannot be marked as finished.';
  end if;

  if not exists (
    select 1
    from public.job_payment_requests
    where assignment_id = p_assignment_id
      and status = 'confirmed'
  ) then
    raise exception 'At least one payment must be confirmed before finishing this job.';
  end if;

  if exists (
    select 1
    from public.job_payment_requests
    where assignment_id = p_assignment_id
      and status in ('requested', 'sent')
  ) then
    raise exception 'Process all outstanding payments before finishing this job.';
  end if;

  update public.job_assignments
  set status = 'completed'
  where assignment_id = p_assignment_id
    and status = 'active';
end;
$$;

revoke all on function public.finish_per_day_job_assignment(uuid) from public;
grant execute on function public.finish_per_day_job_assignment(uuid) to authenticated;
