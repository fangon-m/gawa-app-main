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
