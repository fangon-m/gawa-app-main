alter table public.equipment_requests
  add column if not exists out_for_delivery_at timestamptz;

create or replace function public.mark_equipment_rental_out_for_delivery(p_request_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  delivery_timestamp timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to update this rental.';
  end if;

  update public.equipment_requests
  set out_for_delivery_at = coalesce(out_for_delivery_at, now())
  where request_id = p_request_id
    and owner_id = current_user_id
    and request_status = 'approved'
    and security_deposit_paid is not null
    and requested_start_date::date = (now() at time zone 'Asia/Manila')::date
  returning out_for_delivery_at into delivery_timestamp;

  if delivery_timestamp is null then
    raise exception 'Only a paid rental scheduled for today can be marked out for delivery.';
  end if;

  return delivery_timestamp;
end
$$;

revoke all on function public.mark_equipment_rental_out_for_delivery(uuid) from public;
grant execute on function public.mark_equipment_rental_out_for_delivery(uuid) to authenticated;
