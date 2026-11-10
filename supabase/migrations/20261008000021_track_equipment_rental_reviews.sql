alter table public.equipment_reviews
  add column if not exists rental_request_id uuid
  references public.equipment_requests(request_id) on delete cascade;

alter table public.reviews
  add column if not exists equipment_rental_request_id uuid
  references public.equipment_requests(request_id) on delete cascade;

alter table public.equipment_reviews
  drop constraint if exists equipment_reviews_listing_reviewer_key;

create unique index if not exists equipment_reviews_listing_reviewer_without_rental_key
  on public.equipment_reviews (listing_id, reviewer_id)
  where rental_request_id is null;

create unique index if not exists equipment_reviews_rental_request_reviewer_key
  on public.equipment_reviews (rental_request_id, reviewer_id)
  where rental_request_id is not null;

create unique index if not exists reviews_equipment_rental_request_reviewer_key
  on public.reviews (equipment_rental_request_id, reviewer_id)
  where equipment_rental_request_id is not null;

drop policy if exists "Users can submit equipment reviews as themselves" on public.equipment_reviews;
create policy "Users can submit equipment reviews as themselves"
  on public.equipment_reviews
  for insert
  to authenticated
  with check (
    reviewer_id = auth.uid()
    and (
      (
        rental_request_id is null
        and exists (
          select 1
          from public.equipment_listings
          where equipment_listings.listing_id = equipment_reviews.listing_id
            and equipment_listings.owner_id <> auth.uid()
        )
      )
      or exists (
        select 1
        from public.equipment_requests as request
        where request.request_id = equipment_reviews.rental_request_id
          and request.listing_id = equipment_reviews.listing_id
          and request.requester_id = auth.uid()
          and request.returned_at is not null
      )
    )
  );

drop policy if exists "Users can submit reviews as themselves" on public.reviews;
create policy "Users can submit reviews as themselves"
  on public.reviews
  for insert
  to authenticated
  with check (
    reviewer_id = auth.uid()
    and reviewee_id <> auth.uid()
    and (
      equipment_rental_request_id is null
      or exists (
        select 1
        from public.equipment_requests as request
        where request.request_id = reviews.equipment_rental_request_id
          and request.returned_at is not null
          and (
            (request.owner_id = auth.uid() and request.requester_id = reviews.reviewee_id)
            or (request.requester_id = auth.uid() and request.owner_id = reviews.reviewee_id)
          )
      )
    )
  );
