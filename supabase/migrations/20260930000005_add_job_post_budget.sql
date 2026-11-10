alter table public.job_posts
  add column if not exists budget numeric(12, 2);