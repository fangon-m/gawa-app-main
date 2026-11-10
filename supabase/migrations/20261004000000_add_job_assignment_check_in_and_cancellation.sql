alter table public.job_assignments
  add column if not exists preferred_start_time text,
  add column if not exists check_in_at timestamptz,
  add column if not exists check_in_latitude double precision,
  add column if not exists check_in_longitude double precision;

update public.job_assignments assignments
set preferred_start_time = posts.preferred_start_time
from public.job_posts posts
where posts.job_post_id = assignments.job_post_id
  and assignments.preferred_start_time is null;

create or replace function public.copy_job_assignment_start_time()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.preferred_start_time is null then
    select preferred_start_time into new.preferred_start_time
    from public.job_posts
    where job_post_id = new.job_post_id;
  end if;
  return new;
end;
$$;

drop trigger if exists copy_job_assignment_start_time on public.job_assignments;
create trigger copy_job_assignment_start_time
  before insert on public.job_assignments
  for each row execute function public.copy_job_assignment_start_time();

alter table public.job_assignments
  drop constraint if exists job_assignments_status_check,
  add constraint job_assignments_status_check
    check (status in ('active', 'completed', 'cancelled'));

drop policy if exists "Workers can update their job assignments" on public.job_assignments;
create policy "Workers can update their job assignments"
  on public.job_assignments
  for update
  to authenticated
  using (worker_id = auth.uid())
  with check (worker_id = auth.uid());

create or replace function public.check_in_to_job(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set check_in_at = now()
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and status = 'active'
    and check_in_at is null;
  if not found then
    raise exception 'This job cannot be checked in.';
  end if;
end;
$$;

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

create or replace function public.cancel_job_assignment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set status = 'cancelled'
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and status = 'active';
  if not found then
    raise exception 'This job cannot be cancelled.';
  end if;
end;
$$;

revoke all on function public.check_in_to_job(uuid) from public;
grant execute on function public.check_in_to_job(uuid) to authenticated;
grant execute on function public.check_in_to_job(uuid, double precision, double precision) to authenticated;
revoke all on function public.cancel_job_assignment(uuid) from public;
grant execute on function public.cancel_job_assignment(uuid) to authenticated;
