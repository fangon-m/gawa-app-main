create table if not exists public.job_proposals (
  proposal_id uuid primary key default gen_random_uuid(),
  job_post_id uuid not null references public.job_posts(job_post_id) on delete cascade,
  proposer_id uuid not null references public.users_table(id) on delete cascade,
  proposal_title text not null,
  proposed_price numeric(12, 2) not null check (proposed_price > 0),
  price_type text not null check (price_type in ('per_day', 'per_task')),
  proposal_description text not null,
  supporting_images_url text[] null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists job_proposals_job_post_id_idx
  on public.job_proposals using btree (job_post_id);

create index if not exists job_proposals_proposer_id_idx
  on public.job_proposals using btree (proposer_id);

drop trigger if exists set_job_proposals_updated_at on public.job_proposals;
create trigger set_job_proposals_updated_at
  before update on public.job_proposals
  for each row execute function public.set_updated_at();

alter table public.job_proposals enable row level security;

drop policy if exists "Proposers and job owners can view proposals" on public.job_proposals;
create policy "Proposers and job owners can view proposals"
  on public.job_proposals
  for select
  to authenticated
  using (
    proposer_id = auth.uid()
    or exists (
      select 1
      from public.job_posts
      where job_posts.job_post_id = job_proposals.job_post_id
        and job_posts.client_id = auth.uid()
    )
  );

drop policy if exists "Users can submit proposals as themselves" on public.job_proposals;
create policy "Users can submit proposals as themselves"
  on public.job_proposals
  for insert
  to authenticated
  with check (proposer_id = auth.uid());