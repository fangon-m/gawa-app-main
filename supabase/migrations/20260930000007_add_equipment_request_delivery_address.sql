alter table public.equipment_requests
  add column if not exists delivery_address text;