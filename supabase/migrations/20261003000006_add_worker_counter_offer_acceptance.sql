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
  set
    proposed_price = counter_offer_price,
    counter_offer_price = null,
    status = 'pending',
    updated_at = now()
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.accept_worker_counter_offer(uuid) from public;
grant execute on function public.accept_worker_counter_offer(uuid) to authenticated;
