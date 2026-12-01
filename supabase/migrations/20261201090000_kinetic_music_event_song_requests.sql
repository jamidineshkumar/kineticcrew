-- Admin-approved song requests for individual crew events.
create table if not exists public.kc_music_event_requests (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.crew_events(id) on delete cascade,
 track_id uuid not null references public.kc_music_tracks(id) on delete cascade,
 requested_by uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 unique(event_id,track_id,requested_by)
);
create index if not exists kc_music_event_requests_status_created_idx
 on public.kc_music_event_requests(status,created_at desc);
alter table public.kc_music_event_requests enable row level security;
revoke all on public.kc_music_event_requests from anon;
grant select,insert,update on public.kc_music_event_requests to authenticated;
create policy "kc music event requests read" on public.kc_music_event_requests
 for select to authenticated using (
  requested_by=(select auth.uid()) or exists(
   select 1 from public.crew_profiles p
   where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin')
  )
);
create policy "kc music event requests submit" on public.kc_music_event_requests
 for insert to authenticated with check (
  requested_by=(select auth.uid()) and status='pending'
  and exists(select 1 from public.kc_music_tracks t where t.id=track_id and t.status='approved')
  and exists(select 1 from public.crew_events e where e.id=event_id and e.starts_at>=now())
);
create policy "kc music event requests admin update" on public.kc_music_event_requests
 for update to authenticated using (
  exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))
 ) with check (
  exists(select 1 from public.crew_profiles p where p.auth_id=(select auth.uid())::text and p.role in ('admin','super_admin'))
 );
create or replace function public.kc_music_review_event_request(p_request_id uuid,p_status text)
returns jsonb language plpgsql set search_path=pg_catalog,public
as $$
declare
 v_req public.kc_music_event_requests%rowtype;
 v_event public.crew_events%rowtype;
 v_track public.kc_music_tracks%rowtype;
 v_playlist_id uuid;
 v_uid uuid := auth.uid();
begin
 if v_uid is null or not exists(
  select 1 from public.crew_profiles p
  where p.auth_id=v_uid::text and p.role in ('admin','super_admin')
 ) then raise exception 'Admin access required'; end if;
 if p_status not in ('approved','rejected') then raise exception 'Invalid review status'; end if;
 select * into v_req from public.kc_music_event_requests where id=p_request_id for update;
 if not found then raise exception 'Event song request not found'; end if;
 if v_req.status<>'pending' then raise exception 'This request has already been reviewed'; end if;
 select * into v_event from public.crew_events where id=v_req.event_id;
 select * into v_track from public.kc_music_tracks where id=v_req.track_id;
 if p_status='approved' then
  select id into v_playlist_id from public.kc_music_playlists
   where playlist_type='event' and event_title=v_event.title
    and event_date=(v_event.starts_at at time zone 'UTC')::date
   order by created_at desc limit 1;
  if v_playlist_id is null then
   insert into public.kc_music_playlists(title,description,playlist_type,event_title,event_date,status,created_by)
   values(v_event.title||' · Event music','Admin-approved songs for this event','event',v_event.title,
    (v_event.starts_at at time zone 'UTC')::date,'published',v_uid)
   returning id into v_playlist_id;
  end if;
  insert into public.kc_music_playlist_tracks(playlist_id,track_id,position)
   select v_playlist_id,v_track.id,coalesce(max(position),-1)+1
   from public.kc_music_playlist_tracks where playlist_id=v_playlist_id
   on conflict(playlist_id,track_id) do nothing;
 end if;
 update public.kc_music_event_requests set status=p_status,reviewed_by=v_uid,reviewed_at=now()
  where id=p_request_id;
 return jsonb_build_object('ok',true,'status',p_status,'playlist_id',v_playlist_id);
end;
$$;
revoke all on function public.kc_music_review_event_request(uuid,text) from public,anon;
grant execute on function public.kc_music_review_event_request(uuid,text) to authenticated;
