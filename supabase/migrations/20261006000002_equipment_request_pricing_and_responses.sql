alter table public.equipment_requests
  add column if not exists rental_period text,
  add column if not exists total_price numeric;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.equipment_requests'::regclass
      and conname = 'equipment_requests_rental_period_check'
  ) then
    alter table public.equipment_requests
      add constraint equipment_requests_rental_period_check
      check (rental_period is null or rental_period in ('day', 'week'));
  end if;
end
$$;

create or replace function public.set_equipment_request_rental_total()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rental_days integer;
  rental_rate numeric;
begin
  if new.rental_period is null then
    new.total_price := null;
    return new;
  end if;

  rental_days := new.requested_end_date::date - new.requested_start_date::date;
  if rental_days <= 0 then
    raise exception 'The rental return date must be after the start date.';
  end if;

  if new.rental_period = 'day' then
    select day_pricing into rental_rate
    from public.equipment_listings
    where listing_id = new.listing_id;
  elsif new.rental_period = 'week' then
    if rental_days % 7 <> 0 then
      raise exception 'Weekly rentals must use a whole number of weeks.';
    end if;
    select week_pricing into rental_rate
    from public.equipment_listings
    where listing_id = new.listing_id;
  else
    raise exception 'The rental period must be day or week.';
  end if;

  if rental_rate is null or rental_rate <= 0 then
    raise exception 'The selected rental pricing is unavailable.';
  end if;

  new.total_price := rental_rate * case
    when new.rental_period = 'week' then rental_days / 7
    else rental_days
  end;
  return new;
end
$$;

drop trigger if exists set_equipment_request_rental_total on public.equipment_requests;
create trigger set_equipment_request_rental_total
  before insert or update of listing_id, requested_start_date, requested_end_date, rental_period
  on public.equipment_requests
  for each row
  execute function public.set_equipment_request_rental_total();

grant update (requested_start_date, requested_end_date, delivery_address, rental_period)
  on public.equipment_requests to authenticated;
grant update (request_status)
  on public.equipment_requests to authenticated;

drop policy if exists "Equipment owners can respond to pending requests" on public.equipment_requests;
create policy "Equipment owners can respond to pending requests"
  on public.equipment_requests
  for update
  to authenticated
  using (
    owner_id = auth.uid()
    and request_status = 'pending'
  )
  with check (
    owner_id = auth.uid()
    and request_status in ('approved', 'rejected')
  );
