-- Use the event's India-local calendar date when grouping approved event setlists.
create or replace function public.kc_music_review_event_request(p_request_id uuid,p_status text)
returns jsonb language plpgsql set search_path=pg_catalog,public
as $$
declare
 v_req public.kc_music_event_requests%rowtype;
 v_event public.crew_events%rowtype;
 v_track public.kc_music_tracks%rowtype;
 v_playlist_id uuid;
 v_event_date date;
 v_uid uuid := auth.uid();
begin
 if v_uid is null or not exists(select 1 from public.crew_profiles p where p.auth_id=v_uid::text and p.role in ('admin','super_admin')) then raise exception 'Admin access required'; end if;
 if p_status not in ('approved','rejected') then raise exception 'Invalid review status'; end if;
 select * into v_req from public.kc_music_event_requests where id=p_request_id for update;
 if not found then raise exception 'Event song request not found'; end if;
 if v_req.status<>'pending' then raise exception 'This request has already been reviewed'; end if;
 select * into v_event from public.crew_events where id=v_req.event_id;
 select * into v_track from public.kc_music_tracks where id=v_req.track_id;
 v_event_date := (v_event.starts_at at time zone 'Asia/Kolkata')::date;
 if p_status='approved' then
  select id into v_playlist_id from public.kc_music_playlists where playlist_type='event' and event_title=v_event.title and event_date=v_event_date order by created_at desc limit 1;
  if v_playlist_id is null then
   insert into public.kc_music_playlists(title,description,playlist_type,event_title,event_date,status,created_by)
   values(v_event.title||' · Event music','Admin-approved songs for this event','event',v_event.title,v_event_date,'published',v_uid)
   returning id into v_playlist_id;
  end if;
  insert into public.kc_music_playlist_tracks(playlist_id,track_id,position)
   select v_playlist_id,v_track.id,coalesce(max(position),-1)+1 from public.kc_music_playlist_tracks where playlist_id=v_playlist_id
   on conflict(playlist_id,track_id) do nothing;
 end if;
 update public.kc_music_event_requests set status=p_status,reviewed_by=v_uid,reviewed_at=now() where id=p_request_id;
 return jsonb_build_object('ok',true,'status',p_status,'playlist_id',v_playlist_id);
end;
$$;
