do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'job_payment_requests'
  ) then
    alter publication supabase_realtime add table public.job_payment_requests;
  end if;
end;
$$;
