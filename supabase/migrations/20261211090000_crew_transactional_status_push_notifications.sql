create table if not exists public.crew_transactional_push_log (
 event_key text primary key,
 recipient_auth_id text not null references public.crew_profiles(auth_id) on delete cascade,
 entity_type text not null check (entity_type in ('wardrobe_order','reward_gift')),
 entity_id uuid not null,
 status text not null,
 created_at timestamptz not null default now()
);
alter table public.crew_transactional_push_log enable row level security;
revoke all on public.crew_transactional_push_log from public, anon, authenticated;
