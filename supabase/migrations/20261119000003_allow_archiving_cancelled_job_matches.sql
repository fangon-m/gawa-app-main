create or replace function public.hide_completed_job_match(p_assignment_id uuid)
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

  if not found or assignment_row.client_id is distinct from auth.uid() then
    raise exception 'You are not allowed to remove this job match.';
  end if;

  if assignment_row.status not in ('completed', 'cancelled') then
    raise exception 'Only finished or cancelled jobs can be removed from the list.';
  end if;

  update public.job_assignments
  set client_hidden_at = coalesce(client_hidden_at, now())
  where assignment_id = p_assignment_id;
end;
$$;

revoke all on function public.hide_completed_job_match(uuid) from public;
grant execute on function public.hide_completed_job_match(uuid) to authenticated;

create or replace function public.hide_completed_worker_job(p_assignment_id uuid)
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

  if not found or assignment_row.worker_id is distinct from auth.uid() then
    raise exception 'You are not allowed to remove this job.';
  end if;

  if assignment_row.status not in ('completed', 'cancelled') then
    raise exception 'Only finished or cancelled jobs can be removed from the list.';
  end if;

  update public.job_assignments
  set worker_hidden_at = coalesce(worker_hidden_at, now())
  where assignment_id = p_assignment_id;
end;
$$;

revoke all on function public.hide_completed_worker_job(uuid) from public;
grant execute on function public.hide_completed_worker_job(uuid) to authenticated;
