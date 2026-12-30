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

-- Confirmed shipments, separate from booking requests. external_id is the ID in the external software.
create table shipments (
  tracking_id text primary key,
  booking_ref text not null unique references bookings (ref),
  external_id text unique,
  status text not null,
  origin text not null,
  destination text not null,
  container text not null,
  created_at timestamptz not null default now()
);
create table tracking_records (
  id bigint generated always as identity primary key,
  tracking_id text not null references shipments (tracking_id) on delete cascade,
  at timestamptz not null,
  location text, vessel text, voyage text, container_number text, eta text,
  source text not null
);
create table shipment_status_history (
  id bigint generated always as identity primary key,
  tracking_id text not null references shipments (tracking_id) on delete cascade,
  at timestamptz not null,
  status text not null,
  external_status text,
  location text not null default '',
  note text not null default '',
  source text not null
);
create index on tracking_records (tracking_id);
create index on shipment_status_history (tracking_id);
alter table shipments enable row level security;
alter table tracking_records enable row level security;
alter table shipment_status_history enable row level security;

-- No public access: only the backend, using the service role key, can read or write.
alter table bookings enable row level security;
alter table booking_events enable row level security;
