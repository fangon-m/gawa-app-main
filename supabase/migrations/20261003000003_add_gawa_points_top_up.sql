create or replace function public.top_up_gawa_points(
  p_pack_id text,
  p_payment_method text
)
returns table (
  balance integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  pack_points integer;
begin
  if current_user_id is null then
    raise exception 'You must be signed in to top up GAWA Points.';
  end if;

  if p_payment_method not in ('GCash', 'Maya', 'Bank Transfer') then
    raise exception 'Unsupported payment method.';
  end if;

  select points into pack_points
  from public.gawa_points_packs
  where pack_id = p_pack_id
    and is_active = true;

  if pack_points is null then
    raise exception 'This GAWA Points pack is no longer available.';
  end if;

  insert into public.gawa_points_wallets (user_id, balance)
  values (current_user_id, pack_points)
  on conflict (user_id) do update
    set balance = wallet.balance + excluded.balance,
        updated_at = now();

  insert into public.gawa_points_transactions (user_id, transaction_type, amount, description)
  values (
    current_user_id,
    'credit',
    pack_points,
    format('Mock top up via %s', p_payment_method)
  );

  return query
  select w.balance
  from public.gawa_points_wallets w
  where w.user_id = current_user_id;
end;
$$;

revoke all on function public.top_up_gawa_points(text, text) from public;
grant execute on function public.top_up_gawa_points(text, text) to authenticated;
