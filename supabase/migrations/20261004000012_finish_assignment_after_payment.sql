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
  payment_is_confirmed boolean;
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

  payment_is_confirmed := lower(trim(coalesce(p_payment_method, 'cash'))) <> 'cash';

  update public.job_assignments
  set payment_sent_at = now(),
      payment_method_used = nullif(trim(p_payment_method), ''),
      payment_confirmed_at = case when payment_is_confirmed then now() else null end,
      status = case when payment_is_confirmed then 'completed' else status end
  where assignment_id = p_assignment_id;

  if not found then
    raise exception 'Payment could not be recorded.';
  end if;
end;
$$;

create or replace function public.confirm_job_payment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set payment_confirmed_at = now(),
      status = 'completed'
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and payment_sent_at is not null
    and payment_confirmed_at is null;

  if not found then
    raise exception 'This payment cannot be confirmed yet.';
  end if;
end;
$$;

revoke all on function public.send_job_payment_v2(uuid, text) from public;
grant execute on function public.send_job_payment_v2(uuid, text) to authenticated;
revoke all on function public.confirm_job_payment(uuid) from public;
grant execute on function public.confirm_job_payment(uuid) to authenticated;
