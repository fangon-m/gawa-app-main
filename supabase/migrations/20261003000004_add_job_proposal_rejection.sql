create or replace function public.reject_job_proposal(
  p_proposal_id uuid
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
  select * into proposal_row
  from public.job_proposals
  where proposal_id = p_proposal_id;

  if proposal_row.proposal_id is null then
    raise exception 'Proposal not found.';
  end if;

  select client_id into post_owner_id
  from public.job_posts
  where job_post_id = proposal_row.job_post_id;

  if post_owner_id <> auth.uid() or proposal_row.status <> 'pending' then
    raise exception 'This proposal cannot be rejected.';
  end if;

  update public.job_proposals
  set status = 'declined'
  where proposal_id = p_proposal_id;
end;
$$;

revoke all on function public.reject_job_proposal(uuid) from public;
grant execute on function public.reject_job_proposal(uuid) to authenticated;
