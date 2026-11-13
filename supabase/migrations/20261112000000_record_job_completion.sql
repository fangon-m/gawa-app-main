create unique index if not exists job_completion_job_match_id_unique
  on public.job_completion (job_match_id);

create or replace function public.record_job_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  match_row public.job_matches%rowtype;
  confirmed_at_value timestamptz;
begin
  if new.status <> 'completed' then
    return new;
  end if;

  select max(payment_request.payment_confirmed_at)
  into confirmed_at_value
  from public.job_payment_requests as payment_request
  where payment_request.assignment_id = new.assignment_id
    and payment_request.status = 'confirmed';

  if new.payment_confirmed_at is null and confirmed_at_value is null then
    return new;
  end if;

  select job_match.*
  into match_row
  from public.job_matches as job_match
  where job_match.proposal_id = new.proposal_id
  for update;

  if not found then
    raise exception 'Job match for completed assignment % was not found.', new.assignment_id;
  end if;

  insert into public.job_completion (
    job_match_id,
    client_id,
    user_id,
    message,
    supporting_images_url,
    requested_at,
    confirmed_at
  )
  values (
    match_row.job_match_id,
    new.client_id,
    new.worker_id,
    'Job completed after payment.',
    coalesce(new.payment_request_images_url, '{}'::text[]),
    coalesce(new.payment_requested_at, new.created_at),
    coalesce(new.payment_confirmed_at, confirmed_at_value, now())
  )
  on conflict (job_match_id) do nothing;

  update public.job_matches
  set status = 'completed',
      updated_at = now()
  where job_match_id = match_row.job_match_id
    and status is distinct from 'completed';

  update public.job_posts
  set job_status = 'completed',
      updated_at = now()
  where job_post_id = new.job_post_id
    and job_status is distinct from 'completed';

  return new;
end;
$$;

revoke all on function public.record_job_completion() from public, anon, authenticated;

drop trigger if exists record_job_completion on public.job_assignments;
create trigger record_job_completion
  after update of status, payment_confirmed_at on public.job_assignments
  for each row
  execute function public.record_job_completion();

insert into public.job_completion (
  job_match_id,
  client_id,
  user_id,
  message,
  supporting_images_url,
  requested_at,
  confirmed_at
)
select
  job_match.job_match_id,
  assignment.client_id,
  assignment.worker_id,
  'Job completed after payment.',
  coalesce(assignment.payment_request_images_url, '{}'::text[]),
  coalesce(assignment.payment_requested_at, assignment.created_at),
  coalesce(assignment.payment_confirmed_at, confirmed_payment.confirmed_at, now())
from public.job_assignments as assignment
join public.job_matches as job_match
  on job_match.proposal_id = assignment.proposal_id
left join lateral (
  select max(payment_request.payment_confirmed_at) as confirmed_at
  from public.job_payment_requests as payment_request
  where payment_request.assignment_id = assignment.assignment_id
    and payment_request.status = 'confirmed'
) as confirmed_payment on true
where assignment.status = 'completed'
  and (assignment.payment_confirmed_at is not null or confirmed_payment.confirmed_at is not null)
on conflict (job_match_id) do nothing;

update public.job_matches as job_match
set status = 'completed',
    updated_at = now()
from public.job_assignments as assignment
left join lateral (
  select max(payment_request.payment_confirmed_at) as confirmed_at
  from public.job_payment_requests as payment_request
  where payment_request.assignment_id = assignment.assignment_id
    and payment_request.status = 'confirmed'
) as confirmed_payment on true
where assignment.proposal_id = job_match.proposal_id
  and assignment.status = 'completed'
  and (assignment.payment_confirmed_at is not null or confirmed_payment.confirmed_at is not null)
  and job_match.status is distinct from 'completed';

update public.job_posts as job_post
set job_status = 'completed',
    updated_at = now()
from public.job_assignments as assignment
left join lateral (
  select max(payment_request.payment_confirmed_at) as confirmed_at
  from public.job_payment_requests as payment_request
  where payment_request.assignment_id = assignment.assignment_id
    and payment_request.status = 'confirmed'
) as confirmed_payment on true
where job_post.job_post_id = assignment.job_post_id
  and assignment.status = 'completed'
  and (assignment.payment_confirmed_at is not null or confirmed_payment.confirmed_at is not null)
  and job_post.job_status is distinct from 'completed';

notify pgrst, 'reload schema';
