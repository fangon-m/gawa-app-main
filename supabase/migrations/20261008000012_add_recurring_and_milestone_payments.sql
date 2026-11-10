create table if not exists public.job_payment_requests (
  request_id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.job_assignments(assignment_id) on delete cascade,
  period_key text not null,
  milestone_index integer,
  amount numeric not null,
  status text not null default 'requested' check (status in ('requested', 'sent', 'confirmed')),
  payment_requested_at timestamptz not null default now(),
  payment_sent_at timestamptz,
  payment_confirmed_at timestamptz,
  payment_method_used text,
  payment_request_message text,
  payment_request_images_url text[],
  unique (assignment_id, period_key)
);

alter table public.job_payment_requests enable row level security;

drop policy if exists "Job payment requests are visible to participants" on public.job_payment_requests;
create policy "Job payment requests are visible to participants"
  on public.job_payment_requests for select
  using (
    exists (
      select 1
      from public.job_assignments assignment
      where assignment.assignment_id = job_payment_requests.assignment_id
        and (assignment.worker_id = auth.uid() or assignment.client_id = auth.uid())
    )
  );

create or replace function public.request_job_payment_for_period(
  p_assignment_id uuid,
  p_milestone_index integer,
  p_message text,
  p_images_url text[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_row public.job_assignments%rowtype;
  request_id uuid;
  period_key_value text;
begin
  if coalesce(array_length(p_images_url, 1), 0) = 0 then
    raise exception 'At least one supporting image is required.';
  end if;

  select *
  into assignment_row
  from public.job_assignments
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and status = 'active'
    and client_check_in_confirmed_at is not null;

  if not found then
    raise exception 'Payment cannot be requested for this job yet.';
  end if;

  if assignment_row.price_type = 'per_milestone' then
    if p_milestone_index is null or p_milestone_index < 0 then
      raise exception 'A milestone must be selected.';
    end if;
    period_key_value := 'milestone:' || p_milestone_index::text;
  elsif assignment_row.price_type = 'per_day' then
    period_key_value := 'day:' || to_char(current_date, 'YYYY-MM-DD');
  elsif assignment_row.price_type = 'per_week' then
    period_key_value := 'week:' || to_char(date_trunc('week', now())::date, 'YYYY-MM-DD');
  elsif assignment_row.price_type = 'per_month' then
    period_key_value := 'month:' || to_char(date_trunc('month', now())::date, 'YYYY-MM-DD');
  else
    period_key_value := 'job';
  end if;

  insert into public.job_payment_requests (
    assignment_id,
    period_key,
    milestone_index,
    amount,
    payment_request_message,
    payment_request_images_url
  )
  values (
    p_assignment_id,
    period_key_value,
    p_milestone_index,
    assignment_row.agreed_price,
    nullif(trim(p_message), ''),
    p_images_url
  )
  returning job_payment_requests.request_id into request_id;

  update public.job_assignments
  set payment_requested_at = coalesce(payment_requested_at, now()),
      payment_request_message = nullif(trim(p_message), ''),
      payment_request_images_url = p_images_url
  where assignment_id = p_assignment_id;

  return request_id;
exception
  when unique_violation then
    raise exception 'Payment has already been requested for this period.';
end;
$$;

create or replace function public.send_job_payment_request(
  p_request_id uuid,
  p_payment_method text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.job_payment_requests%rowtype;
  assignment_row public.job_assignments%rowtype;
  payment_is_confirmed boolean;
  is_final_milestone boolean;
begin
  select payment_request.* into request_row
  from public.job_payment_requests as payment_request
  where payment_request.request_id = p_request_id
  for update;
  if not found then raise exception 'Payment request was not found.'; end if;

  select job_assignment.* into assignment_row
  from public.job_assignments as job_assignment
  where job_assignment.assignment_id = request_row.assignment_id
    and job_assignment.client_id = auth.uid()
  for update;
  if not found then raise exception 'You are not allowed to send this payment.'; end if;
  if request_row.status <> 'requested' then raise exception 'This payment request has already been processed.'; end if;

  payment_is_confirmed := lower(trim(coalesce(p_payment_method, 'cash'))) <> 'cash';
  is_final_milestone := assignment_row.price_type = 'per_milestone'
    and request_row.milestone_index is not null
    and request_row.milestone_index = jsonb_array_length(
      coalesce((select proposal_milestones::jsonb from public.job_proposals where proposal_id = assignment_row.proposal_id), '[]'::jsonb)
    ) - 1;

  update public.job_payment_requests
  set status = case when payment_is_confirmed then 'confirmed' else 'sent' end,
      payment_sent_at = now(),
      payment_confirmed_at = case when payment_is_confirmed then now() else null end,
      payment_method_used = nullif(trim(p_payment_method), '')
  where request_id = p_request_id;

  update public.job_assignments
  set payment_sent_at = case when is_final_milestone or assignment_row.price_type in ('per_task', 'per_project') then now() else payment_sent_at end,
      payment_confirmed_at = case when payment_is_confirmed and (is_final_milestone or assignment_row.price_type in ('per_task', 'per_project')) then now() else payment_confirmed_at end,
      payment_method_used = nullif(trim(p_payment_method), ''),
      status = case when payment_is_confirmed and (is_final_milestone or assignment_row.price_type in ('per_task', 'per_project')) then 'completed' else status end
  where assignment_id = request_row.assignment_id;
end;
$$;

create or replace function public.confirm_job_payment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.job_payment_requests%rowtype;
  assignment_row public.job_assignments%rowtype;
  is_final_milestone boolean;
begin
  select payment_request.* into request_row
  from public.job_payment_requests as payment_request
  where payment_request.request_id = p_request_id
    and payment_request.status = 'sent'
  for update;
  if not found then raise exception 'This payment cannot be confirmed yet.'; end if;

  select job_assignment.* into assignment_row
  from public.job_assignments as job_assignment
  where job_assignment.assignment_id = request_row.assignment_id
    and job_assignment.worker_id = auth.uid()
  for update;
  if not found then raise exception 'You are not allowed to confirm this payment.'; end if;

  is_final_milestone := assignment_row.price_type = 'per_milestone'
    and request_row.milestone_index is not null
    and request_row.milestone_index = jsonb_array_length(
      coalesce((select proposal_milestones::jsonb from public.job_proposals where proposal_id = assignment_row.proposal_id), '[]'::jsonb)
    ) - 1;

  update public.job_payment_requests
  set status = 'confirmed', payment_confirmed_at = now()
  where request_id = p_request_id;

  if is_final_milestone or assignment_row.price_type in ('per_task', 'per_project') then
    update public.job_assignments
    set payment_confirmed_at = now(), status = 'completed'
    where assignment_id = request_row.assignment_id;
  end if;
end;
$$;

grant select on public.job_payment_requests to authenticated;
grant execute on function public.request_job_payment_for_period(uuid, integer, text, text[]) to authenticated;
grant execute on function public.send_job_payment_request(uuid, text) to authenticated;
grant execute on function public.confirm_job_payment_request(uuid) to authenticated;
