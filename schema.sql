-- Run in Supabase SQL Editor. Storage bucket "tripvista-files" should be created as PRIVATE.
create extension if not exists pgcrypto;

create table if not exists public.tv_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  phone text,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.tv_trips (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  destination text not null,
  summary text,
  description text,
  start_date date,
  end_date date,
  duration text,
  price numeric(12,2) not null default 0,
  seats_total integer not null default 20,
  image_url text,
  gallery jsonb not null default '[]'::jsonb,
  itinerary jsonb not null default '[]'::jsonb,
  inclusions text,
  pickup text,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.tv_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.tv_users(id),
  trip_id uuid not null references public.tv_trips(id),
  travellers integer not null default 1 check (travellers between 1 and 20),
  total_amount numeric(12,2) not null,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','payment_review','confirmed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.tv_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.tv_bookings(id),
  method text not null check (method in ('upi','gateway')),
  transaction_ref text,
  amount numeric(12,2) not null,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.tv_tickets (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.tv_bookings(id),
  file_path text not null,
  file_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.tv_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.tv_users(id),
  name text not null,
  email text not null,
  message text not null,
  reply text,
  created_at timestamptz not null default now()
);

create index if not exists tv_bookings_user_idx on public.tv_bookings(user_id);
create index if not exists tv_bookings_trip_idx on public.tv_bookings(trip_id);
create index if not exists tv_payments_booking_idx on public.tv_payments(booking_id);

-- Keep tables inaccessible from the public client. The server uses the service-role key.
alter table public.tv_users enable row level security;
alter table public.tv_trips enable row level security;
alter table public.tv_bookings enable row level security;
alter table public.tv_payments enable row level security;
alter table public.tv_tickets enable row level security;
alter table public.tv_messages enable row level security;
