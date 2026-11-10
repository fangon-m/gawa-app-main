alter table public.job_proposals
  add column if not exists status text not null default 'pending',
  add column if not exists counter_offer_price numeric(12, 2),
  add column if not exists job_title text;

update public.job_proposals proposals
set job_title = posts.job_title
from public.job_posts posts
where posts.job_post_id = proposals.job_post_id
  and proposals.job_title is null;

alter table public.job_proposals
  drop constraint if exists job_proposals_status_check,
  add constraint job_proposals_status_check
    check (status in ('pending', 'countered', 'accepted', 'declined')),
  drop constraint if exists job_proposals_counter_offer_price_check,
  add constraint job_proposals_counter_offer_price_check
    check (counter_offer_price is null or counter_offer_price > 0);

create table if not exists public.job_assignments (
  assignment_id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null unique references public.job_proposals(proposal_id) on delete cascade,
  job_post_id uuid not null unique references public.job_posts(job_post_id) on delete cascade,
  client_id uuid not null references public.users_table(id) on delete cascade,
  worker_id uuid not null references public.users_table(id) on delete cascade,
  job_title text not null,
  job_trades text[] null,
  service_type text not null,
  job_address text null,
  agreed_price numeric(12, 2) not null check (agreed_price > 0),
  price_type text not null check (price_type in ('per_day', 'per_task')),
  status text not null default 'active' check (status in ('active', 'completed')),
  created_at timestamptz not null default now()
);

alter table public.job_assignments enable row level security;

drop policy if exists "Clients and workers can view their job assignments" on public.job_assignments;
create policy "Clients and workers can view their job assignments"
  on public.job_assignments
  for select
  to authenticated
  using (client_id = auth.uid() or worker_id = auth.uid());

create or replace function public.respond_to_job_proposal(
  p_proposal_id uuid,
  p_action text,
  p_counter_price numeric default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  proposal_row public.job_proposals%rowtype;
  post_row public.job_posts%rowtype;
  agreed_price numeric(12, 2);
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this proposal.';
  end if;

  select * into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id;
  if not found then
    raise exception 'Proposal not found.';
  end if;

  select * into post_row
  from public.job_posts
  where job_post_id = proposal_row.job_post_id
  for update;
  if not found or post_row.job_status <> 'open' then
    raise exception 'This job is no longer open.';
  end if;

  select * into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
  for update;

  if exists (
    select 1 from public.job_assignments
    where job_post_id = proposal_row.job_post_id
  ) then
    raise exception 'This job has already been assigned.';
  end if;

  if p_action = 'counter' then
    if post_row.client_id <> auth.uid() or proposal_row.status <> 'pending' then
      raise exception 'This proposal cannot be countered.';
    end if;
    if p_counter_price is null or p_counter_price <= 0 then
      raise exception 'Enter a counter-offer price greater than zero.';
    end if;

    update public.job_proposals
    set status = 'countered', counter_offer_price = p_counter_price
    where proposal_id = p_proposal_id;
    return;
  end if;

  if p_action = 'decline_counter' then
    if proposal_row.proposer_id <> auth.uid() or proposal_row.status <> 'countered' then
      raise exception 'This counter-offer cannot be declined.';
    end if;
    update public.job_proposals
    set status = 'declined'
    where proposal_id = p_proposal_id;
    return;
  end if;

  if p_action = 'accept' then
    if post_row.client_id <> auth.uid() or proposal_row.status <> 'pending' then
      raise exception 'This proposal cannot be accepted.';
    end if;
    agreed_price := proposal_row.proposed_price;
  elsif p_action = 'accept_counter' then
    if proposal_row.proposer_id <> auth.uid() or proposal_row.status <> 'countered' then
      raise exception 'This counter-offer cannot be accepted.';
    end if;
    agreed_price := proposal_row.counter_offer_price;
  else
    raise exception 'Unsupported proposal action.';
  end if;

  if agreed_price is null then
    raise exception 'The agreed price is unavailable.';
  end if;

  insert into public.job_assignments (
    proposal_id,
    job_post_id,
    client_id,
    worker_id,
    job_title,
    job_trades,
    service_type,
    job_address,
    agreed_price,
    price_type
  ) values (
    proposal_row.proposal_id,
    post_row.job_post_id,
    post_row.client_id,
    proposal_row.proposer_id,
    coalesce(proposal_row.job_title, post_row.job_title),
    post_row.job_trades,
    post_row.service_type,
    post_row.job_address,
    agreed_price,
    proposal_row.price_type
  );

  update public.job_proposals
  set status = case when proposal_id = p_proposal_id then 'accepted' else 'declined' end
  where job_post_id = post_row.job_post_id
    and status in ('pending', 'countered');

  update public.job_posts
  set job_status = 'closed'
  where job_post_id = post_row.job_post_id;
end;
$$;

revoke all on function public.respond_to_job_proposal(uuid, text, numeric) from public;
grant execute on function public.respond_to_job_proposal(uuid, text, numeric) to authenticated;