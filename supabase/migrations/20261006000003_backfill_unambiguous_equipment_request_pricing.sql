update public.equipment_requests
set rental_period = 'day'
where rental_period is null
  and total_price is null
  and requested_end_date::date > requested_start_date::date
  and (requested_end_date::date - requested_start_date::date) % 7 <> 0;
