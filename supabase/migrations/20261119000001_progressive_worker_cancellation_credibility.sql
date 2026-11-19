create or replace function public.reduce_worker_credibility_on_cancellation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_cancellations integer;
  credibility_deduction integer;
  current_credibility_score integer;
begin
  if auth.uid() = new.worker_id then
    update public.job_assignments
    set worker_cancelled_at = now()
    where assignment_id = new.assignment_id
      and worker_cancelled_at is null;

    if found then
      select credibility_score into current_credibility_score
      from public.users_table
      where id = new.worker_id
      for update;

      select count(*)::integer into previous_cancellations
      from public.job_assignments
      where worker_id = new.worker_id
        and worker_cancelled_at is not null
        and assignment_id <> new.assignment_id;

      credibility_deduction := case
        when previous_cancellations = 0 then 5
        else 10
      end;

      update public.users_table
      set credibility_score = greatest(0, current_credibility_score - credibility_deduction)
      where id = new.worker_id;
    end if;
  end if;

  return new;
end;
$$;
