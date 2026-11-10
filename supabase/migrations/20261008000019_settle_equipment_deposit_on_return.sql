alter table public.equipment_requests
  add column if not exists return_condition text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'equipment_requests_return_condition_check'
      and conrelid = 'public.equipment_requests'::regclass
  ) then
    alter table public.equipment_requests
      add constraint equipment_requests_return_condition_check
      check (return_condition is null or return_condition in ('no_damage', 'damaged'));
  end if;
end;
$$;

create or replace function public.record_equipment_transaction_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.equipment_requests%rowtype;
  equipment_name text;
begin
  if new.related_type is distinct from 'equipment_rental'
    or new.type in ('payout', 'refund') then
    return new;
  end if;

  select *
    into request_row
  from public.equipment_requests
  where request_id = new.related_id
    and requester_id = new.user_id;

  if not found then
    return new;
  end if;

  select listings.equipment_name
    into equipment_name
  from public.equipment_listings as listings
  where listings.listing_id = request_row.listing_id;

  if new.type = 'deposit' and new.status = 'held' then
    insert into public.activity_log (
      user_id, activity_type, category, description,
      related_listing_id, related_user_id, amount, created_at
    ) values
      (
        request_row.requester_id,
        'deposit_paid',
        'equipment',
        format('You paid the security deposit for %s.', coalesce(equipment_name, 'this equipment')),
        request_row.listing_id,
        request_row.owner_id,
        new.amount,
        coalesce(new.created_at, now())
      ),
      (
        request_row.owner_id,
        'deposit_paid',
        'equipment',
        format('You received a security deposit for %s.', coalesce(equipment_name, 'your equipment')),
        request_row.listing_id,
        request_row.requester_id,
        new.amount,
        coalesce(new.created_at, now())
      );
  elsif new.type <> 'deposit' and new.status = 'completed' then
    insert into public.activity_log (
      user_id, activity_type, category, description,
      related_listing_id, related_user_id, amount, created_at
    ) values
      (
        request_row.requester_id,
        'equipment_paid',
        'equipment',
        format('You paid the rental charges for %s.', coalesce(equipment_name, 'this equipment')),
        request_row.listing_id,
        request_row.owner_id,
        new.amount,
        coalesce(new.created_at, now())
      ),
      (
        request_row.owner_id,
        'equipment_paid',
        'equipment',
        format('You received rental payment for %s.', coalesce(equipment_name, 'your equipment')),
        request_row.listing_id,
        request_row.requester_id,
        new.amount,
        coalesce(new.created_at, now())
      );
  end if;

  return new;
end
$$;

create or replace function public.mark_equipment_rental_returned(
  p_request_id uuid,
  p_has_damage boolean
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  return_timestamp timestamptz;
  escrow_row public.equipment_security_deposit_escrow%rowtype;
begin
  if current_user_id is null then
    raise exception 'Sign in to update this rental.';
  end if;

  if p_has_damage is null then
    raise exception 'Confirm whether the equipment has damage.';
  end if;

  if not exists (
    select 1
    from public.equipment_requests
    where request_id = p_request_id
      and owner_id = current_user_id
  ) then
    raise exception 'This rental could not be found.';
  end if;

  select *
    into escrow_row
  from public.equipment_security_deposit_escrow
  where request_id = p_request_id
  for update;

  if not found then
    raise exception 'The security deposit record for this rental could not be found.';
  end if;

  if escrow_row.status <> 'held' then
    raise exception 'The security deposit for this rental has already been settled.';
  end if;

  update public.equipment_requests
  set returned_at = now(),
      return_condition = case when p_has_damage then 'damaged' else 'no_damage' end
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

  update public.equipment_security_deposit_escrow
  set status = case when p_has_damage then 'released' else 'refunded' end,
      released_at = now(),
      updated_at = now()
  where escrow_id = escrow_row.escrow_id;

  update public.transactions
  set status = case when p_has_damage then 'completed' else 'refunded' end
  where related_id = p_request_id
    and related_type = 'equipment_rental'
    and user_id = escrow_row.renter_id
    and type = 'deposit'
    and status = 'held';

  if p_has_damage then
    insert into public.transactions (
      id,
      user_id,
      type,
      amount,
      status,
      payment_method,
      reference,
      description,
      net_amount,
      related_id,
      related_type,
      direction
    ) values (
      gen_random_uuid(),
      escrow_row.owner_id,
      'payout',
      escrow_row.amount,
      'completed',
      escrow_row.payment_method,
      p_request_id::text,
      'Security deposit released to owner after damage was reported.',
      escrow_row.amount,
      p_request_id,
      'equipment_rental',
      'in'
    );
  else
    insert into public.transactions (
      id,
      user_id,
      type,
      amount,
      status,
      payment_method,
      reference,
      description,
      net_amount,
      related_id,
      related_type,
      direction
    ) values (
      gen_random_uuid(),
      escrow_row.renter_id,
      'refund',
      escrow_row.amount,
      'completed',
      escrow_row.payment_method,
      p_request_id::text,
      'Security deposit refunded after the equipment was returned without damage.',
      escrow_row.amount,
      p_request_id,
      'equipment_rental',
      'in'
    );
  end if;

  return return_timestamp;
end
$$;

revoke all on function public.mark_equipment_rental_returned(uuid) from public, anon, authenticated;
drop function if exists public.mark_equipment_rental_returned(uuid);
revoke all on function public.mark_equipment_rental_returned(uuid, boolean) from public;
grant execute on function public.mark_equipment_rental_returned(uuid, boolean) to authenticated;
