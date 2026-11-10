create or replace function public.pay_equipment_security_deposit(
  p_request_id uuid,
  p_payment_method text
)
returns table (
  security_deposit_paid numeric,
  security_deposit_payment_method text,
  security_deposit_paid_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  request_row public.equipment_requests%rowtype;
  deposit_amount numeric;
  paid_timestamp timestamptz;
  transaction_payment_method text;
begin
  if current_user_id is null then
    raise exception 'Sign in to pay this security deposit.';
  end if;

  if p_payment_method not in ('GCash', 'Maya', 'Bank Transfer') then
    raise exception 'Unsupported payment method.';
  end if;

  transaction_payment_method := case p_payment_method
    when 'GCash' then 'gcash'
    when 'Maya' then 'wallet'
    when 'Bank Transfer' then 'bank_transfer'
  end;

  select *
    into request_row
  from public.equipment_requests
  where request_id = p_request_id
    and requester_id = current_user_id
  for update;

  if not found then
    raise exception 'This rental request could not be found.';
  end if;
  if request_row.request_status <> 'approved' then
    raise exception 'This rental request is no longer awaiting a security deposit.';
  end if;
  if request_row.security_deposit_paid is not null then
    raise exception 'The security deposit has already been paid.';
  end if;
  if request_row.approved_at is null
    or request_row.approved_at <= now() - interval '24 hours' then
    update public.equipment_requests
    set request_status = 'cancelled'
    where request_id = p_request_id;
    return;
  end if;

  select security_deposit
    into deposit_amount
  from public.equipment_listings
  where listing_id = request_row.listing_id;

  if deposit_amount is null or deposit_amount <= 0 then
    raise exception 'No security deposit is configured for this equipment.';
  end if;

  update public.equipment_requests as rental_request
  set security_deposit_paid = deposit_amount,
      security_deposit_payment_method = p_payment_method,
      security_deposit_paid_at = now()
  where rental_request.request_id = p_request_id
    and rental_request.requester_id = current_user_id
    and rental_request.request_status = 'approved'
    and rental_request.security_deposit_paid is null
  returning rental_request.security_deposit_paid, rental_request.security_deposit_paid_at
    into deposit_amount, paid_timestamp;

  if paid_timestamp is null then
    raise exception 'The security deposit could not be recorded.';
  end if;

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
    'deposit',
    deposit_amount,
    'held',
    transaction_payment_method,
    p_request_id::text,
    0,
    'Equipment rental security deposit',
    deposit_amount,
    p_request_id,
    'equipment_rental',
    'out'
  );

  return query
  select deposit_amount, p_payment_method, paid_timestamp;
end
$$;

revoke all on function public.pay_equipment_security_deposit(uuid, text) from public;
grant execute on function public.pay_equipment_security_deposit(uuid, text) to authenticated;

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
