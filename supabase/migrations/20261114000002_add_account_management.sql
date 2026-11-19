alter table public.users_table
  add column if not exists account_status text not null default 'active',
  add column if not exists deactivated_at timestamptz,
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deletion_scheduled_for timestamptz;

alter table public.users_table
  drop constraint if exists users_table_account_status_check;

alter table public.users_table
  add constraint users_table_account_status_check check (
    account_status in ('active', 'deactivated', 'deletion_pending')
  );

create index if not exists users_table_deletion_schedule_idx
  on public.users_table (deletion_scheduled_for)
  where account_status = 'deletion_pending';

create or replace function public.deactivate_current_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  blockers text[] := array[]::text[];
begin
  if current_user_id is null then
    raise exception 'You must be signed in to deactivate your account.';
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
    raise exception 'Account deactivation is unavailable: %', array_to_string(blockers, ' ');
  end if;

  update public.users_table
  set account_status = 'deactivated',
      deactivated_at = now(),
      deletion_requested_at = null,
      deletion_scheduled_for = null
  where id = current_user_id;
end;
$$;

revoke all on function public.deactivate_current_account() from public, anon;
grant execute on function public.deactivate_current_account() to authenticated;

create or replace function public.request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  scheduled_for timestamptz := now() + interval '30 days';
begin
  if current_user_id is null then
    raise exception 'You must be signed in to delete your account.';
  end if;

  update public.users_table
  set account_status = 'deletion_pending',
      deletion_requested_at = now(),
      deletion_scheduled_for = scheduled_for
  where id = current_user_id;

  return scheduled_for;
end;
$$;

revoke all on function public.request_account_deletion() from public, anon;
grant execute on function public.request_account_deletion() to authenticated;

create or replace function public.purge_expired_account_deletions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer := 0;
  account_id uuid;
begin
  for account_id in
    select id
    from public.users_table
    where account_status = 'deletion_pending'
      and deletion_scheduled_for <= now()
  loop
    delete from auth.users where id = account_id;
    if found then
      deleted_count := deleted_count + 1;
    end if;
  end loop;

  return deleted_count;
end;
$$;

revoke all on function public.purge_expired_account_deletions() from public, anon, authenticated;

create extension if not exists pg_cron;

do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'purge-expired-account-deletions'
  ) then
    perform cron.schedule(
      'purge-expired-account-deletions',
      '0 * * * *',
      'select public.purge_expired_account_deletions();'
    );
  end if;
end
$$;
