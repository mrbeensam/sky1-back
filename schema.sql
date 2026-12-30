-- Run once in the Supabase SQL editor.
create table bookings (
  ref text primary key,
  created_at timestamptz not null default now(),
  status text not null,
  details jsonb not null
);

create table booking_events (
  id bigint generated always as identity primary key,
  ref text not null references bookings (ref) on delete cascade,
  at timestamptz not null default now(),
  status text not null,
  location text not null default '',
  note text not null default ''
);

create index on booking_events (ref);

create table staff_users (
  username text primary key,
  email text not null,
  role text not null check (role in ('admin', 'staff')),
  hash text not null
);
alter table staff_users enable row level security;

-- No public access: only the backend, using the service role key, can read or write.
alter table bookings enable row level security;
alter table booking_events enable row level security;
