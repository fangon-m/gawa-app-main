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
    proposal_row.price_type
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
    and status in ('pending', 'countered');

  update public.job_posts
  set job_status = 'closed'
  where job_post_id = post_row.job_post_id;
end;
$$;

revoke all on function public.respond_to_job_proposal(uuid, text, numeric) from public;
grant execute on function public.respond_to_job_proposal(uuid, text, numeric) to authenticated;
