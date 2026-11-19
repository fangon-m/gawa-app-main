create or replace function public.cancel_account_deletion()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in to cancel account deletion.';
  end if;

  update public.users_table
  set account_status = 'active',
      deletion_requested_at = null,
      deletion_scheduled_for = null
  where id = auth.uid()
    and account_status = 'deletion_pending'
    and deletion_scheduled_for > now();
end;
$$;

revoke all on function public.cancel_account_deletion() from public, anon;
grant execute on function public.cancel_account_deletion() to authenticated;
