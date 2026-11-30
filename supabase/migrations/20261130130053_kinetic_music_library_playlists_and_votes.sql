-- Kinetic Music schema and private audio storage, applied as 20261130130053.
create table if not exists public.kc_music_tracks (
 id uuid primary key default gen_random_uuid(), title text not null check(char_length(trim(title)) between 1 and 160),
 artist text not null default '' check(char_length(artist)<=160), genre text not null default '' check(char_length(genre)<=80),
 language text not null default '' check(char_length(language)<=60), bpm integer check(bpm is null or bpm between 1 and 400),
 duration_seconds integer check(duration_seconds is null or duration_seconds between 1 and 86400),
 source_type text not null check(source_type in ('youtube','spotify','upload')), source_url text, audio_path text, artwork_url text,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 submitted_by uuid not null references auth.users(id) on delete cascade, approved_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint kc_music_source_valid check((source_type in ('youtube','spotify') and source_url is not null and audio_path is null) or (source_type='upload' and audio_path is not null and source_url is null))
);
create index if not exists kc_music_tracks_status_created_idx on public.kc_music_tracks(status,created_at desc);
create table if not exists public.kc_music_votes (
 track_id uuid not null references public.kc_music_tracks(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), primary key(track_id,user_id)
);
create table if not exists public.kc_music_playlists (
 id uuid primary key default gen_random_uuid(), title text not null check(char_length(trim(title)) between 1 and 160),
 description text not null default '', playlist_type text not null default 'general' check(playlist_type in ('general','rehearsal','performance','event')),
 event_title text not null default '', event_date date, status text not null default 'draft' check(status in ('draft','published')),
 created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists kc_music_playlists_created_idx on public.kc_music_playlists(created_at desc);
create table if not exists public.kc_music_playlist_tracks (
 playlist_id uuid not null references public.kc_music_playlists(id) on delete cascade,
 track_id uuid not null references public.kc_music_tracks(id) on delete cascade,
 position integer not null default 0 check(position>=0), notes text not null default '', primary key(playlist_id,track_id)
);
alter table public.kc_music_tracks enable row level security;
alter table public.kc_music_votes enable row level security;
alter table public.kc_music_playlists enable row level security;
alter table public.kc_music_playlist_tracks enable row level security;
revoke all on public.kc_music_tracks,public.kc_music_votes,public.kc_music_playlists,public.kc_music_playlist_tracks from anon;
grant select,insert,update,delete on public.kc_music_tracks,public.kc_music_votes,public.kc_music_playlists,public.kc_music_playlist_tracks to authenticated;
create policy "kc music tracks read" on public.kc_music_tracks for select to authenticated using(status='approved' or submitted_by=(select auth.uid()) or exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music tracks submit" on public.kc_music_tracks for insert to authenticated with check(submitted_by=(select auth.uid()) and status in ('pending','approved') and (status='pending' or exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))));
create policy "kc music tracks admin update" on public.kc_music_tracks for update to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))) with check(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music tracks admin delete" on public.kc_music_tracks for delete to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music votes read" on public.kc_music_votes for select to authenticated using(true);
create policy "kc music votes own insert" on public.kc_music_votes for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.kc_music_tracks t where t.id=track_id and t.status='approved'));
create policy "kc music votes own delete" on public.kc_music_votes for delete to authenticated using(user_id=(select auth.uid()));
create policy "kc music playlists read" on public.kc_music_playlists for select to authenticated using(status='published' or created_by=(select auth.uid()) or exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlists admin insert" on public.kc_music_playlists for insert to authenticated with check(created_by=(select auth.uid()) and exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlists admin update" on public.kc_music_playlists for update to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))) with check(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlists admin delete" on public.kc_music_playlists for delete to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlist tracks read" on public.kc_music_playlist_tracks for select to authenticated using(exists(select 1 from public.kc_music_playlists l where l.id=playlist_id));
create policy "kc music playlist tracks admin insert" on public.kc_music_playlist_tracks for insert to authenticated with check(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlist tracks admin update" on public.kc_music_playlist_tracks for update to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))) with check(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music playlist tracks admin delete" on public.kc_music_playlist_tracks for delete to authenticated using(exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('kc-music-audio','kc-music-audio',false,26214400,array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm'])
on conflict(id) do update set public=false,file_size_limit=26214400,allowed_mime_types=excluded.allowed_mime_types;
create policy "kc music audio authenticated read" on storage.objects for select to authenticated using(bucket_id='kc-music-audio');
create policy "kc music audio admin upload" on storage.objects for insert to authenticated with check(bucket_id='kc-music-audio' and exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
create policy "kc music audio admin delete" on storage.objects for delete to authenticated using(bucket_id='kc-music-audio' and exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')));
