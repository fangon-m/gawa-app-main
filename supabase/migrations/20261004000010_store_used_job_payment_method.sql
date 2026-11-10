alter table public.job_assignments
  add column if not exists payment_method_used text;

create or replace function public.send_job_payment_v2(
  p_assignment_id uuid,
  p_payment_method text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_client_id uuid;
  existing_payment_sent_at timestamptz;
  existing_payment_confirmed_at timestamptz;
begin
  select client_id, payment_sent_at, payment_confirmed_at
  into assignment_client_id, existing_payment_sent_at, existing_payment_confirmed_at
  from public.job_assignments
  where assignment_id = p_assignment_id;

  if assignment_client_id is null then
    raise exception 'Job assignment was not found.';
  end if;

  if assignment_client_id <> auth.uid() then
    raise exception 'You are not allowed to send payment for this job.';
  end if;

  if existing_payment_sent_at is not null or existing_payment_confirmed_at is not null then
    raise exception 'Payment has already been sent for this job.';
  end if;

  update public.job_assignments
  set payment_sent_at = now(),
      payment_method_used = nullif(trim(p_payment_method), ''),
      payment_confirmed_at = case
        when lower(trim(coalesce(p_payment_method, 'cash'))) = 'cash' then null
        else now()
      end
  where assignment_id = p_assignment_id;

  if not found then
    raise exception 'Payment could not be recorded.';
  end if;
end;
$$;

revoke all on function public.send_job_payment_v2(uuid, text) from public;
grant execute on function public.send_job_payment_v2(uuid, text) to authenticated;
