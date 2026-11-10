alter table public.job_assignments
  add column if not exists client_archive_removed_at timestamptz,
  add column if not exists worker_archive_removed_at timestamptz;

alter table public.job_posts
  add column if not exists client_archive_removed_at timestamptz;

alter table public.job_proposals
  add column if not exists proposer_archive_removed_at timestamptz;

create or replace function public.hide_archived_job_assignment(
  p_assignment_id uuid,
  p_archived_from text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  assignment_row public.job_assignments%rowtype;
begin
  select *
  into assignment_row
  from public.job_assignments
  where assignment_id = p_assignment_id
  for update;

  if not found then
    raise exception 'Archived job was not found.';
  end if;

  if p_archived_from = 'client' then
    if assignment_row.client_id is distinct from auth.uid()
      or assignment_row.client_hidden_at is null then
      raise exception 'You are not allowed to hide this archived job.';
    end if;

    update public.job_assignments
    set client_archive_removed_at = coalesce(client_archive_removed_at, now())
    where assignment_id = p_assignment_id;
  elsif p_archived_from = 'worker' then
    if assignment_row.worker_id is distinct from auth.uid()
      or assignment_row.worker_hidden_at is null then
      raise exception 'You are not allowed to hide this archived job.';
    end if;

    update public.job_assignments
    set worker_archive_removed_at = coalesce(worker_archive_removed_at, now())
    where assignment_id = p_assignment_id;
  else
    raise exception 'Unsupported archived job owner.';
  end if;
end;
$$;

revoke all on function public.hide_archived_job_assignment(uuid, text) from public, anon;
grant execute on function public.hide_archived_job_assignment(uuid, text) to authenticated;

create or replace function public.hide_archived_job_post(p_job_post_id uuid)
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

  if not found
    or post_row.client_id is distinct from auth.uid()
    or post_row.client_archived_at is null then
    raise exception 'You are not allowed to hide this archived job post.';
  end if;

  update public.job_posts
  set client_archive_removed_at = coalesce(client_archive_removed_at, now())
  where job_post_id = p_job_post_id;
end;
$$;

revoke all on function public.hide_archived_job_post(uuid) from public, anon;
grant execute on function public.hide_archived_job_post(uuid) to authenticated;

create or replace function public.hide_archived_job_proposal(p_proposal_id uuid)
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

  if not found
    or proposal_row.proposer_id is distinct from auth.uid()
    or proposal_row.proposer_archived_at is null then
    raise exception 'You are not allowed to hide this archived proposal.';
  end if;

  update public.job_proposals
  set proposer_archive_removed_at = coalesce(proposer_archive_removed_at, now())
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.hide_archived_job_proposal(uuid) from public, anon;
grant execute on function public.hide_archived_job_proposal(uuid) to authenticated;
