alter table public.job_posts
  add column if not exists job_latitude double precision,
  add column if not exists job_longitude double precision;

alter table public.job_assignments
  add column if not exists job_latitude double precision,
  add column if not exists job_longitude double precision;

alter table public.job_posts
  drop constraint if exists job_posts_location_coordinates_check,
  add constraint job_posts_location_coordinates_check
    check (
      (job_latitude is null and job_longitude is null)
      or (
        job_latitude is not null
        and job_longitude is not null
        and job_latitude between -90 and 90
        and job_longitude between -180 and 180
      )
    );

alter table public.job_assignments
  drop constraint if exists job_assignments_location_coordinates_check,
  add constraint job_assignments_location_coordinates_check
    check (
      (job_latitude is null and job_longitude is null)
      or (
        job_latitude is not null
        and job_longitude is not null
        and job_latitude between -90 and 90
        and job_longitude between -180 and 180
      )
    );

update public.job_assignments assignments
set
  job_latitude = posts.job_latitude,
  job_longitude = posts.job_longitude
from public.job_posts posts
where posts.job_post_id = assignments.job_post_id
  and assignments.job_latitude is null
  and posts.job_latitude is not null
  and posts.job_longitude is not null;

create or replace function public.copy_job_location_to_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select posts.job_latitude, posts.job_longitude
  into new.job_latitude, new.job_longitude
  from public.job_posts posts
  where posts.job_post_id = new.job_post_id;

  return new;
end;
$$;

drop trigger if exists copy_job_location_to_assignment on public.job_assignments;
create trigger copy_job_location_to_assignment
  before insert or update of job_post_id on public.job_assignments
  for each row
  execute function public.copy_job_location_to_assignment();

create or replace function public.sync_job_location_to_assignments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.job_assignments
  set
    job_latitude = new.job_latitude,
    job_longitude = new.job_longitude
  where job_post_id = new.job_post_id;

  return new;
end;
$$;

drop trigger if exists sync_job_location_to_assignments on public.job_posts;
create trigger sync_job_location_to_assignments
  after update of job_latitude, job_longitude on public.job_posts
  for each row
  when (
    old.job_latitude is distinct from new.job_latitude
    or old.job_longitude is distinct from new.job_longitude
  )
  execute function public.sync_job_location_to_assignments();
