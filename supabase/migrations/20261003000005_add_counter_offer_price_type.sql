create or replace function public.counter_job_proposal(
  p_proposal_id uuid,
  p_counter_price numeric,
  p_counter_price_type text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  proposal_row public.job_proposals%rowtype;
  post_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this proposal.';
  end if;

  if p_counter_price is null or p_counter_price <= 0 then
    raise exception 'Enter a counter-offer price greater than zero.';
  end if;

  if p_counter_price_type not in ('per_task', 'per_day') then
    raise exception 'Choose a valid price type.';
  end if;

  select * into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
  for update;

  select client_id into post_owner_id
  from public.job_posts
  where job_post_id = proposal_row.job_post_id
    and job_status = 'open';

  if proposal_row.proposal_id is null or post_owner_id <> auth.uid() or proposal_row.status <> 'pending' then
    raise exception 'This proposal cannot be countered.';
  end if;

  update public.job_proposals
  set status = 'countered',
      counter_offer_price = p_counter_price,
      price_type = p_counter_price_type
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.counter_job_proposal(uuid, numeric, text) from public;
grant execute on function public.counter_job_proposal(uuid, numeric, text) to authenticated;
