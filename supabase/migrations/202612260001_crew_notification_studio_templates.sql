create table if not exists public.crew_notification_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  title text not null default '',
  audience text not null default 'all' check (audience in ('all','member','admin','super_admin')),
  destination_url text not null default '/?kc_notification_view=notifications',
  blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks) = 'array'),
  created_by text not null default auth.uid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crew_notification_templates enable row level security;
drop policy if exists "Crew admins manage notification templates" on public.crew_notification_templates;
create policy "Crew admins manage notification templates"
on public.crew_notification_templates
for all
to authenticated
using (
  exists (select 1 from public.crew_profiles p
    where p.auth_id = auth.uid()::text and p.role in ('admin','super_admin'))
)
with check (
  exists (select 1 from public.crew_profiles p
    where p.auth_id = auth.uid()::text and p.role in ('admin','super_admin'))
);
grant select, insert, update, delete on public.crew_notification_templates to authenticated;
