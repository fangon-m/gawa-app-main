alter table public.job_assignments
  add column if not exists payment_method text[] not null default '{}'::text[];

update public.job_assignments assignments
set payment_method = coalesce(posts.payment_method, '{}'::text[])
from public.job_posts posts
where posts.job_post_id = assignments.job_post_id
  and cardinality(assignments.payment_method) = 0;

create or replace function public.copy_job_assignment_payment_method()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if cardinality(new.payment_method) = 0 then
    select coalesce(payment_method, '{}'::text[])
    into new.payment_method
    from public.job_posts
    where job_post_id = new.job_post_id;
  end if;
  return new;
end;
$$;

drop trigger if exists copy_job_assignment_payment_method on public.job_assignments;
create trigger copy_job_assignment_payment_method
  before insert on public.job_assignments
  for each row execute function public.copy_job_assignment_payment_method();

create or replace function public.send_job_payment(
  p_assignment_id uuid,
  p_payment_method text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set payment_sent_at = now(),
      payment_confirmed_at = case
        when lower(trim(p_payment_method)) = 'cash' then null
        else now()
      end
  where assignment_id = p_assignment_id
    and client_id = auth.uid()
    and status = 'active'
    and payment_requested_at is not null
    and payment_sent_at is null
    and payment_confirmed_at is null
    and p_payment_method = any(payment_method);
  if not found then
    raise exception 'Payment cannot be sent for this job yet.';
  end if;
end;
$$;

revoke all on function public.send_job_payment(uuid, text) from public;
grant execute on function public.send_job_payment(uuid, text) to authenticated;
