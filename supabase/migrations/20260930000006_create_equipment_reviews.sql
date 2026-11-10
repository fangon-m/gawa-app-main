create table if not exists public.equipment_reviews (
  review_id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.equipment_listings(listing_id) on delete cascade,
  reviewer_id uuid not null references public.users_table(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  review_text text not null check (length(btrim(review_text)) > 0),
  created_at timestamptz not null default now(),
  constraint equipment_reviews_listing_reviewer_key unique (listing_id, reviewer_id)
);

create index if not exists equipment_reviews_listing_id_idx
  on public.equipment_reviews using btree (listing_id, created_at desc);

create index if not exists equipment_reviews_reviewer_id_idx
  on public.equipment_reviews using btree (reviewer_id);

alter table public.equipment_reviews enable row level security;

drop policy if exists "Anyone can view equipment reviews" on public.equipment_reviews;
create policy "Anyone can view equipment reviews"
  on public.equipment_reviews
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can submit equipment reviews as themselves" on public.equipment_reviews;
create policy "Users can submit equipment reviews as themselves"
  on public.equipment_reviews
  for insert
  to authenticated
  with check (
    reviewer_id = auth.uid()
    and exists (
      select 1
      from public.equipment_listings
      where equipment_listings.listing_id = equipment_reviews.listing_id
        and equipment_listings.owner_id <> auth.uid()
    )
  );