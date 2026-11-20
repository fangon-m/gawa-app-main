alter table public.users_table
  add column if not exists archived_at timestamptz;

alter table public.users_table
  drop constraint if exists users_table_account_status_check;

alter table public.users_table
  add constraint users_table_account_status_check check (
    account_status in ('active', 'deactivated', 'deletion_pending', 'archived')
  );

create or replace function public.archive_expired_account_deletions()
returns integer
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  archived_count integer := 0;
  account_id uuid;
begin
  for account_id in
    select id
    from public.users_table
    where account_status = 'deletion_pending'
      and deletion_scheduled_for <= now()
  loopd
    update public.users_table
    set account_status = 'archived',
        archived_at = coalesce(archived_at, now())
    where id = account_id
      and account_status = 'deletion_pending'
      and deletion_scheduled_for <= now();

    if found then
      update auth.users
      set banned_until = timestamptz '9999-12-31 23:59:59+00'
      where id = account_id;

      delete from auth.sessions
      where user_id = account_id;

      archived_count := archived_count + 1;
    end if;
  end loop;

  return archived_count;
end;
$$;

revoke all on function public.archive_expired_account_deletions()
  from public, anon, authenticated;

drop function if exists public.purge_expired_account_deletions();

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select jobid
    from cron.job
    where jobname in (
      'purge-expired-account-deletions',
      'archive-expired-account-deletions'
    )
  loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'archive-expired-account-deletions',
    '0 * * * *',
    'select public.archive_expired_account_deletions();'
  );
end
$$;
