alter table public.activity_log
  add column if not exists related_payment_request_id uuid
  references public.job_payment_requests(request_id) on delete set null;

create unique index if not exists idx_activity_log_payment_request_user
  on public.activity_log (related_payment_request_id, user_id)
  where related_payment_request_id is not null;

create or replace function public.record_job_payment_request_activity(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.job_payment_requests%rowtype;
  assignment_row public.job_assignments%rowtype;
  milestone_name text;
  payment_description text;
  payment_method text;
begin
  select payment_request.* into request_row
  from public.job_payment_requests as payment_request
  where payment_request.request_id = p_request_id
    and payment_request.status = 'confirmed';
  if not found then
    raise exception 'Confirmed payment request was not found.';
  end if;

  select job_assignment.* into assignment_row
  from public.job_assignments as job_assignment
  where job_assignment.assignment_id = request_row.assignment_id;
  if not found then
    raise exception 'Job assignment for payment request was not found.';
  end if;

  payment_method := coalesce(nullif(trim(request_row.payment_method_used), ''), 'unspecified payment method');
  if assignment_row.price_type = 'per_milestone' and request_row.milestone_index is not null then
    select proposal.proposal_milestones ->> request_row.milestone_index
    into milestone_name
    from public.job_proposals as proposal
    where proposal.proposal_id = assignment_row.proposal_id;

    payment_description := format(
      'payment for milestone "%s" on %s via %s',
      coalesce(milestone_name, format('Milestone %s', request_row.milestone_index + 1)),
      assignment_row.job_title,
      payment_method
    );
  else
    payment_description := format(
      'payment for %s via %s',
      assignment_row.job_title,
      payment_method
    );
  end if;

  insert into public.activity_log (
    user_id,
    activity_type,
    category,
    description,
    related_job_post_id,
    related_user_id,
    related_payment_request_id,
    amount,
    created_at
  ) values
    (
      assignment_row.client_id,
      'job_payment_paid',
      'job',
      format('You paid %s.', payment_description),
      assignment_row.job_post_id,
      assignment_row.worker_id,
      request_row.request_id,
      -abs(request_row.amount),
      coalesce(request_row.payment_confirmed_at, now())
    ),
    (
      assignment_row.worker_id,
      'job_payment_paid',
      'job',
      format('You received %s.', payment_description),
      assignment_row.job_post_id,
      assignment_row.client_id,
      request_row.request_id,
      abs(request_row.amount),
      coalesce(request_row.payment_confirmed_at, now())
    )
  on conflict do nothing;
end;
$$;

revoke all on function public.record_job_payment_request_activity(uuid) from public, anon, authenticated;

delete from public.activity_log as activity
using public.job_assignments as assignment
where activity.activity_type = 'job_payment_paid'
  and activity.related_payment_request_id is null
  and activity.related_job_post_id = assignment.job_post_id
  and activity.created_at = assignment.payment_confirmed_at
  and activity.user_id in (assignment.client_id, assignment.worker_id)
  and assignment.payment_confirmed_at is not null
  and exists (
    select 1
    from public.job_payment_requests as payment_request
    where payment_request.assignment_id = assignment.assignment_id
      and payment_request.status = 'confirmed'
  );

do $$
declare
  payment_request record;
begin
  for payment_request in
    select request_id
    from public.job_payment_requests
    where status = 'confirmed'
  loop
    perform public.record_job_payment_request_activity(payment_request.request_id);
  end loop;
end;
$$;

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

  if exists (
    select 1
    from public.job_payment_requests as payment_request
    where payment_request.assignment_id = new.assignment_id
      and payment_request.status = 'confirmed'
      and payment_request.payment_confirmed_at = new.payment_confirmed_at
  ) then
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
      -abs(new.agreed_price),
      new.payment_confirmed_at
    ),
    (
      new.worker_id,
      'job_payment_paid',
      'job',
      format('You received payment for %s.', new.job_title),
      new.job_post_id,
      new.client_id,
      abs(new.agreed_price),
      new.payment_confirmed_at
    );

  return new;
end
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

  if payment_is_confirmed then
    perform public.record_job_payment_request_activity(p_request_id);
  end if;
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

  perform public.record_job_payment_request_activity(p_request_id);
end;
$$;
