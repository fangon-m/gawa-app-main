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
  pack_price numeric(10, 2);
  pack_display_name text;
  transaction_payment_method text;
  new_balance integer;
begin
  if current_user_id is null then
    raise exception 'You must be signed in to top up GAWA Points.';
  end if;

  if p_payment_method not in ('GCash', 'Maya', 'Bank Transfer') then
    raise exception 'Unsupported payment method.';
  end if;

  transaction_payment_method := case p_payment_method
    when 'GCash' then 'gcash'
    when 'Maya' then 'wallet'
    when 'Bank Transfer' then 'bank_transfer'
  end;

  select points, price_php, display_name
    into pack_points, pack_price, pack_display_name
  from public.gawa_points_packs
  where pack_id = p_pack_id
    and is_active = true;

  if pack_points is null then
    raise exception 'This GAWA Points pack is no longer available.';
  end if;

  insert into public.gawa_points_wallets as wallet (user_id, balance)
  values (current_user_id, pack_points)
  on conflict (user_id) do update
    set balance = wallet.balance + excluded.balance,
        updated_at = now()
  returning wallet.balance into new_balance;

  insert into public.gawa_points_transactions (user_id, transaction_type, amount, description)
  values (
    current_user_id,
    'credit',
    pack_points,
    format('Mock top up via %s', p_payment_method)
  );

  insert into public.transactions (
    id,
    user_id,
    type,
    amount,
    status,
    payment_method,
    reference,
    fee,
    description,
    net_amount,
    related_id,
    related_type,
    direction
  ) values (
    gen_random_uuid(),
    current_user_id,
    'gawa_purchase',
    pack_price,
    'completed',
    transaction_payment_method,
    p_pack_id,
    0,
    format('GAWA Points top-up: %s points (%s pack)', pack_points, pack_display_name),
    pack_price,
    null,
    'gawa_pack',
    'out'
  );

  return query select new_balance;
end;
$$;

revoke all on function public.top_up_gawa_points(text, text) from public;
grant execute on function public.top_up_gawa_points(text, text) to authenticated;
