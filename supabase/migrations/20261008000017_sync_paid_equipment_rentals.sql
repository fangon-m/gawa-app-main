alter table public.equipment_rentals
  add column if not exists request_id uuid
  references public.equipment_requests(request_id) on delete set null;

create unique index if not exists equipment_rentals_request_id_key
  on public.equipment_rentals(request_id)
  where request_id is not null;

create or replace function public.record_paid_equipment_rental()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  escrow_payment_method text;
begin
  if new.request_status <> 'approved'
    or new.security_deposit_paid is null then
    return new;
  end if;

  insert into public.equipment_rentals as existing_rental (
    request_id,
    listing_id,
    renter_id,
    owner_id,
    start_date,
    end_date,
    total_price,
    security_deposit_paid,
    rental_status,
    created_at,
    updated_at
  ) values (
    new.request_id,
    new.listing_id,
    new.requester_id,
    new.owner_id,
    new.requested_start_date,
    new.requested_end_date,
    coalesce(new.total_price, 0),
    new.security_deposit_paid,
    case when new.returned_at is null then 'active' else 'completed' end,
    coalesce(new.security_deposit_paid_at, new.created_at, now()),
    now()
  )
  on conflict (request_id) where request_id is not null
  do update set
    listing_id = excluded.listing_id,
    renter_id = excluded.renter_id,
    owner_id = excluded.owner_id,
    start_date = excluded.start_date,
    end_date = excluded.end_date,
    total_price = excluded.total_price,
    security_deposit_paid = excluded.security_deposit_paid,
    rental_status = case
      when new.returned_at is not null then 'completed'
      else existing_rental.rental_status
    end,
    updated_at = now();

  escrow_payment_method := case lower(trim(coalesce(new.security_deposit_payment_method, '')))
    when 'gcash' then 'gcash'
    when 'maya' then 'wallet'
    when 'wallet' then 'wallet'
    when 'bank transfer' then 'bank_transfer'
    when 'bank_transfer' then 'bank_transfer'
    else null
  end;

  if escrow_payment_method is null then
    raise exception 'Cannot record the security deposit in escrow because its payment method is missing or unsupported.';
  end if;

  insert into public.equipment_security_deposit_escrow (
    request_id,
    renter_id,
    owner_id,
    amount,
    payment_method,
    status,
    held_at,
    created_at,
    updated_at
  ) values (
    new.request_id,
    new.requester_id,
    new.owner_id,
    new.security_deposit_paid,
    escrow_payment_method,
    'held',
    coalesce(new.security_deposit_paid_at, now()),
    coalesce(new.security_deposit_paid_at, now()),
    now()
  )
  on conflict (request_id) do nothing;

  return new;
end
$$;

revoke all on function public.record_paid_equipment_rental() from public, anon, authenticated;

drop trigger if exists record_paid_equipment_rental on public.equipment_requests;
create trigger record_paid_equipment_rental
  after insert or update of security_deposit_paid, request_status
  on public.equipment_requests
  for each row
  execute function public.record_paid_equipment_rental();

create or replace function public.record_equipment_security_deposit_escrow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.equipment_requests%rowtype;
begin
  select *
    into request_row
  from public.equipment_requests
  where request_id = new.related_id
    and requester_id = new.user_id
    and request_status = 'approved'
    and security_deposit_paid = new.amount;

  if not found then
    raise exception 'The paid security deposit for this rental could not be verified.';
  end if;

  insert into public.equipment_security_deposit_escrow (
    request_id,
    renter_id,
    owner_id,
    amount,
    payment_method,
    status,
    held_at,
    created_at
  ) values (
    request_row.request_id,
    request_row.requester_id,
    request_row.owner_id,
    new.amount,
    new.payment_method,
    'held',
    coalesce(new.created_at, now()),
    coalesce(new.created_at, now())
  )
  on conflict (request_id) do nothing;

  return new;
end
$$;

insert into public.equipment_rentals (
  request_id,
  listing_id,
  renter_id,
  owner_id,
  start_date,
  end_date,
  total_price,
  security_deposit_paid,
  rental_status,
  created_at,
  updated_at
)
select
  request.request_id,
  request.listing_id,
  request.requester_id,
  request.owner_id,
  request.requested_start_date,
  request.requested_end_date,
  coalesce(request.total_price, 0),
  request.security_deposit_paid,
  case when request.returned_at is null then 'active' else 'completed' end,
  coalesce(request.security_deposit_paid_at, request.created_at, now()),
  now()
from public.equipment_requests as request
where request.request_status = 'approved'
  and request.security_deposit_paid is not null
on conflict (request_id) where request_id is not null do nothing;

insert into public.equipment_security_deposit_escrow (
  request_id,
  renter_id,
  owner_id,
  amount,
  payment_method,
  status,
  held_at,
  created_at,
  updated_at
)
select
  request.request_id,
  request.requester_id,
  request.owner_id,
  request.security_deposit_paid,
  case lower(trim(coalesce(request.security_deposit_payment_method, transaction_row.payment_method, '')))
    when 'gcash' then 'gcash'
    when 'maya' then 'wallet'
    when 'wallet' then 'wallet'
    when 'bank transfer' then 'bank_transfer'
    when 'bank_transfer' then 'bank_transfer'
  end,
  'held',
  coalesce(request.security_deposit_paid_at, transaction_row.created_at, request.created_at, now()),
  coalesce(request.security_deposit_paid_at, transaction_row.created_at, request.created_at, now()),
  now()
from public.equipment_requests as request
left join lateral (
  select tx.payment_method, tx.created_at
  from public.transactions as tx
  where tx.related_id = request.request_id
    and tx.related_type = 'equipment_rental'
    and tx.type = 'deposit'
    and tx.status = 'held'
  order by tx.created_at desc
  limit 1
) as transaction_row on true
where request.request_status = 'approved'
  and request.security_deposit_paid is not null
  and lower(trim(coalesce(request.security_deposit_payment_method, transaction_row.payment_method, ''))) in (
    'gcash', 'maya', 'wallet', 'bank transfer', 'bank_transfer'
  )
on conflict (request_id) do nothing;

create or replace function public.sync_equipment_rental_return_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.returned_at is null and new.returned_at is not null then
    update public.equipment_rentals
    set rental_status = 'completed',
        updated_at = now()
    where request_id = new.request_id
      and rental_status <> 'completed';
  end if;
  return new;
end
$$;

revoke all on function public.sync_equipment_rental_return_status() from public, anon, authenticated;

drop trigger if exists sync_equipment_rental_return_status on public.equipment_requests;
create trigger sync_equipment_rental_return_status
  after update of returned_at on public.equipment_requests
  for each row
  when (old.returned_at is null and new.returned_at is not null)
  execute function public.sync_equipment_rental_return_status();
