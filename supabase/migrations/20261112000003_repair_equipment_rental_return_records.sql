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
  request_row.request_id,
  request_row.listing_id,
  request_row.requester_id,
  request_row.owner_id,
  request_row.requested_start_date,
  request_row.requested_end_date,
  coalesce(request_row.total_price, 0),
  request_row.security_deposit_paid,
  case when request_row.returned_at is null then 'active' else 'completed' end,
  coalesce(request_row.security_deposit_paid_at, request_row.created_at, now()),
  now()
from public.equipment_requests as request_row
where request_row.request_status = 'approved'
  and request_row.security_deposit_paid is not null
  and not exists (
    select 1
    from public.equipment_rentals as rental
    where rental.request_id = request_row.request_id
  );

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
  request_row.request_id,
  request_row.requester_id,
  request_row.owner_id,
  request_row.security_deposit_paid,
  case lower(trim(coalesce(request_row.security_deposit_payment_method, transaction_row.payment_method, '')))
    when 'gcash' then 'gcash'
    when 'maya' then 'wallet'
    when 'wallet' then 'wallet'
    when 'bank transfer' then 'bank_transfer'
    when 'bank_transfer' then 'bank_transfer'
  end,
  'held',
  coalesce(request_row.security_deposit_paid_at, transaction_row.created_at, request_row.created_at, now()),
  coalesce(request_row.security_deposit_paid_at, transaction_row.created_at, request_row.created_at, now()),
  now()
from public.equipment_requests as request_row
left join lateral (
  select transaction_row.payment_method, transaction_row.created_at
  from public.transactions as transaction_row
  where transaction_row.related_id = request_row.request_id
    and transaction_row.related_type = 'equipment_rental'
    and transaction_row.type = 'deposit'
    and transaction_row.status = 'held'
  order by transaction_row.created_at desc
  limit 1
) as transaction_row on true
where request_row.request_status = 'approved'
  and request_row.security_deposit_paid is not null
  and lower(trim(coalesce(request_row.security_deposit_payment_method, transaction_row.payment_method, ''))) in (
    'gcash', 'maya', 'wallet', 'bank transfer', 'bank_transfer'
  )
  and not exists (
    select 1
    from public.equipment_security_deposit_escrow as escrow
    where escrow.request_id = request_row.request_id
  );
