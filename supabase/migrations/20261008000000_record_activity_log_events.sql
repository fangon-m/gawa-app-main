create table if not exists public.activity_log (
  activity_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users_table (id) on delete cascade,
  activity_type text not null check (
    activity_type in (
      'deposit_refunded',
      'equipment_returned',
      'equipment_paid',
      'deposit_paid',
      'job_posted',
      'talent_hired',
      'job_payment_paid'
    )
  ),
  category text not null check (category in ('equipment', 'job')),
  description text not null,
  related_listing_id uuid references public.equipment_listings (listing_id) on delete set null,
  related_job_post_id uuid references public.job_posts (job_post_id) on delete set null,
  related_user_id uuid references public.users_table (id) on delete set null,
  amount numeric,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_log_user_id_created_at
  on public.activity_log (user_id, created_at desc);
create index if not exists idx_activity_log_category
  on public.activity_log (category);

alter table public.activity_log enable row level security;
revoke all on table public.activity_log from anon, authenticated;
grant select on table public.activity_log to authenticated;

drop policy if exists "Users can view their own activity" on public.activity_log;
create policy "Users can view their own activity"
  on public.activity_log
  for select
  to authenticated
  using (auth.uid() = user_id);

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
  if new.related_type is distinct from 'equipment_rental' then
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

revoke all on function public.record_equipment_transaction_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_transaction_activity on public.transactions;
create trigger record_equipment_transaction_activity
  after insert on public.transactions
  for each row
  when (new.related_type = 'equipment_rental')
  execute function public.record_equipment_transaction_activity();

create or replace function public.record_equipment_deposit_refund_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.equipment_requests%rowtype;
  equipment_name text;
begin
  if old.status = 'refunded' or new.status <> 'refunded' then
    return new;
  end if;

  select *
    into request_row
  from public.equipment_requests
  where request_id = new.request_id;

  if not found then
    return new;
  end if;

  select listings.equipment_name
    into equipment_name
  from public.equipment_listings as listings
  where listings.listing_id = request_row.listing_id;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_listing_id, related_user_id, amount
  ) values
    (
      new.renter_id,
      'deposit_refunded',
      'equipment',
      format('Your security deposit for %s was refunded.', coalesce(equipment_name, 'this equipment')),
      request_row.listing_id,
      new.owner_id,
      new.amount
    ),
    (
      new.owner_id,
      'deposit_refunded',
      'equipment',
      format('You refunded the security deposit for %s.', coalesce(equipment_name, 'this equipment')),
      request_row.listing_id,
      new.renter_id,
      new.amount
    );

  return new;
end
$$;

revoke all on function public.record_equipment_deposit_refund_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_deposit_refund_activity on public.equipment_security_deposit_escrow;
create trigger record_equipment_deposit_refund_activity
  after update of status on public.equipment_security_deposit_escrow
  for each row
  when (old.status is distinct from new.status and new.status = 'refunded')
  execute function public.record_equipment_deposit_refund_activity();

create or replace function public.record_equipment_return_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  equipment_name text;
begin
  if old.returned_at is not null or new.returned_at is null then
    return new;
  end if;

  select listings.equipment_name
    into equipment_name
  from public.equipment_listings as listings
  where listings.listing_id = new.listing_id;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_listing_id, related_user_id, created_at
  ) values
    (
      new.requester_id,
      'equipment_returned',
      'equipment',
      format('You returned %s.', coalesce(equipment_name, 'the rented equipment')),
      new.listing_id,
      new.owner_id,
      new.returned_at
    ),
    (
      new.owner_id,
      'equipment_returned',
      'equipment',
      format('%s was returned.', coalesce(equipment_name, 'Your equipment')),
      new.listing_id,
      new.requester_id,
      new.returned_at
    );

  return new;
end
$$;

revoke all on function public.record_equipment_return_activity() from public, anon, authenticated;

drop trigger if exists record_equipment_return_activity on public.equipment_requests;
create trigger record_equipment_return_activity
  after update of returned_at on public.equipment_requests
  for each row
  when (old.returned_at is null and new.returned_at is not null)
  execute function public.record_equipment_return_activity();

create or replace function public.record_job_posted_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_log (
    user_id, activity_type, category, description, related_job_post_id
  ) values (
    new.client_id,
    'job_posted',
    'job',
    format('You posted the job: %s.', new.job_title),
    new.job_post_id
  );

  return new;
end
$$;

revoke all on function public.record_job_posted_activity() from public, anon, authenticated;

drop trigger if exists record_job_posted_activity on public.job_posts;
create trigger record_job_posted_activity
  after insert on public.job_posts
  for each row
  execute function public.record_job_posted_activity();

create or replace function public.record_job_hired_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_job_post_id, related_user_id, amount
  ) values
    (
      new.client_id,
      'talent_hired',
      'job',
      format('You hired talent for %s.', new.job_title),
      new.job_post_id,
      new.worker_id,
      new.agreed_price
    ),
    (
      new.worker_id,
      'talent_hired',
      'job',
      format('You were hired for %s.', new.job_title),
      new.job_post_id,
      new.client_id,
      new.agreed_price
    );

  return new;
end
$$;

revoke all on function public.record_job_hired_activity() from public, anon, authenticated;

drop trigger if exists record_job_hired_activity on public.job_assignments;
create trigger record_job_hired_activity
  after insert on public.job_assignments
  for each row
  execute function public.record_job_hired_activity();

create or replace function public.record_job_payment_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.payment_confirmed_at is not null or new.payment_confirmed_at is null then
    return new;
  end if;

  insert into public.activity_log (
    user_id, activity_type, category, description,
    related_job_post_id, related_user_id, amount, created_at
  ) values
    (
      new.client_id,
      'job_payment_paid',
      'job',
      format('You paid the job payment for %s.', new.job_title),
      new.job_post_id,
      new.worker_id,
      new.agreed_price,
      new.payment_confirmed_at
    ),
    (
      new.worker_id,
      'job_payment_paid',
      'job',
      format('You received payment for %s.', new.job_title),
      new.job_post_id,
      new.client_id,
      new.agreed_price,
      new.payment_confirmed_at
    );

  return new;
end
$$;

revoke all on function public.record_job_payment_activity() from public, anon, authenticated;

drop trigger if exists record_job_payment_activity on public.job_assignments;
create trigger record_job_payment_activity
  after update of payment_confirmed_at on public.job_assignments
  for each row
  when (old.payment_confirmed_at is null and new.payment_confirmed_at is not null)
  execute function public.record_job_payment_activity();
