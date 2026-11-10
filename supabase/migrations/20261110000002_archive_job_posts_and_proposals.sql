alter table public.job_posts
  add column if not exists client_archived_at timestamptz;

alter table public.job_proposals
  add column if not exists proposer_archived_at timestamptz;

create or replace function public.archive_job_post(p_job_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_row public.job_posts%rowtype;
begin
  select *
  into post_row
  from public.job_posts
  where job_post_id = p_job_post_id
  for update;

  if not found or post_row.client_id is distinct from auth.uid() then
    raise exception 'You are not allowed to archive this job post.';
  end if;

  if lower(coalesce(post_row.job_status, '')) not in ('declined', 'closed', 'completed')
    and not exists (
      select 1
      from public.job_assignments assignments
      where assignments.job_post_id = p_job_post_id
        and assignments.status = 'completed'
        and assignments.payment_confirmed_at is not null
    ) then
    raise exception 'Only declined, closed, or completed job posts can be archived.';
  end if;

  update public.job_posts
  set client_archived_at = coalesce(client_archived_at, now())
  where job_post_id = p_job_post_id;
end;
$$;

revoke all on function public.archive_job_post(uuid) from public, anon;
grant execute on function public.archive_job_post(uuid) to authenticated;

create or replace function public.archive_declined_job_proposal(p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  proposal_row public.job_proposals%rowtype;
begin
  select *
  into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id
  for update;

  if not found or proposal_row.proposer_id is distinct from auth.uid() then
    raise exception 'You are not allowed to archive this proposal.';
  end if;

  if proposal_row.status <> 'declined' or proposal_row.counter_offer_price is not null then
    raise exception 'Only declined proposals without a pending counter-offer can be archived.';
  end if;

  update public.job_proposals
  set proposer_archived_at = coalesce(proposer_archived_at, now())
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.archive_declined_job_proposal(uuid) from public, anon;
grant execute on function public.archive_declined_job_proposal(uuid) to authenticated;
