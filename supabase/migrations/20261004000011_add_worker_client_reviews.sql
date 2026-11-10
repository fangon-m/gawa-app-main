alter table public.reviews
  add column if not exists assignment_id uuid references public.job_assignments(assignment_id) on delete set null,
  add column if not exists supporting_images_url text[] not null default '{}'::text[];
