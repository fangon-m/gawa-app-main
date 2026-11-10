alter table public.job_proposals
  add column if not exists counter_offer_price_type text,
  add column if not exists counter_offer_milestones jsonb;

create or replace function public.counter_job_proposal(
  p_proposal_id uuid,
  p_counter_price numeric,
  p_counter_price_type text,
  p_counter_milestones jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  proposal_row public.job_proposals%rowtype;
  post_row public.job_posts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this proposal.';
  end if;

  if p_counter_price is null or p_counter_price <= 0 then
    raise exception 'Enter a counter-offer price greater than zero.';
  end if;

  select * into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
  for update;

  if proposal_row.proposal_id is null then
    raise exception 'This proposal cannot be countered.';
  end if;

  select * into post_row
  from public.job_posts
  where job_post_id = proposal_row.job_post_id
    and job_status = 'open'
  for update;

  if post_row.job_post_id is null
    or post_row.client_id <> auth.uid()
    or not (
      proposal_row.status = 'pending'
      or (proposal_row.status = 'declined' and proposal_row.counter_offer_price is not null)
    ) then
    raise exception 'This proposal cannot be countered.';
  end if;

  if post_row.hiring_option = 'contractor' then
    if p_counter_price_type not in ('per_day', 'per_week', 'per_month', 'per_milestone', 'per_project') then
      raise exception 'Choose a valid contractor counter-offer price type.';
    end if;
  elsif p_counter_price_type not in ('per_task', 'per_day') then
    raise exception 'Choose a valid price type.';
  end if;

  if p_counter_price_type = 'per_milestone' then
    if p_counter_milestones is null or jsonb_typeof(p_counter_milestones) <> 'array'
      or jsonb_array_length(p_counter_milestones) = 0 then
      raise exception 'Enter at least one milestone.';
    end if;
    if exists (
      select 1
      from jsonb_array_elements(p_counter_milestones) as milestone(value)
      where jsonb_typeof(milestone.value) <> 'string'
        or nullif(btrim(milestone.value #>> '{}'), '') is null
    ) then
      raise exception 'Enter a description for every milestone.';
    end if;
  elsif p_counter_milestones is not null then
    raise exception 'Milestones can only be included with per-milestone pricing.';
  end if;

  update public.job_proposals
  set status = 'countered',
      counter_offer_price = p_counter_price,
      counter_offer_price_type = p_counter_price_type,
      counter_offer_milestones = p_counter_milestones
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.counter_job_proposal(uuid, numeric, text, jsonb) from public, anon;
grant execute on function public.counter_job_proposal(uuid, numeric, text, jsonb) to authenticated;

create or replace function public.accept_worker_counter_offer(
  p_proposal_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  proposal_row public.job_proposals%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to accept this counter-offer.';
  end if;

  select *
  into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
    and proposer_id = auth.uid()
  for update;

  if not found or proposal_row.status <> 'countered' then
    raise exception 'This counter-offer cannot be accepted.';
  end if;

  if proposal_row.counter_offer_price is null or proposal_row.counter_offer_price <= 0 then
    raise exception 'The counter-offer price is unavailable.';
  end if;

  update public.job_proposals
  set proposed_price = counter_offer_price,
      price_type = coalesce(counter_offer_price_type, price_type),
      proposal_milestones = coalesce(counter_offer_milestones, proposal_milestones),
      counter_offer_price = null,
      counter_offer_price_type = null,
      counter_offer_milestones = null,
      status = 'pending',
      updated_at = now()
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.accept_worker_counter_offer(uuid) from public;
grant execute on function public.accept_worker_counter_offer(uuid) to authenticated;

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
  agreed_price_type text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this proposal.';
  end if;

  select *
  into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
  for update;
  if not found then
    raise exception 'Proposal not found.';
  end if;

  select *
  into post_row
  from public.job_posts
  where job_post_id = proposal_row.job_post_id
  for update;
  if not found or post_row.job_status <> 'open' then
    raise exception 'This job is no longer open.';
  end if;

  if p_action = 'counter' then
    if post_row.client_id <> auth.uid()
      or not (
        proposal_row.status = 'pending'
        or (proposal_row.status = 'declined' and proposal_row.counter_offer_price is not null)
      ) then
      raise exception 'This proposal cannot be countered.';
    end if;
    if p_counter_price is null or p_counter_price <= 0 then
      raise exception 'Enter a counter-offer price greater than zero.';
    end if;
    update public.job_proposals
    set status = 'countered',
        counter_offer_price = p_counter_price,
        counter_offer_price_type = proposal_row.price_type,
        counter_offer_milestones = proposal_row.proposal_milestones
    where proposal_id = p_proposal_id;
    return;
  end if;

  if p_action = 'decline_counter' then
    if proposal_row.proposer_id <> auth.uid() or proposal_row.status <> 'countered' then
      raise exception 'This counter-offer cannot be declined.';
    end if;
    update public.job_proposals
    set status = 'pending',
        counter_offer_price = null,
        counter_offer_price_type = null,
        counter_offer_milestones = null,
        updated_at = now()
    where proposal_id = p_proposal_id;
    return;
  end if;

  if p_action = 'accept' then
    if post_row.client_id <> auth.uid()
      or not (
        proposal_row.status = 'pending'
        or (proposal_row.status = 'declined' and proposal_row.counter_offer_price is not null)
      ) then
      raise exception 'This proposal cannot be accepted.';
    end if;
    agreed_price := proposal_row.proposed_price;
    agreed_price_type := proposal_row.price_type;
  elsif p_action = 'accept_counter' then
    if proposal_row.proposer_id <> auth.uid() or proposal_row.status <> 'countered' then
      raise exception 'This counter-offer cannot be accepted.';
    end if;
    agreed_price := proposal_row.counter_offer_price;
    agreed_price_type := coalesce(proposal_row.counter_offer_price_type, proposal_row.price_type);
  else
    raise exception 'Unsupported proposal action.';
  end if;

  if agreed_price is null or agreed_price <= 0 then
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
    agreed_price_type
  );

  insert into public.job_matches (
    job_post_id,
    proposal_id,
    client_id,
    user_id,
    status,
    agreed_price,
    matched_at
  ) values (
    post_row.job_post_id,
    proposal_row.proposal_id,
    post_row.client_id,
    proposal_row.proposer_id,
    'pending',
    agreed_price,
    now()
  );

  update public.job_proposals
  set status = case when proposal_id = p_proposal_id then 'accepted' else 'declined' end
  where job_post_id = post_row.job_post_id
    and (
      status in ('pending', 'countered')
      or (status = 'declined' and counter_offer_price is not null)
    );

  update public.job_posts
  set job_status = 'closed'
  where job_post_id = post_row.job_post_id;
end;
$$;

revoke all on function public.respond_to_job_proposal(uuid, text, numeric) from public;
grant execute on function public.respond_to_job_proposal(uuid, text, numeric) to authenticated;
