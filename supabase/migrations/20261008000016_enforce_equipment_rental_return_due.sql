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
    and rental_due_at is not null
    and rental_due_at <= now()
    and returned_at is null
  returning returned_at into return_timestamp;

  if return_timestamp is null then
    raise exception 'The rental can only be marked returned at or after its scheduled due date and time, after both parties confirm the handover.';
  end if;

  return return_timestamp;
end
$$;

revoke all on function public.mark_equipment_rental_returned(uuid) from public;
grant execute on function public.mark_equipment_rental_returned(uuid) to authenticated;
