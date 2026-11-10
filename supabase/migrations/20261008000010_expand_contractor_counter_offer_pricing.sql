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
    or proposal_row.status <> 'pending' then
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
      price_type = p_counter_price_type,
      proposal_milestones = p_counter_milestones
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.counter_job_proposal(uuid, numeric, text, jsonb) from public, anon;
grant execute on function public.counter_job_proposal(uuid, numeric, text, jsonb) to authenticated;
