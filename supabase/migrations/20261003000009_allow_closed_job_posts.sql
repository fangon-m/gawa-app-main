alter table public.job_posts
  drop constraint if exists job_posts_job_status_check;

alter table public.job_posts
  add constraint job_posts_job_status_check
  check (job_status in ('open', 'closed', 'in_progress', 'completed'));
