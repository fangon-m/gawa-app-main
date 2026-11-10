alter table public.equipment_requests
  add column if not exists owner_location_latitude double precision,
  add column if not exists owner_location_longitude double precision,
  add column if not exists owner_location_updated_at timestamptz;

create or replace function public.update_equipment_rental_owner_location(
  p_request_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  location_timestamp timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to share your delivery location.';
  end if;

  if p_latitude is null or p_latitude < -90 or p_latitude > 90
    or p_longitude is null or p_longitude < -180 or p_longitude > 180 then
    raise exception 'A valid delivery location is required.';
  end if;

  update public.equipment_requests
  set owner_location_latitude = p_latitude,
      owner_location_longitude = p_longitude,
      owner_location_updated_at = now()
  where request_id = p_request_id
    and owner_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and out_for_delivery_at is not null
    and owner_confirmed_handover_at is null
    and returned_at is null
  returning owner_location_updated_at into location_timestamp;

  if location_timestamp is null then
    raise exception 'Location sharing is only available while this rental is out for delivery.';
  end if;

  return location_timestamp;
end
$$;

create or replace function public.owner_confirm_equipment_rental_handover(p_request_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  handover_timestamp timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to confirm this rental handover.';
  end if;

  update public.equipment_requests
  set owner_confirmed_handover_at = coalesce(owner_confirmed_handover_at, now()),
      owner_location_latitude = null,
      owner_location_longitude = null,
      owner_location_updated_at = null
  where request_id = p_request_id
    and owner_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and out_for_delivery_at is not null
    and returned_at is null
  returning owner_confirmed_handover_at into handover_timestamp;

  if handover_timestamp is null then
    raise exception 'This rental is not awaiting your handover confirmation.';
  end if;

  return handover_timestamp;
end
$$;

revoke all on function public.update_equipment_rental_owner_location(uuid, double precision, double precision) from public;
revoke all on function public.owner_confirm_equipment_rental_handover(uuid) from public;
grant execute on function public.update_equipment_rental_owner_location(uuid, double precision, double precision) to authenticated;
grant execute on function public.owner_confirm_equipment_rental_handover(uuid) to authenticated;
