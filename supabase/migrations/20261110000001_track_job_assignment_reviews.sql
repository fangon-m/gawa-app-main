alter table public.reviews
  add column if not exists assignment_id uuid
    references public.job_assignments(assignment_id) on delete set null,
  add column if not exists supporting_images_url text[] not null default '{}'::text[];

alter table public.reviews
  alter column job_completion_id drop not null;

alter table public.reviews enable row level security;

drop policy if exists "Anyone can view user reviews" on public.reviews;
create policy "Anyone can view user reviews"
  on public.reviews
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can submit reviews as themselves" on public.reviews;
create policy "Users can submit reviews as themselves"
  on public.reviews
  for insert
  to authenticated
  with check (
    reviewer_id = auth.uid()
    and reviewee_id <> auth.uid()
  );

create index if not exists reviews_assignment_id_idx
  on public.reviews (assignment_id)
  where assignment_id is not null;

notify pgrst, 'reload schema';
