create or replace function public.record_equipment_security_deposit_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  transaction_payment_method text;
  payment_timestamp timestamptz;
begin
  if tg_op = 'UPDATE' then
    if old.security_deposit_paid is not null or new.security_deposit_paid is null then
      return new;
    end if;
  elsif new.security_deposit_paid is null then
    return new;
  end if;

  if new.request_status <> 'approved' then
    return new;
  end if;

  transaction_payment_method := case lower(trim(coalesce(new.security_deposit_payment_method, '')))
    when 'gcash' then 'gcash'
    when 'maya' then 'wallet'
    when 'wallet' then 'wallet'
    when 'bank transfer' then 'bank_transfer'
    when 'bank_transfer' then 'bank_transfer'
    else null
  end;

  if transaction_payment_method is null then
    raise exception 'Cannot record the security deposit transaction because its payment method is missing or unsupported.';
  end if;

  payment_timestamp := coalesce(new.security_deposit_paid_at, now());

  if not exists (
    select 1
    from public.transactions as transaction_row
    where transaction_row.related_id = new.request_id
      and transaction_row.related_type = 'equipment_rental'
      and transaction_row.type = 'deposit'
  ) then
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
      created_at,
      related_id,
      related_type,
      direction
    ) values (
      gen_random_uuid(),
      new.requester_id,
      'deposit',
      new.security_deposit_paid,
      'held',
      transaction_payment_method,
      new.request_id::text,
      0,
      'Equipment rental security deposit',
      new.security_deposit_paid,
      payment_timestamp,
      new.request_id,
      'equipment_rental',
      'out'
    );
  end if;

  return new;
end
$$;

revoke all on function public.record_equipment_security_deposit_transaction() from public, anon, authenticated;

drop trigger if exists record_equipment_security_deposit_transaction on public.equipment_requests;
create trigger record_equipment_security_deposit_transaction
  after insert or update of security_deposit_paid, request_status
  on public.equipment_requests
  for each row
  execute function public.record_equipment_security_deposit_transaction();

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
  created_at,
  related_id,
  related_type,
  direction
)
select
  gen_random_uuid(),
  request.requester_id,
  'deposit',
  request.security_deposit_paid,
  'held',
  case lower(trim(coalesce(request.security_deposit_payment_method, '')))
    when 'gcash' then 'gcash'
    when 'maya' then 'wallet'
    when 'wallet' then 'wallet'
    when 'bank transfer' then 'bank_transfer'
    when 'bank_transfer' then 'bank_transfer'
  end,
  request.request_id::text,
  0,
  'Equipment rental security deposit',
  request.security_deposit_paid,
  coalesce(request.security_deposit_paid_at, request.created_at, now()),
  request.request_id,
  'equipment_rental',
  'out'
from public.equipment_requests as request
where request.request_status = 'approved'
  and request.security_deposit_paid is not null
  and lower(trim(coalesce(request.security_deposit_payment_method, ''))) in (
    'gcash', 'maya', 'wallet', 'bank transfer', 'bank_transfer'
  )
  and not exists (
    select 1
    from public.transactions as transaction_row
    where transaction_row.related_id = request.request_id
      and transaction_row.related_type = 'equipment_rental'
      and transaction_row.type = 'deposit'
  );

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
begin
  if current_user_id is null then
    raise exception 'Sign in to pay this security deposit.';
  end if;

  if p_payment_method not in ('GCash', 'Maya', 'Bank Transfer') then
    raise exception 'Unsupported payment method.';
  end if;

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

  return query
  select deposit_amount, p_payment_method, paid_timestamp;
end
$$;

revoke all on function public.pay_equipment_security_deposit(uuid, text) from public;
grant execute on function public.pay_equipment_security_deposit(uuid, text) to authenticated;
