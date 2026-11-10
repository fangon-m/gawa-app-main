create or replace function public.record_gawa_points_top_up_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  pack_points integer;
begin
  if new.type <> 'gawa_purchase'
    or new.related_type <> 'gawa_pack'
    or new.status <> 'completed'
  then
    return new;
  end if;

  select points
    into pack_points
  from public.gawa_points_packs
  where pack_id = new.reference;

  if pack_points is null then
    raise exception 'The GAWA Points pack for this top-up could not be found.';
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
    format('You topped up %s GAWA Points.', pack_points),
    -abs(new.amount),
    coalesce(new.created_at, now())
  );

  return new;
end
$$;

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

update public.activity_log as activity
set description = format('You topped up %s GAWA Points.', pack.points),
    amount = -abs(transaction_row.amount)
from public.transactions as transaction_row
join public.gawa_points_packs as pack
  on pack.pack_id = transaction_row.reference
where activity.user_id = transaction_row.user_id
  and activity.activity_type = 'points_topped_up'
  and activity.category = 'wallet'
  and transaction_row.type = 'gawa_purchase'
  and transaction_row.related_type = 'gawa_pack'
  and transaction_row.status = 'completed'
  and activity.created_at = transaction_row.created_at;
