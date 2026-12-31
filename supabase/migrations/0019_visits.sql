create table public.visits (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.profiles(id) on delete cascade,
  visit_at timestamptz not null,
  maps_url text check (maps_url ~ '^https://'),
  created_at timestamptz not null default now()
);
create index visits_visit_at_idx on public.visits (visit_at);
create index visits_client_id_idx on public.visits (client_id);
alter table public.visits enable row level security;
