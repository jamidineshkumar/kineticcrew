-- Kinetic Gram Stories + Instants: one ephemeral media pipeline with a strict 24-hour lifetime.
alter table public.crew_social_stories
  add column if not exists content_type text not null default 'story',
  add column if not exists overlay_text text,
  add column if not exists sticker_text text,
  add column if not exists location_text text,
  add column if not exists music_title text,
  add column if not exists music_storage_path text,
  add column if not exists music_mime_type text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.crew_social_stories'::regclass and conname='crew_social_stories_content_type_check') then
    alter table public.crew_social_stories add constraint crew_social_stories_content_type_check check (content_type in ('story','instant'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.crew_social_stories'::regclass and conname='crew_social_stories_overlay_text_length_check') then
    alter table public.crew_social_stories add constraint crew_social_stories_overlay_text_length_check check (overlay_text is null or char_length(overlay_text) <= 140);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.crew_social_stories'::regclass and conname='crew_social_stories_sticker_text_length_check') then
    alter table public.crew_social_stories add constraint crew_social_stories_sticker_text_length_check check (sticker_text is null or char_length(sticker_text) <= 24);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.crew_social_stories'::regclass and conname='crew_social_stories_location_text_length_check') then
    alter table public.crew_social_stories add constraint crew_social_stories_location_text_length_check check (location_text is null or char_length(location_text) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.crew_social_stories'::regclass and conname='crew_social_stories_music_title_length_check') then
    alter table public.crew_social_stories add constraint crew_social_stories_music_title_length_check check (music_title is null or char_length(music_title) <= 100);
  end if;
end $$;

create index if not exists crew_social_stories_active_type_idx on public.crew_social_stories(content_type, expires_at desc, created_at desc);

create or replace function public.crew_social_story_expiry_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.expires_at := new.created_at + interval '24 hours';
  elsif tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
  end if;
  return new;
end;
$$;

drop trigger if exists crew_social_story_expiry_guard_trigger on public.crew_social_stories;
create trigger crew_social_story_expiry_guard_trigger before insert or update on public.crew_social_stories
for each row execute function public.crew_social_story_expiry_guard();

update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct mime_type)
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/x-wav','audio/aac','audio/webm']::text[]) as allowed(mime_type)
)
where id='crew-gram-media';

do $$
begin
  if not exists (select 1 from vault.secrets where name='kinetic_crew_project_url') then
    perform vault.create_secret('https://lkdfjiweqxshbbcadfna.supabase.co','kinetic_crew_project_url');
  end if;
  if not exists (select 1 from vault.secrets where name='kinetic_gram_cleanup_token') then
    perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'kinetic_gram_cleanup_token');
  end if;
end $$;

create or replace function public.crew_validate_gram_cleanup_token(p_token text)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(p_token is not null and p_token <> '' and exists (
    select 1 from vault.decrypted_secrets
    where name='kinetic_gram_cleanup_token' and decrypted_secret=p_token
  ), false);
$$;
revoke all on function public.crew_validate_gram_cleanup_token(text) from public, anon, authenticated;
grant execute on function public.crew_validate_gram_cleanup_token(text) to service_role;

select cron.schedule(
  'kinetic-gram-expired-media-cleanup',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name='kinetic_crew_project_url') || '/functions/v1/cleanup-kinetic-gram-expired',
      headers := jsonb_build_object('Content-Type','application/json','x-gram-cleanup-token',(select decrypted_secret from vault.decrypted_secrets where name='kinetic_gram_cleanup_token')),
      body := '{}'::jsonb,
      timeout_milliseconds := 15000
    );
  $job$
);

notify pgrst, 'reload schema';
