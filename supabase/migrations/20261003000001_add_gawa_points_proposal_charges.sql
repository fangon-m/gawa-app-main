create table if not exists public.gawa_points_wallets (
  user_id uuid primary key references public.users_table(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gawa_points_transactions (
  transaction_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users_table(id) on delete cascade,
  proposal_id uuid null references public.job_proposals(proposal_id) on delete set null,
  transaction_type text not null check (transaction_type in ('credit', 'proposal_charge')),
  amount integer not null check (amount <> 0),
  description text not null,
  created_at timestamptz not null default now(),
  constraint gawa_points_transaction_amount_check check (
    (transaction_type = 'credit' and amount > 0)
    or (transaction_type = 'proposal_charge' and amount < 0)
  )
);

create index if not exists gawa_points_transactions_user_created_idx
  on public.gawa_points_transactions (user_id, created_at desc);

alter table public.gawa_points_wallets enable row level security;
alter table public.gawa_points_transactions enable row level security;

drop policy if exists "Users can view their own GAWA Points wallet" on public.gawa_points_wallets;
create policy "Users can view their own GAWA Points wallet"
  on public.gawa_points_wallets
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can view their own GAWA Points transactions" on public.gawa_points_transactions;
create policy "Users can view their own GAWA Points transactions"
  on public.gawa_points_transactions
  for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.gawa_points_wallets from anon, authenticated;
revoke all on public.gawa_points_transactions from anon, authenticated;
grant select on public.gawa_points_wallets to authenticated;
grant select on public.gawa_points_transactions to authenticated;

drop policy if exists "Users can submit proposals as themselves" on public.job_proposals;

create or replace function public.create_job_proposal_with_points(
  p_job_post_id uuid,
  p_proposal_title text,
  p_proposed_price numeric,
  p_price_type text,
  p_proposal_description text,
  p_supporting_images_url text[] default null
)
returns table (
  proposal_id uuid,
  points_charged integer,
  points_balance integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  post_row public.job_posts%rowtype;
  current_balance integer;
  point_cost integer;
  new_proposal_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in to send a proposal.';
  end if;

  if nullif(btrim(p_proposal_title), '') is null
    or p_proposed_price is null
    or p_proposed_price <= 0
    or p_price_type not in ('per_day', 'per_task')
    or nullif(btrim(p_proposal_description), '') is null then
    raise exception 'Enter a title, valid price, price basis, and description.';
  end if;

  select * into post_row
  from public.job_posts
  where job_post_id = p_job_post_id
  for update;

  if not found or post_row.job_status <> 'open' then
    raise exception 'This job is no longer open.';
  end if;

  if post_row.client_id = current_user_id then
    raise exception 'You cannot propose on your own job post.';
  end if;

  if post_row.budget is null or post_row.budget <= 0 then
    raise exception 'This job does not have a valid budget for calculating GAWA Points.';
  end if;

  if exists (
    select 1
    from public.job_proposals
    where job_post_id = p_job_post_id
      and proposer_id = current_user_id
  ) then
    raise exception 'You have already sent a proposal for this job.';
  end if;

  point_cost := case
    when post_row.budget < 1000 then 1
    when post_row.budget <= 5000 then 2
    when post_row.budget <= 15000 then 3
    when post_row.budget <= 30000 then 4
    else 5
  end;

  insert into public.gawa_points_wallets (user_id, balance)
  values (current_user_id, 0)
  on conflict (user_id) do nothing;

  select balance into current_balance
  from public.gawa_points_wallets
  where user_id = current_user_id
  for update;

  if current_balance < point_cost then
    raise exception 'Not enough GAWA Points. This proposal costs % points; your balance is %.',
      point_cost, current_balance;
  end if;

  insert into public.job_proposals (
    job_post_id,
    proposer_id,
    job_title,
    proposal_title,
    proposed_price,
    price_type,
    proposal_description,
    supporting_images_url
  ) values (
    p_job_post_id,
    current_user_id,
    post_row.job_title,
    btrim(p_proposal_title),
    p_proposed_price,
    p_price_type,
    btrim(p_proposal_description),
    nullif(p_supporting_images_url, '{}'::text[])
  ) returning job_proposals.proposal_id into new_proposal_id;

  update public.gawa_points_wallets
  set balance = balance - point_cost,
      updated_at = now()
  where user_id = current_user_id;

  insert into public.gawa_points_transactions (
    user_id,
    proposal_id,
    transaction_type,
    amount,
    description
  ) values (
    current_user_id,
    new_proposal_id,
    'proposal_charge',
    -point_cost,
    format('Proposal submitted for job: %s', post_row.job_title)
  );

  return query
  select new_proposal_id, point_cost, current_balance - point_cost;
end;
$$;

revoke all on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[]) from public;
grant execute on function public.create_job_proposal_with_points(uuid, text, numeric, text, text, text[]) to authenticated;