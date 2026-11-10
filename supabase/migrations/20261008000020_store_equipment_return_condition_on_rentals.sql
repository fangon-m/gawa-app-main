alter table public.equipment_rentals
  add column if not exists return_condition text,
  add column if not exists return_damage_images_url text[] not null default '{}'::text[];

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'equipment_rentals_return_condition_check'
      and conrelid = 'public.equipment_rentals'::regclass
  ) then
    alter table public.equipment_rentals
      add constraint equipment_rentals_return_condition_check
      check (return_condition is null or return_condition in ('no_damage', 'damaged'));
  end if;
end;
$$;

update public.equipment_rentals as rental
set return_condition = request.return_condition
from public.equipment_requests as request
where rental.request_id = request.request_id
  and request.return_condition is not null
  and rental.return_condition is null;

alter table public.equipment_requests
  drop constraint if exists equipment_requests_return_condition_check,
  drop column if exists return_condition;

insert into storage.buckets (id, name, public)
values ('equipment-return-damage-images', 'equipment-return-damage-images', true)
on conflict (id) do nothing;

drop policy if exists "Equipment owners can upload return damage images" on storage.objects;
create policy "Equipment owners can upload return damage images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'equipment-return-damage-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Equipment owners can delete return damage images" on storage.objects;
create policy "Equipment owners can delete return damage images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'equipment-return-damage-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop function if exists public.mark_equipment_rental_returned(uuid, boolean);
drop function if exists public.mark_equipment_rental_returned(uuid);

create function public.mark_equipment_rental_returned(
  p_request_id uuid,
  p_has_damage boolean,
  p_damage_images_url text[] default '{}'::text[]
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

  if p_has_damage and coalesce(array_length(p_damage_images_url, 1), 0) = 0 then
    raise exception 'Add at least one supporting image for equipment damage.';
  end if;

  if not p_has_damage and coalesce(array_length(p_damage_images_url, 1), 0) > 0 then
    raise exception 'Damage images can only be submitted when damage is reported.';
  end if;

  if exists (
    select 1
    from unnest(coalesce(p_damage_images_url, '{}'::text[])) as images(image_url)
    where nullif(btrim(image_url), '') is null
  ) then
    raise exception 'The supporting image list contains an invalid image.';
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
  set returned_at = now()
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

  update public.equipment_rentals
  set return_condition = case when p_has_damage then 'damaged' else 'no_damage' end,
      return_damage_images_url = coalesce(p_damage_images_url, '{}'::text[]),
      rental_status = 'completed',
      updated_at = now()
  where request_id = p_request_id
    and owner_id = current_user_id;

  if not found then
    raise exception 'The equipment rental record could not be found.';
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

revoke all on function public.mark_equipment_rental_returned(uuid, boolean, text[]) from public;
grant execute on function public.mark_equipment_rental_returned(uuid, boolean, text[]) to authenticated;
