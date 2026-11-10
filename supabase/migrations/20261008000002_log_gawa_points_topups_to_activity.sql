alter table public.activity_log
  drop constraint if exists activity_log_activity_type_check,
  drop constraint if exists activity_log_category_check;

alter table public.activity_log
  add constraint activity_log_activity_type_check check (
    activity_type = any (array[
      'deposit_refunded'::text,
      'equipment_returned'::text,
      'equipment_paid'::text,
      'deposit_paid'::text,
      'job_posted'::text,
      'talent_hired'::text,
      'job_payment_paid'::text,
      'points_topped_up'::text
    ])
  ),
  add constraint activity_log_category_check check (
    category = any (array['equipment'::text, 'job'::text, 'wallet'::text])
  );

create or replace function public.record_gawa_points_top_up_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.type <> 'gawa_purchase'
    or new.related_type <> 'gawa_pack'
    or new.status <> 'completed'
  then
    return new;
  end if;

  insert into public.activity_log (
    user_id,
    activity_type,
    category,
    description,
    amount,
    created_at
  ) values (
    new.user_id,
    'points_topped_up',
    'wallet',
    format('You topped up GAWA Points: %s.', new.description),
    new.amount,
    coalesce(new.created_at, now())
  );

  return new;
end
$$;

revoke all on function public.record_gawa_points_top_up_activity() from public, anon, authenticated;

drop trigger if exists record_gawa_points_top_up_activity on public.transactions;
create trigger record_gawa_points_top_up_activity
  after insert on public.transactions
  for each row
  when (
    new.type = 'gawa_purchase'
    and new.related_type = 'gawa_pack'
    and new.status = 'completed'
  )
  execute function public.record_gawa_points_top_up_activity();

insert into public.activity_log (
  user_id,
  activity_type,
  category,
  description,
  amount,
  created_at
)
select
  transaction_row.user_id,
  'points_topped_up',
  'wallet',
  format('You topped up GAWA Points: %s.', transaction_row.description),
  transaction_row.amount,
  transaction_row.created_at
from public.transactions as transaction_row
where transaction_row.type = 'gawa_purchase'
  and transaction_row.related_type = 'gawa_pack'
  and transaction_row.status = 'completed'
  and not exists (
    select 1
    from public.activity_log as activity
    where activity.user_id = transaction_row.user_id
      and activity.activity_type = 'points_topped_up'
      and activity.category = 'wallet'
      and activity.amount = transaction_row.amount
      and activity.created_at = transaction_row.created_at
  );
