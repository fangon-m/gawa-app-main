do $$
declare
  v_column_name text;
  has_values boolean;
begin
  if to_regclass('public.job_matches') is null then
    raise exception 'Cannot check job_matches timestamp columns: public.job_matches does not exist.';
  end if;

  foreach v_column_name in array array['completed_at', 'confirmed_at'] loop
    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = 'job_matches'
        and c.column_name = v_column_name
    ) then
      execute format(
        'select exists (select 1 from public.job_matches where %I is not null)',
        v_column_name
      ) into has_values;

      if has_values then
        raise exception
          'Cannot drop public.job_matches.%: populated values exist; preserve or migrate them first.',
          v_column_name;
      end if;

      execute format(
        'alter table public.job_matches drop column %I restrict',
        v_column_name
      );
    end if;
  end loop;
end;
$$;
