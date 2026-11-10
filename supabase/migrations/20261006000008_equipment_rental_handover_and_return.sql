alter table public.equipment_requests
  add column if not exists owner_confirmed_handover_at timestamptz,
  add column if not exists renter_confirmed_delivery_at timestamptz,
  add column if not exists returned_at timestamptz;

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
  set owner_confirmed_handover_at = coalesce(owner_confirmed_handover_at, now())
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

create or replace function public.confirm_equipment_rental_delivery(p_request_id uuid)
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
  set renter_confirmed_delivery_at = coalesce(renter_confirmed_delivery_at, now())
  where request_id = p_request_id
    and requester_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and out_for_delivery_at is not null
    and owner_confirmed_handover_at is not null
    and returned_at is null
  returning renter_confirmed_delivery_at into handover_timestamp;

  if handover_timestamp is null then
    raise exception 'The owner must confirm the handover before you can confirm receipt.';
  end if;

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
    and renter_confirmed_delivery_at is not null
    and returned_at is null
  returning returned_at into return_timestamp;

  if return_timestamp is null then
    raise exception 'The renter must confirm delivery before this equipment can be marked returned.';
  end if;

  return return_timestamp;
end
$$;

create or replace function public.restore_equipment_stock_after_return()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.returned_at is null and new.returned_at is not null then
    update public.equipment_listings
    set stock = stock + 1
    where listing_id = new.listing_id;

    if not found then
      raise exception 'The equipment listing for this rental could not be found.';
    end if;
  end if;

  return new;
end
$$;

drop trigger if exists restore_equipment_stock_after_return
  on public.equipment_requests;
create trigger restore_equipment_stock_after_return
  after update of returned_at
  on public.equipment_requests
  for each row
  execute function public.restore_equipment_stock_after_return();

revoke all on function public.confirm_equipment_rental_delivery(uuid) from public;
revoke all on function public.mark_equipment_rental_returned(uuid) from public;
revoke all on function public.owner_confirm_equipment_rental_handover(uuid) from public;
grant execute on function public.confirm_equipment_rental_delivery(uuid) to authenticated;
grant execute on function public.mark_equipment_rental_returned(uuid) to authenticated;
grant execute on function public.owner_confirm_equipment_rental_handover(uuid) to authenticated;
