-- Assign every room, car and review to the city it belongs to.
--
-- Until now the catalog had no notion of place: there were three rooms and they
-- were Abuja's by implication. Uyo needs the same machinery as Abuja, which
-- means its own rows in the same tables. This adds the column that separates
-- them, backfills everything that already exists as Abuja, and leaves Uyo with
-- no inventory until its prices and photographs are confirmed.
--
-- When Uyo's details arrive, nothing here needs to change: insert rooms and cars
-- with location = 'uyo' and flip `bookable` for that city in src/lib/locations.js.

alter table public.rooms add column if not exists location text not null default 'abuja';
alter table public.cars add column if not exists location text not null default 'abuja';
alter table public.reviews add column if not exists location text;

-- Everything that exists today is the Abuja property.
update public.rooms set location = 'abuja' where location is null or location = '';
update public.cars set location = 'abuja' where location is null or location = '';

-- A check constraint rather than a foreign key: cities live in the front-end
-- config (src/lib/locations.js) because they carry copy, not just a name, and
-- an unknown value should be rejected rather than silently accepted.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_location_check') then
    alter table public.rooms add constraint rooms_location_check check (location in ('abuja', 'uyo'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_location_check') then
    alter table public.cars add constraint cars_location_check check (location in ('abuja', 'uyo'));
  end if;
end $$;

create index if not exists rooms_location_idx on public.rooms(location, display_order);
create index if not exists cars_location_idx on public.cars(location, display_order);

-- Reading a city's catalog is now a filtered read, so the public policies stay
-- exactly as strict as they were: active rows only.
comment on column public.rooms.location is 'City this apartment belongs to: abuja or uyo.';
comment on column public.cars.location is 'City this vehicle belongs to: abuja or uyo.';
comment on column public.reviews.location is 'City the review refers to, when known.';
