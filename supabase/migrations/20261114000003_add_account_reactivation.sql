create or replace function public.reactivate_current_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in to reactivate your account.';
  end if;

  update public.users_table
  set account_status = 'active',
      deactivated_at = null
  where id = auth.uid()
    and account_status = 'deactivated';
end;
$$;

revoke all on function public.reactivate_current_account() from public, anon;
grant execute on function public.reactivate_current_account() to authenticated;
