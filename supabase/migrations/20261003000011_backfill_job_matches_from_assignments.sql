insert into public.job_matches (
  job_post_id,
  proposal_id,
  client_id,
  user_id,
  status,
  agreed_price,
  matched_at,
  created_at,
  updated_at
)
select
  assignments.job_post_id,
  assignments.proposal_id,
  assignments.client_id,
  assignments.worker_id,
  'pending',
  assignments.agreed_price,
  assignments.created_at,
  assignments.created_at,
  now()
from public.job_assignments assignments
where not exists (
  select 1
  from public.job_matches matches
  where matches.proposal_id = assignments.proposal_id
);
