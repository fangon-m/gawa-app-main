alter table public.activity_log
  drop constraint if exists activity_log_activity_type_check,
  drop constraint if exists activity_log_category_check;

alter table public.activity_log
  add constraint activity_log_activity_type_check check (
    activity_type = any (array[
      'deposit_refunded'::text,
      'equipment_returned'::text,
      'equipment_paid'::text,
      'deposit_paid'::text,
      'job_posted'::text,
      'talent_hired'::text,
      'job_payment_paid'::text,
      'points_topped_up'::text,
      'proposal_sent'::text,
      'proposal_received'::text,
      'job_cancelled'::text,
      'equipment_listed'::text,
      'rental_requested'::text,
      'rental_request_received'::text,
      'rental_request_approved'::text,
      'rental_request_rejected'::text,
      'rental_request_cancelled'::text
    ])
  ),
  add constraint activity_log_category_check check (
    category = any (array['equipment'::text, 'job'::text, 'wallet'::text])
  );

create or replace function public.record_job_proposal_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  job_owner_id uuid;
  job_title text;
begin
  select client_id, job_posts.job_title
    into job_owner_id, job_title
  from public.job_posts
  where job_post_id = new.job_post_id;

  if job_owner_id is null then
    raise exception 'The job post for this proposal could not be found.';
  end if;

  insert into public.activity_log (
    user_id,
    activity_type,
    category,
    description,
    related_job_post_id,
    related_user_id,
    created_at
  ) values
    (
      new.proposer_id,
      'proposal_sent',
      'job',
      format('You sent a proposal for %s.', coalesce(job_title, 'this job')),
      new.job_post_id,
      job_owner_id,
      coalesce(new.created_at, now())
    ),
    (
      job_owner_id,
      'proposal_received',
      'job',
      format('You received a proposal for %s.', coalesce(job_title, 'your job')),
      new.job_post_id,
      new.proposer_id,
      coalesce(new.created_at, now())
    );

  return new;
end
$$;

revoke all on function public.record_job_proposal_activity() from public, anon, authenticated;

drop trigger if exists record_job_proposal_activity on public.job_proposals;
create trigger record_job_proposal_activity
  after insert on public.job_proposals
  for each row
  execute function public.record_job_proposal_activity();

insert into public.activity_log (
  user_id, activity_type, category, description,
  related_job_post_id, related_user_id, created_at
)
select
  proposal.proposer_id,
  'proposal_sent',
  'job',
  format('You sent a proposal for %s.', coalesce(post.job_title, 'this job')),
  proposal.job_post_id,
  post.client_id,
  proposal.created_at
from public.job_proposals as proposal
join public.job_posts as post on post.job_post_id = proposal.job_post_id
where not exists (
  select 1
  from public.activity_log as activity
  where activity.user_id = proposal.proposer_id
    and activity.activity_type = 'proposal_sent'
    and activity.related_job_post_id = proposal.job_post_id
    and activity.related_user_id = post.client_id
);

insert into public.activity_log (
  user_id, activity_type, category, description,
  related_job_post_id, related_user_id, created_at
)
select
  post.client_id,
  'proposal_received',
  'job',
  format('You received a proposal for %s.', coalesce(post.job_title, 'your job')),
  proposal.job_post_id,
  proposal.proposer_id,
  proposal.created_at
from public.job_proposals as proposal
join public.job_posts as post on post.job_post_id = proposal.job_post_id
where not exists (
  select 1
  from public.activity_log as activity
  where activity.user_id = post.client_id
    and activity.activity_type = 'proposal_received'
    and activity.related_job_post_id = proposal.job_post_id
    and activity.related_user_id = proposal.proposer_id
);

create or replace function public.record_job_assignment_cancellation_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cancelled_by text;
begin
  if old.status = 'cancelled' or new.status <> 'cancelled' then
    return new;
  end if;

  cancelled_by := case
    when auth.uid() = new.worker_id then 'the worker'
    when auth.uid() = new.client_id then 'the client'
    else 'a participant'
  end;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_job_post_id, related_user_id
  ) values
    (
      new.client_id,
      'job_cancelled',
      'job',
      case
        when auth.uid() = new.client_id then format('You cancelled %s.', new.job_title)
        else format('%s was cancelled by %s.', new.job_title, cancelled_by)
      end,
      new.job_post_id,
      new.worker_id
    ),
    (
      new.worker_id,
      'job_cancelled',
      'job',
      case
        when auth.uid() = new.worker_id then format('You cancelled %s.', new.job_title)
        else format('%s was cancelled by %s.', new.job_title, cancelled_by)
      end,
      new.job_post_id,
      new.client_id
    );

  return new;
end
$$;

revoke all on function public.record_job_assignment_cancellation_activity() from public, anon, authenticated;

drop trigger if exists record_job_assignment_cancellation_activity on public.job_assignments;
create trigger record_job_assignment_cancellation_activity
  after update of status on public.job_assignments
  for each row
  when (old.status is distinct from new.status and new.status = 'cancelled')
  execute function public.record_job_assignment_cancellation_activity();

create or replace function public.record_deleted_job_post_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_log (
    user_id, activity_type, category, description
  ) values (
    old.client_id,
    'job_cancelled',
    'job',
    format('You cancelled the job post: %s.', old.job_title)
  );

  return old;
end
$$;

revoke all on function public.record_deleted_job_post_activity() from public, anon, authenticated;

drop trigger if exists record_deleted_job_post_activity on public.job_posts;
create trigger record_deleted_job_post_activity
  after delete on public.job_posts
  for each row
  execute function public.record_deleted_job_post_activity();

create or replace function public.record_equipment_listing_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_log (
    user_id, activity_type, category, description, related_listing_id
  ) values (
    new.owner_id,
    'equipment_listed',
    'equipment',
    format('You listed %s for rent.', new.equipment_name),
    new.listing_id
  );

  return new;
end
$$;

revoke all on function public.record_equipment_listing_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_listing_activity on public.equipment_listings;
create trigger record_equipment_listing_activity
  after insert on public.equipment_listings
  for each row
  execute function public.record_equipment_listing_activity();

insert into public.activity_log (
  user_id, activity_type, category, description, related_listing_id, created_at
)
select
  listing.owner_id,
  'equipment_listed',
  'equipment',
  format('You listed %s for rent.', listing.equipment_name),
  listing.listing_id,
  listing.created_at
from public.equipment_listings as listing
where not exists (
  select 1
  from public.activity_log as activity
  where activity.user_id = listing.owner_id
    and activity.activity_type = 'equipment_listed'
    and activity.related_listing_id = listing.listing_id
);

create or replace function public.record_equipment_rental_request_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  equipment_name text;
begin
  select listings.equipment_name
    into equipment_name
  from public.equipment_listings as listings
  where listings.listing_id = new.listing_id;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_listing_id, related_user_id, created_at
  ) values
    (
      new.requester_id,
      'rental_requested',
      'equipment',
      format('You requested to rent %s.', coalesce(equipment_name, 'this equipment')),
      new.listing_id,
      new.owner_id,
      coalesce(new.created_at, now())
    ),
    (
      new.owner_id,
      'rental_request_received',
      'equipment',
      format('You received a rental request for %s.', coalesce(equipment_name, 'your equipment')),
      new.listing_id,
      new.requester_id,
      coalesce(new.created_at, now())
    );

  return new;
end
$$;

revoke all on function public.record_equipment_rental_request_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_rental_request_activity on public.equipment_requests;
create trigger record_equipment_rental_request_activity
  after insert on public.equipment_requests
  for each row
  execute function public.record_equipment_rental_request_activity();

create or replace function public.record_equipment_rental_request_status_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  equipment_name text;
  new_activity_type text;
  renter_description text;
  owner_description text;
begin
  if old.request_status is not distinct from new.request_status then
    return new;
  end if;

  case new.request_status
    when 'approved' then
      new_activity_type := 'rental_request_approved';
    when 'rejected' then
      new_activity_type := 'rental_request_rejected';
    when 'cancelled' then
      new_activity_type := 'rental_request_cancelled';
    else
      return new;
  end case;

  select listings.equipment_name
    into equipment_name
  from public.equipment_listings as listings
  where listings.listing_id = new.listing_id;

  renter_description := case new.request_status
    when 'approved' then format('Your rental request for %s was approved.', coalesce(equipment_name, 'this equipment'))
    when 'rejected' then format('Your rental request for %s was declined.', coalesce(equipment_name, 'this equipment'))
    else format('You cancelled the rental request for %s.', coalesce(equipment_name, 'this equipment'))
  end;
  owner_description := case new.request_status
    when 'approved' then format('You approved the rental request for %s.', coalesce(equipment_name, 'your equipment'))
    when 'rejected' then format('You declined the rental request for %s.', coalesce(equipment_name, 'your equipment'))
    else format('The rental request for %s was cancelled.', coalesce(equipment_name, 'your equipment'))
  end;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_listing_id, related_user_id
  ) values
    (
      new.requester_id,
      new_activity_type,
      'equipment',
      renter_description,
      new.listing_id,
      new.owner_id
    ),
    (
      new.owner_id,
      new_activity_type,
      'equipment',
      owner_description,
      new.listing_id,
      new.requester_id
    );

  return new;
end
$$;

revoke all on function public.record_equipment_rental_request_status_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_rental_request_status_activity on public.equipment_requests;
create trigger record_equipment_rental_request_status_activity
  after update of request_status on public.equipment_requests
  for each row
  when (old.request_status is distinct from new.request_status)
  execute function public.record_equipment_rental_request_status_activity();
