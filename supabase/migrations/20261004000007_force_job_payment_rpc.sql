drop function if exists public.send_job_payment(uuid);
drop function if exists public.send_job_payment(uuid, text);

create function public.send_job_payment(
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
        when lower(trim(coalesce(p_payment_method, 'cash'))) = 'cash' then null
        else now()
      end
  where assignment_id = p_assignment_id
    and client_id = auth.uid()
    and payment_requested_at is not null
    and payment_sent_at is null
    and payment_confirmed_at is null
    and status <> 'cancelled';

  if not found then
    raise exception 'Payment cannot be sent for this job yet.';
  end if;
end;
$$;

revoke all on function public.send_job_payment(uuid, text) from public;
grant execute on function public.send_job_payment(uuid, text) to authenticated;
