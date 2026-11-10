create or replace function public.decrement_equipment_stock_after_deposit_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.security_deposit_paid is null
    and new.security_deposit_paid is not null
    and new.request_status = 'approved' then
    update public.equipment_listings
    set stock = stock - 1
    where listing_id = new.listing_id
      and stock > 0;

    if not found then
      raise exception 'This equipment is no longer available for rental.';
    end if;
  end if;

  return new;
end
$$;

with paid_requests as (
  select listing_id, count(*)::integer as paid_count
  from public.equipment_requests
  where request_status = 'approved'
    and security_deposit_paid is not null
  group by listing_id
)
update public.equipment_listings as listing
set stock = greatest(listing.stock - paid_requests.paid_count, 0)
from paid_requests
where listing.listing_id = paid_requests.listing_id;

drop trigger if exists decrement_equipment_stock_after_deposit_payment
  on public.equipment_requests;
create trigger decrement_equipment_stock_after_deposit_payment
  after update of security_deposit_paid
  on public.equipment_requests
  for each row
  execute function public.decrement_equipment_stock_after_deposit_payment();
