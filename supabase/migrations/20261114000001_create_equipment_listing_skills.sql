create table if not exists public.equipment_listing_skills (
  listing_id uuid not null,
  skill_id uuid not null,
  created_at timestamptz not null default now(),
  constraint equipment_listing_skills_pkey primary key (listing_id, skill_id),
  constraint equipment_listing_skills_listing_id_fkey
    foreign key (listing_id) references public.equipment_listings(listing_id) on delete cascade,
  constraint equipment_listing_skills_skill_id_fkey
    foreign key (skill_id) references public.skills(skill_id) on delete cascade
);

create index if not exists idx_equipment_listing_skills_listing_id
  on public.equipment_listing_skills using btree (listing_id);

create index if not exists idx_equipment_listing_skills_skill_id
  on public.equipment_listing_skills using btree (skill_id);

alter table public.equipment_listing_skills enable row level security;

drop policy if exists "Anyone can view equipment listing skills"
  on public.equipment_listing_skills;
create policy "Anyone can view equipment listing skills"
  on public.equipment_listing_skills
  for select
  to authenticated
  using (true);

drop policy if exists "Equipment owners can manage listing skills"
  on public.equipment_listing_skills;
create policy "Equipment owners can manage listing skills"
  on public.equipment_listing_skills
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.equipment_listings
      where equipment_listings.listing_id = equipment_listing_skills.listing_id
        and equipment_listings.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.equipment_listings
      where equipment_listings.listing_id = equipment_listing_skills.listing_id
        and equipment_listings.owner_id = auth.uid()
    )
  );
