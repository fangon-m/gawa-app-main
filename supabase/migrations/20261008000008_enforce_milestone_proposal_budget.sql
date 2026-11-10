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
  job_budget numeric;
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

    select budget
    into job_budget
    from public.job_posts
    where job_post_id = p_job_post_id;

    if job_budget is null or job_budget <= 0 then
      raise exception 'This job does not have a valid budget.';
    end if;

    if p_proposed_price * jsonb_array_length(p_proposal_milestones) > job_budget then
      raise exception 'Total milestone payment exceeds the job budget of %.', job_budget;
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
