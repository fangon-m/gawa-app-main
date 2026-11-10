alter table public.equipment_requests
  add column if not exists rental_started_at timestamptz,
  add column if not exists rental_due_at timestamptz;

create or replace function public.set_equipment_request_rental_total()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rental_days integer;
  billable_units integer;
  rental_rate numeric;
begin
  if new.rental_period is null then
    new.total_price := null;
    return new;
  end if;

  rental_days := new.requested_end_date::date - new.requested_start_date::date;
  if rental_days < 0 then
    raise exception 'The rental return date cannot be before the start date.';
  end if;

  if new.rental_period = 'day' then
    billable_units := rental_days + 1;
    select day_pricing into rental_rate
    from public.equipment_listings
    where listing_id = new.listing_id;
  elsif new.rental_period = 'week' then
    if rental_days <= 0 or rental_days % 7 <> 0 then
      raise exception 'Weekly rentals must use a whole number of weeks.';
    end if;
    billable_units := rental_days / 7;
    select week_pricing into rental_rate
    from public.equipment_listings
    where listing_id = new.listing_id;
  else
    raise exception 'The rental period must be day or week.';
  end if;

  if rental_rate is null or rental_rate <= 0 then
    raise exception 'The selected rental pricing is unavailable.';
  end if;

  new.total_price := rental_rate * billable_units;
  return new;
end
$$;

update public.equipment_requests as request
set total_price = listing.day_pricing
  * (request.requested_end_date::date - request.requested_start_date::date + 1)
from public.equipment_listings as listing
where listing.listing_id = request.listing_id
  and request.rental_period = 'day'
  and request.requested_end_date::date >= request.requested_start_date::date
  and listing.day_pricing > 0
  and request.total_price is distinct from listing.day_pricing
    * (request.requested_end_date::date - request.requested_start_date::date + 1);

create or replace function public.confirm_equipment_rental_delivery(p_request_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  request_row public.equipment_requests%rowtype;
  handover_timestamp timestamptz;
  due_timestamp timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to confirm this rental handover.';
  end if;

  select *
  into request_row
  from public.equipment_requests
  where request_id = p_request_id
    and requester_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and out_for_delivery_at is not null
    and owner_confirmed_handover_at is not null
    and returned_at is null
  for update;

  if not found then
    raise exception 'The owner must confirm the handover before you can confirm receipt.';
  end if;

  handover_timestamp := coalesce(request_row.renter_confirmed_delivery_at, now());
  due_timestamp := (
    request_row.requested_end_date::date
    + (handover_timestamp at time zone 'Asia/Manila')::time
  ) at time zone 'Asia/Manila';

  update public.equipment_requests
  set renter_confirmed_delivery_at = handover_timestamp,
      rental_started_at = coalesce(rental_started_at, handover_timestamp),
      rental_due_at = coalesce(rental_due_at, due_timestamp)
  where request_id = p_request_id;

  return handover_timestamp;
end
$$;

create or replace function public.mark_equipment_rental_returned(p_request_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  return_timestamp timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to update this rental.';
  end if;

  update public.equipment_requests
  set returned_at = coalesce(returned_at, now())
  where request_id = p_request_id
    and owner_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and owner_confirmed_handover_at is not null
    and renter_confirmed_delivery_at is not null
    and returned_at is null
  returning returned_at into return_timestamp;

  if return_timestamp is null then
    raise exception 'Both parties must confirm the handover before this equipment can be marked returned.';
  end if;

  return return_timestamp;
end
$$;

with confirmed_handover as (
  select request_id,
         greatest(owner_confirmed_handover_at, renter_confirmed_delivery_at) as started_at,
         requested_end_date::date as end_date
  from public.equipment_requests
  where owner_confirmed_handover_at is not null
    and renter_confirmed_delivery_at is not null
)
update public.equipment_requests as request
set rental_started_at = confirmed_handover.started_at,
    rental_due_at = (
      confirmed_handover.end_date
      + (confirmed_handover.started_at at time zone 'Asia/Manila')::time
    ) at time zone 'Asia/Manila'
from confirmed_handover
where request.request_id = confirmed_handover.request_id
  and (request.rental_started_at is null or request.rental_due_at is null);

revoke all on function public.confirm_equipment_rental_delivery(uuid) from public;
revoke all on function public.mark_equipment_rental_returned(uuid) from public;
grant execute on function public.confirm_equipment_rental_delivery(uuid) to authenticated;
grant execute on function public.mark_equipment_rental_returned(uuid) to authenticated;
