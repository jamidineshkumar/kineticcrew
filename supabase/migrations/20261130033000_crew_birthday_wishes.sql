create table if not exists public.crew_birthday_wishes (
  id uuid primary key default gen_random_uuid(),
  member_auth_id text not null references public.crew_profiles(auth_id) on delete cascade,
  birthday_year integer not null,
  wish_kind text not null check (wish_kind in ('automatic','manual')),
  announcement_id uuid references public.crew_announcements(id) on delete set null,
  sent_by text,
  created_at timestamptz not null default now(),
  constraint crew_birthday_wishes_once_per_kind unique (member_auth_id,birthday_year,wish_kind)
);

create index if not exists crew_birthday_wishes_created_at_idx
  on public.crew_birthday_wishes (created_at desc);

alter table public.crew_birthday_wishes enable row level security;
revoke all on public.crew_birthday_wishes from anon, authenticated;
grant all on public.crew_birthday_wishes to service_role;

-- 09:00 Asia/Kolkata = 03:30 UTC. Runs daily; the Edge Function is idempotent.
select cron.unschedule(jobid)
from cron.job
where jobname = 'kinetic-crew-birthday-wishes';

select cron.schedule(
  'kinetic-crew-birthday-wishes',
  '30 3 * * *',
  $job$
    select net.http_post(
      url := 'https://lkdfjiweqxshbbcadfna.supabase.co/functions/v1/crew-birthday-wishes',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey',(select decrypted_secret from vault.decrypted_secrets where name='crew_push_publishable_key' limit 1),
        'x-kc-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='crew_push_cron_secret' limit 1)
      ),
      body := jsonb_build_object('action','automatic','triggered_at',now()),
      timeout_milliseconds := 15000
    ) as request_id;
  $job$
);
