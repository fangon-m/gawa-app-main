do $$
declare
  existing_condition_check text;
begin
  select pg_get_expr(conbin, conrelid)
    into existing_condition_check
  from pg_constraint
  where conrelid = 'public.equipment_listings'::regclass
    and conname = 'equipment_listings_equipment_condition_check';

  if existing_condition_check is null then
    raise exception 'Could not find equipment_listings_equipment_condition_check';
  end if;

  execute 'alter table public.equipment_listings drop constraint equipment_listings_equipment_condition_check';
  execute format(
    'alter table public.equipment_listings add constraint equipment_listings_equipment_condition_check check ((%s) or equipment_condition in (%L, %L, %L, %L))',
    existing_condition_check,
    'Brand New',
    'Like New',
    'Good Condition',
    'Fair Condition'
  );
end
$$;
