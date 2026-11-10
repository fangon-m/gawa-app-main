create table if not exists public.equipment_security_deposit_escrow (
  escrow_id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique
    references public.equipment_requests (request_id) on delete restrict,
  renter_id uuid not null references auth.users (id) on delete restrict,
  owner_id uuid not null references auth.users (id) on delete restrict,
  amount numeric not null check (amount > 0),
  payment_method text not null
    check (payment_method in ('gcash', 'wallet', 'bank_transfer')),
  status text not null default 'held'
    check (status in ('held', 'released', 'refunded')),
  held_at timestamptz not null default now(),
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists equipment_security_deposit_escrow_owner_status_idx
  on public.equipment_security_deposit_escrow (owner_id, status, held_at desc);

create index if not exists equipment_security_deposit_escrow_renter_status_idx
  on public.equipment_security_deposit_escrow (renter_id, status, held_at desc);

alter table public.equipment_security_deposit_escrow enable row level security;

revoke all on table public.equipment_security_deposit_escrow from anon, authenticated;
grant select on table public.equipment_security_deposit_escrow to authenticated;

drop policy if exists "Rental participants can view security deposit escrow"
  on public.equipment_security_deposit_escrow;
create policy "Rental participants can view security deposit escrow"
  on public.equipment_security_deposit_escrow
  for select
  to authenticated
  using (auth.uid() = renter_id or auth.uid() = owner_id);

insert into public.equipment_security_deposit_escrow (
  request_id,
  renter_id,
  owner_id,
  amount,
  payment_method,
  status,
  held_at,
  created_at
)
select
  request_row.request_id,
  request_row.requester_id,
  request_row.owner_id,
  transaction_row.amount,
  transaction_row.payment_method,
  'held',
  transaction_row.created_at,
  transaction_row.created_at
from public.transactions as transaction_row
join public.equipment_requests as request_row
  on request_row.request_id = transaction_row.related_id
  and request_row.requester_id = transaction_row.user_id
where transaction_row.type = 'deposit'
  and transaction_row.status = 'held'
  and transaction_row.related_type = 'equipment_rental'
  and request_row.security_deposit_paid is not null
on conflict (request_id) do nothing;

create or replace function public.record_equipment_security_deposit_escrow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.equipment_requests%rowtype;
begin
  select *
    into request_row
  from public.equipment_requests
  where request_id = new.related_id
    and requester_id = new.user_id
    and request_status = 'approved'
    and security_deposit_paid = new.amount;

  if not found then
    raise exception 'The paid security deposit for this rental could not be verified.';
  end if;

  insert into public.equipment_security_deposit_escrow (
    request_id,
    renter_id,
    owner_id,
    amount,
    payment_method,
    status,
    held_at,
    created_at
  ) values (
    request_row.request_id,
    request_row.requester_id,
    request_row.owner_id,
    new.amount,
    new.payment_method,
    'held',
    coalesce(new.created_at, now()),
    coalesce(new.created_at, now())
  );

  return new;
end
$$;

revoke all on function public.record_equipment_security_deposit_escrow() from public, anon, authenticated;

drop trigger if exists record_equipment_security_deposit_escrow
  on public.transactions;
create trigger record_equipment_security_deposit_escrow
  after insert on public.transactions
  for each row
  when (
    new.type = 'deposit'
    and new.status = 'held'
    and new.related_type = 'equipment_rental'
  )
  execute function public.record_equipment_security_deposit_escrow();
