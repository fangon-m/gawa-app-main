alter table public.job_proposals
  add column if not exists proposal_milestones jsonb;

alter table public.job_proposals
  drop constraint if exists job_proposals_price_type_check,
  add constraint job_proposals_price_type_check
    check (price_type in ('per_day', 'per_week', 'per_month', 'per_milestone', 'per_project', 'per_task'));

alter table public.job_assignments
  drop constraint if exists job_assignments_price_type_check,
  add constraint job_assignments_price_type_check
    check (price_type in ('per_day', 'per_week', 'per_month', 'per_milestone', 'per_project', 'per_task'));

create or replace function public.create_job_proposal_with_points(
  p_job_post_id uuid,
  p_proposal_title text,
  p_proposed_price numeric,
  p_price_type text,
  p_proposal_description text,
  p_supporting_images_url text[] default null
)
returns table (
  proposal_id uuid,
  points_charged integer,
  points_balance integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  post_row public.job_posts%rowtype;
  current_balance integer;
  base_cost integer;
  job_type_modifier integer;
  received_count integer;
  competition_modifier integer;
  credibility_score integer;
  credibility_modifier integer;
  point_cost integer;
  new_proposal_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in to send a proposal.';
  end if;

  if nullif(btrim(p_proposal_title), '') is null
    or p_proposed_price is null
    or p_proposed_price <= 0
    or p_price_type not in ('per_day', 'per_week', 'per_month', 'per_milestone', 'per_project', 'per_task')
    or nullif(btrim(p_proposal_description), '') is null then
    raise exception 'Enter a title, valid price, price basis, and description.';
  end if;

  select * into post_row
  from public.job_posts
  where job_post_id = p_job_post_id
  for update;

  if not found or post_row.job_status <> 'open' then
    raise exception 'This job is no longer open.';
  end if;

  if post_row.client_id = current_user_id then
    raise exception 'You cannot propose on your own job post.';
  end if;

  if post_row.budget is null or post_row.budget <= 0 then
    raise exception 'This job does not have a valid budget for calculating GAWA Points.';
  end if;

  if exists (
    select 1
    from public.job_proposals
    where job_post_id = p_job_post_id
      and proposer_id = current_user_id
  ) then
    raise exception 'You have already sent a proposal for this job.';
  end if;

  base_cost := case
    when post_row.budget < 1000 then 1
    when post_row.budget <= 5000 then 2
    when post_row.budget <= 15000 then 3
    when post_row.budget <= 30000 then 4
    else 5
  end;
  job_type_modifier := case when post_row.hiring_option = 'contractor' then 2 else 0 end;

  select count(*)::integer into received_count
  from public.job_proposals
  where job_post_id = p_job_post_id;
  competition_modifier := case
    when received_count > 20 then 2
    when received_count > 10 then 1
    else 0
  end;

  select round(avg(rating)::numeric * 20)::integer into credibility_score
  from public.reviews
  where reviewee_id = current_user_id;
  credibility_score := coalesce(credibility_score, 75);
  credibility_modifier := case
    when credibility_score >= 90 then -1
    when credibility_score < 75 then 1
    else 0
  end;

  point_cost := greatest(
    0,
    base_cost + job_type_modifier + competition_modifier + credibility_modifier
  );

  insert into public.gawa_points_wallets (user_id, balance)
  values (current_user_id, 0)
  on conflict (user_id) do nothing;

  select balance into current_balance
  from public.gawa_points_wallets
  where user_id = current_user_id
  for update;

  if current_balance < point_cost then
    raise exception 'Not enough GAWA Points. This proposal costs % points; your balance is %.',
      point_cost, current_balance;
  end if;

  insert into public.job_proposals (
    job_post_id,
    proposer_id,
    job_title,
    proposal_title,
    proposed_price,
    price_type,
    proposal_description,
    supporting_images_url
  ) values (
    p_job_post_id,
    current_user_id,
    post_row.job_title,
    btrim(p_proposal_title),
    p_proposed_price,
    p_price_type,
    btrim(p_proposal_description),
    nullif(p_supporting_images_url, '{}'::text[])
  ) returning job_proposals.proposal_id into new_proposal_id;

  if point_cost > 0 then
    update public.gawa_points_wallets
    set balance = balance - point_cost,
        updated_at = now()
    where user_id = current_user_id;

    insert into public.gawa_points_transactions (
      user_id,
      proposal_id,
      transaction_type,
      amount,
      description
    ) values (
      current_user_id,
      new_proposal_id,
      'proposal_charge',
      -point_cost,
      format('Proposal submitted for job: %s', post_row.job_title)
    );
  end if;

  return query
  select new_proposal_id, point_cost, current_balance - point_cost;
end;
$$;

revoke all on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[])
  from public, anon, authenticated;
grant execute on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[])
  to service_role;

create or replace function public.create_job_proposal_with_points(
  p_job_post_id uuid,
  p_proposal_title text,
  p_proposed_price numeric,
  p_price_type text,
  p_proposal_description text,
  p_supporting_images_url text[],
  p_proposal_milestones jsonb
)
returns table (
  proposal_id uuid,
  points_charged integer,
  points_balance integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  receipt record;
begin
  if p_price_type = 'per_milestone' then
    if p_proposal_milestones is null or jsonb_typeof(p_proposal_milestones) <> 'array' then
      raise exception 'Enter at least one milestone.';
    end if;
    if jsonb_array_length(p_proposal_milestones) = 0 then
      raise exception 'Enter at least one milestone.';
    end if;
    if exists (
      select 1
      from jsonb_array_elements(p_proposal_milestones) as milestone(value)
      where jsonb_typeof(milestone.value) <> 'string'
        or nullif(btrim(milestone.value #>> '{}'), '') is null
    ) then
      raise exception 'Enter a description for every milestone.';
    end if;

  elsif p_proposal_milestones is not null then
    raise exception 'Milestones can only be included with per-milestone pricing.';
  end if;

  for receipt in
    select *
    from public.create_job_proposal_with_points(
      p_job_post_id,
      p_proposal_title,
      p_proposed_price,
      p_price_type,
      p_proposal_description,
      p_supporting_images_url
    )
  loop
    if p_price_type = 'per_milestone' then
      update public.job_proposals as proposal
      set proposal_milestones = p_proposal_milestones
      where proposal.proposal_id = receipt.proposal_id;
    end if;

    proposal_id := receipt.proposal_id;
    points_charged := receipt.points_charged;
    points_balance := receipt.points_balance;
    return next;
  end loop;
end;
$$;

revoke all on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[], jsonb)
  from public, anon;
grant execute on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[], jsonb)
  to authenticated;
