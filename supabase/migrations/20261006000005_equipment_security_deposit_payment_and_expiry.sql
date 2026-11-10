alter table public.equipment_requests
  add column if not exists approved_at timestamptz,
  add column if not exists security_deposit_paid numeric,
  add column if not exists security_deposit_payment_method text,
  add column if not exists security_deposit_paid_at timestamptz;

update public.equipment_requests
set approved_at = now()
where request_status = 'approved'
  and approved_at is null;

create or replace function public.set_equipment_request_approved_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.request_status = 'approved' then
    if tg_op = 'INSERT' then
      new.approved_at := now();
    elsif old.request_status is distinct from 'approved' then
      new.approved_at := now();
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists set_equipment_request_approved_at on public.equipment_requests;
create trigger set_equipment_request_approved_at
  before insert or update of request_status
  on public.equipment_requests
  for each row
  execute function public.set_equipment_request_approved_at();

create or replace function public.expire_unpaid_equipment_requests(p_request_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer;
begin
  update public.equipment_requests
  set request_status = 'cancelled'
  where request_status = 'approved'
    and security_deposit_paid is null
    and approved_at <= now() - interval '24 hours'
    and (p_request_id is null or request_id = p_request_id);

  get diagnostics expired_count = row_count;
  return expired_count;
end
$$;

revoke all on function public.expire_unpaid_equipment_requests(uuid) from public;
grant execute on function public.expire_unpaid_equipment_requests(uuid) to authenticated;

create or replace function public.pay_equipment_security_deposit(
  p_request_id uuid,
  p_payment_method text
)
returns table (
  security_deposit_paid numeric,
  security_deposit_payment_method text,
  security_deposit_paid_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  request_row public.equipment_requests%rowtype;
  deposit_amount numeric;
begin
  if current_user_id is null then
    raise exception 'Sign in to pay this security deposit.';
  end if;

  if p_payment_method not in ('GCash', 'Maya', 'Bank Transfer') then
    raise exception 'Unsupported payment method.';
  end if;

  select *
    into request_row
  from public.equipment_requests
  where request_id = p_request_id
    and requester_id = current_user_id
  for update;

  if not found then
    raise exception 'This rental request could not be found.';
  end if;
  if request_row.request_status <> 'approved' then
    raise exception 'This rental request is no longer awaiting a security deposit.';
  end if;
  if request_row.security_deposit_paid is not null then
    raise exception 'The security deposit has already been paid.';
  end if;
  if request_row.approved_at is null
    or request_row.approved_at <= now() - interval '24 hours' then
    update public.equipment_requests
    set request_status = 'cancelled'
    where request_id = p_request_id;
    return;
  end if;

  select security_deposit
    into deposit_amount
  from public.equipment_listings
  where listing_id = request_row.listing_id;

  if deposit_amount is null or deposit_amount <= 0 then
    raise exception 'No security deposit is configured for this equipment.';
  end if;

  return query
  update public.equipment_requests
  set security_deposit_paid = deposit_amount,
      security_deposit_payment_method = p_payment_method,
      security_deposit_paid_at = now()
  where request_id = p_request_id
    and requester_id = current_user_id
    and request_status = 'approved'
    and equipment_requests.security_deposit_paid is null
  returning
    equipment_requests.security_deposit_paid,
    equipment_requests.security_deposit_payment_method,
    equipment_requests.security_deposit_paid_at;
end
$$;

revoke all on function public.pay_equipment_security_deposit(uuid, text) from public;
grant execute on function public.pay_equipment_security_deposit(uuid, text) to authenticated;

create extension if not exists pg_cron;

do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'expire-unpaid-equipment-requests'
  ) then
    perform cron.schedule(
      'expire-unpaid-equipment-requests',
      '*/5 * * * *',
      'select public.expire_unpaid_equipment_requests(null);'
    );
  end if;
end
$$;
