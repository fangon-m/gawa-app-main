alter table public.users_table
  add column if not exists cancellation_credibility_penalty integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.users_table'::regclass
      and conname = 'users_table_cancellation_credibility_penalty_check'
  ) then
    alter table public.users_table
      add constraint users_table_cancellation_credibility_penalty_check
        check (cancellation_credibility_penalty >= 0);
  end if;
end;
$$;

with ranked_cancellations as (
  select
    worker_id,
    row_number() over (
      partition by worker_id
      order by worker_cancelled_at, assignment_id
    )::integer as cancellation_number
  from public.job_assignments
  where worker_cancelled_at is not null
),
cancellation_totals as (
  select worker_id, sum(5 * cancellation_number)::integer as penalty
  from ranked_cancellations
  group by worker_id
),
review_scores as (
  select reviewee_id, round(avg(rating)::numeric * 20)::integer as score
  from public.reviews
  group by reviewee_id
)
update public.users_table as users
set cancellation_credibility_penalty = coalesce(cancellations.penalty, 0),
    credibility_score = greatest(
      0,
      coalesce(reviews.score, 75) - coalesce(cancellations.penalty, 0)
    )
from public.users_table as all_users
left join cancellation_totals as cancellations
  on cancellations.worker_id = all_users.id
left join review_scores as reviews
  on reviews.reviewee_id = all_users.id
where users.id = all_users.id;

create or replace function public.recalculate_user_credibility_score(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  average_review_score integer;
  cancellation_penalty integer;
begin
  select cancellation_credibility_penalty
  into cancellation_penalty
  from public.users_table
  where id = p_user_id
  for update;

  if not found then
    return;
  end if;

  select round(avg(rating)::numeric * 20)::integer
  into average_review_score
  from public.reviews
  where reviewee_id = p_user_id;

  update public.users_table
  set credibility_score = greatest(
    0,
    coalesce(average_review_score, 75) - cancellation_penalty
  )
  where id = p_user_id;
end;
$$;
revoke all on function public.recalculate_user_credibility_score(uuid)
  from public, anon, authenticated;

create or replace function public.recalculate_credibility_after_review_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recalculate_user_credibility_score(old.reviewee_id);
    return old;
  end if;

  if tg_op = 'UPDATE'
    and old.reviewee_id is distinct from new.reviewee_id then
    perform public.recalculate_user_credibility_score(old.reviewee_id);
  end if;

  perform public.recalculate_user_credibility_score(new.reviewee_id);
  return new;
end;
$$;
revoke all on function public.recalculate_credibility_after_review_change()
  from public, anon, authenticated;

drop trigger if exists recalculate_credibility_after_review_change
  on public.reviews;
create trigger recalculate_credibility_after_review_change
  after insert or update or delete on public.reviews
  for each row
  execute function public.recalculate_credibility_after_review_change();

create or replace function public.reduce_worker_credibility_on_cancellation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_cancellations integer;
  credibility_deduction integer;
  current_cancellation_penalty integer;
  average_review_score integer;
begin
  if auth.uid() = new.worker_id then
    perform 1
    from public.users_table
    where id = new.worker_id
    for update;

    if not found then
      return new;
    end if;

    update public.job_assignments
    set worker_cancelled_at = now()
    where assignment_id = new.assignment_id
      and worker_cancelled_at is null;

    if found then
      select count(*)::integer
      into previous_cancellations
      from public.job_assignments
      where worker_id = new.worker_id
        and worker_cancelled_at is not null
        and assignment_id <> new.assignment_id;

      credibility_deduction := 5 * (previous_cancellations + 1);

      select cancellation_credibility_penalty
      into current_cancellation_penalty
      from public.users_table
      where id = new.worker_id;

      select round(avg(rating)::numeric * 20)::integer
      into average_review_score
      from public.reviews
      where reviewee_id = new.worker_id;

      update public.users_table
      set cancellation_credibility_penalty =
            current_cancellation_penalty + credibility_deduction,
          credibility_score = greatest(
            0,
            coalesce(average_review_score, 75)
              - current_cancellation_penalty
              - credibility_deduction
          )
      where id = new.worker_id;
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.reduce_worker_credibility_on_cancellation()
  from public, anon, authenticated;
