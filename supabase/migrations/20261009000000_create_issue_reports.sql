create table if not exists public.issue_reports (
  report_id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users_table(id) on delete cascade,
  target_type text not null check (
    target_type in (
      'profile',
      'job_post',
      'job_proposal',
      'job_match',
      'equipment_listing',
      'equipment_rental',
      'equipment_request'
    )
  ),
  target_id uuid not null,
  issue_type text not null check (length(trim(issue_type)) > 0),
  comment text not null check (length(trim(comment)) > 0),
  attachment_paths text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'under_review', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists issue_reports_reporter_created_at_idx
  on public.issue_reports (reporter_id, created_at desc);

create index if not exists issue_reports_target_idx
  on public.issue_reports (target_type, target_id);

grant insert, select on public.issue_reports to authenticated;
grant all on public.issue_reports to service_role;

alter table public.issue_reports enable row level security;

create policy "Users can submit issue reports as themselves"
  on public.issue_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));

create policy "Users can view their own issue reports"
  on public.issue_reports for select to authenticated
  using (reporter_id = (select auth.uid()));

insert into storage.buckets (id, name, public)
values ('report-attachments', 'report-attachments', false)
on conflict (id) do nothing;

create policy "Users can upload their own report attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'report-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can read their own report attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'report-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete their own report attachments"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'report-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
