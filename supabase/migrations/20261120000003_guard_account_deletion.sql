create or replace function public.request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  scheduled_for timestamptz := now() + interval '30 days';
  blockers text[] := array[]::text[];
begin
  if current_user_id is null then
    raise exception 'You must be signed in to delete your account.';
  end if;

  if exists (
    select 1
    from public.job_matches
    where (client_id = current_user_id or user_id = current_user_id)
      and status not in ('completed', 'cancelled', 'declined')
  ) then
    blockers := array_append(
      blockers,
      'Active job matches must be completed or cancelled first.'
    );
  end if;

  if exists (
    select 1
    from public.equipment_rentals
    where (renter_id = current_user_id or owner_id = current_user_id)
      and rental_status = 'active'
  ) then
    blockers := array_append(
      blockers,
      'Active equipment rentals must be returned or completed first.'
    );
  end if;

  if exists (
    select 1
    from public.job_posts as post
    join public.job_proposals as proposal
      on proposal.job_post_id = post.job_post_id
    where post.client_id = current_user_id
      and post.job_status = 'open'
      and proposal.status in ('pending', 'countered')
  ) or exists (
    select 1
    from public.job_proposals
    where proposer_id = current_user_id
      and status in ('pending', 'countered')
  ) then
    blockers := array_append(
      blockers,
      'Jobs with active proposals must be resolved first.'
    );
  end if;

  if coalesce(array_length(blockers, 1), 0) > 0 then
    raise exception 'Account deletion is unavailable: %', array_to_string(blockers, ' ');
  end if;

  update public.users_table
  set account_status = 'deletion_pending',
      deletion_requested_at = now(),
      deletion_scheduled_for = scheduled_for
  where id = current_user_id;

  return scheduled_for;
end;
$$;
