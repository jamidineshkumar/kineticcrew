-- Kinetic Crew operations extensions: onboarding, wardrobe inventory,
-- emergency acknowledgement, and protected application-data recovery.
-- This migration extends existing Crew HQ systems; it does not create replacement modules.

-- 1) New-member onboarding checklist, separate from the existing one-time intro flag.
create table if not exists public.crew_onboarding_progress (
  auth_id text primary key references public.crew_profiles(auth_id) on delete cascade,
  checklist jsonb not null default '{"guidelines":false,"notifications":false}'::jsonb,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.crew_onboarding_progress enable row level security;
revoke all on public.crew_onboarding_progress from public, anon, authenticated;
-- Existing accounts are considered onboarded; only members created after rollout see the checklist.
insert into public.crew_onboarding_progress(auth_id, checklist, completed_at)
select p.auth_id, '{"guidelines":true,"notifications":false}'::jsonb, now()
from public.crew_profiles p
on conflict(auth_id) do nothing;

create or replace function public.crew_onboarding_get()
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_profile_complete boolean; v_checklist jsonb; v_completed timestamptz;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select (coalesce(trim(name),'')<>'' and coalesce(trim(username),'')<>'' and date_of_birth is not null and coalesce(trim(registration_number),'')<>'')
    into v_profile_complete from public.crew_profiles where auth_id=v_uid;
  if not found then raise exception 'Crew profile not found.'; end if;
  insert into public.crew_onboarding_progress(auth_id) values(v_uid) on conflict(auth_id) do nothing;
  if v_profile_complete then
    update public.crew_onboarding_progress
      set completed_at=coalesce(completed_at,now()),updated_at=now()
    where auth_id=v_uid and coalesce(checklist->>'guidelines','false')='true';
  end if;
  select checklist,completed_at into v_checklist,v_completed
    from public.crew_onboarding_progress where auth_id=v_uid;
  return jsonb_build_object('completed',v_completed is not null,'completed_at',v_completed,
    'profile_complete',coalesce(v_profile_complete,false),'checklist',coalesce(v_checklist,'{}'::jsonb));
end;
$$;

create or replace function public.crew_onboarding_update(p_key text,p_value boolean)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_profile_complete boolean; v_checklist jsonb; v_completed timestamptz;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  if p_key not in ('guidelines','notifications') then raise exception 'Invalid onboarding checklist item.'; end if;
  select (coalesce(trim(name),'')<>'' and coalesce(trim(username),'')<>'' and date_of_birth is not null and coalesce(trim(registration_number),'')<>'')
    into v_profile_complete from public.crew_profiles where auth_id=v_uid;
  if not found then raise exception 'Crew profile not found.'; end if;
  insert into public.crew_onboarding_progress(auth_id) values(v_uid) on conflict(auth_id) do nothing;
  update public.crew_onboarding_progress
    set checklist=jsonb_set(coalesce(checklist,'{}'::jsonb),array[p_key],to_jsonb(coalesce(p_value,false)),true),
        completed_at=case when p_key='guidelines' and p_value and v_profile_complete then coalesce(completed_at,now()) else completed_at end,
        updated_at=now()
    where auth_id=v_uid
    returning checklist,completed_at into v_checklist,v_completed;
  return jsonb_build_object('completed',v_completed is not null,'completed_at',v_completed,
    'profile_complete',coalesce(v_profile_complete,false),'checklist',v_checklist);
end;
$$;
revoke all on function public.crew_onboarding_get() from public,anon;
revoke all on function public.crew_onboarding_update(text,boolean) from public,anon;
grant execute on function public.crew_onboarding_get() to authenticated;
grant execute on function public.crew_onboarding_update(text,boolean) to authenticated;

-- 2) Extend the existing wardrobe catalogue with stock and issue/return history.
alter table public.crew_wardrobe_items
  add column if not exists stock_total integer not null default 0,
  add column if not exists stock_available integer not null default 0;
alter table public.crew_wardrobe_items drop constraint if exists crew_wardrobe_stock_check;
alter table public.crew_wardrobe_items add constraint crew_wardrobe_stock_check
  check(stock_total>=0 and stock_available>=0 and stock_available<=stock_total);

create table if not exists public.crew_wardrobe_transactions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.crew_wardrobe_items(id) on delete cascade,
  member_id text not null references public.crew_profiles(auth_id) on delete restrict,
  action text not null check(action in ('issue','return','stock_adjustment')),
  quantity integer not null check(quantity>0),
  note text not null default '',
  actor_id text not null references public.crew_profiles(auth_id),
  created_at timestamptz not null default now()
);
create index if not exists crew_wardrobe_transactions_item_time_idx
  on public.crew_wardrobe_transactions(item_id,created_at desc);
create index if not exists crew_wardrobe_transactions_member_idx
  on public.crew_wardrobe_transactions(member_id,created_at desc);
alter table public.crew_wardrobe_transactions enable row level security;
revoke all on public.crew_wardrobe_transactions from public,anon,authenticated;

create or replace function public.crew_wardrobe_move(
  p_item_id uuid,p_member_email text,p_action text,p_quantity integer,p_note text default ''
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_item public.crew_wardrobe_items%rowtype;
  v_member public.crew_profiles%rowtype; v_outstanding integer; v_available integer;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role not in ('admin','super_admin') then raise exception 'Admin access required.'; end if;
  if p_quantity is null or p_quantity<0 or p_quantity>10000 then raise exception 'Enter a valid quantity.'; end if;
  if p_action<>'stock_adjustment' and p_quantity<1 then raise exception 'Enter a quantity greater than zero.'; end if;
  select * into v_item from public.crew_wardrobe_items where id=p_item_id for update;
  if not found then raise exception 'Wardrobe item not found.'; end if;

  if p_action='stock_adjustment' then
    if p_quantity=v_item.stock_total then
      return jsonb_build_object('message','Stock is already set to that quantity.','stock_total',v_item.stock_total,'stock_available',v_item.stock_available);
    end if;
    select coalesce(sum(case when action='issue' then quantity when action='return' then -quantity else 0 end),0)::integer
      into v_outstanding from public.crew_wardrobe_transactions where item_id=p_item_id;
    if p_quantity<v_outstanding then raise exception 'Total stock cannot be lower than the quantity currently issued.'; end if;
    v_available:=p_quantity-v_outstanding;
    update public.crew_wardrobe_items set stock_total=p_quantity,stock_available=v_available,updated_at=now() where id=p_item_id;
    insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id)
      values(p_item_id,v_uid,'stock_adjustment',abs(p_quantity-v_item.stock_total),left(coalesce(p_note,''),500),v_uid);
    return jsonb_build_object('message','Inventory stock updated.','stock_total',p_quantity,'stock_available',v_available);
  end if;

  if p_action not in ('issue','return') then raise exception 'Choose issue, return or stock adjustment.'; end if;
  select * into v_member from public.crew_profiles
    where lower(email)=lower(trim(coalesce(p_member_email,''))) and approval_status='approved';
  if not found then raise exception 'Approved crew member not found. Check the email address.'; end if;
  if v_item.stock_total=0 then raise exception 'Set the total stock for this item before issuing or returning it.'; end if;

  if p_action='issue' then
    if v_item.stock_available<p_quantity then raise exception 'Not enough stock available.'; end if;
    v_available:=v_item.stock_available-p_quantity;
  else
    select coalesce(sum(case when action='issue' then quantity when action='return' then -quantity else 0 end),0)::integer
      into v_outstanding from public.crew_wardrobe_transactions
      where item_id=p_item_id and member_id=v_member.auth_id;
    if p_quantity>v_outstanding then raise exception 'Return quantity exceeds this member''s outstanding issued items.'; end if;
    v_available:=v_item.stock_available+p_quantity;
    if v_available>v_item.stock_total then raise exception 'Returned quantity exceeds total stock.'; end if;
  end if;
  update public.crew_wardrobe_items set stock_available=v_available,updated_at=now() where id=p_item_id;
  insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id)
    values(p_item_id,v_member.auth_id,p_action,p_quantity,left(coalesce(p_note,''),500),v_uid);
  return jsonb_build_object('message',case when p_action='issue' then 'Costume issued to '||v_member.name||'.' else 'Costume return recorded for '||v_member.name||'.' end,
    'member',v_member.name,'stock_total',v_item.stock_total,'stock_available',v_available);
end;
$$;

create or replace function public.crew_wardrobe_history(p_item_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_rows jsonb;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role not in ('admin','super_admin') then raise exception 'Admin access required.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'action',t.action,'quantity',t.quantity,'note',t.note,'created_at',t.created_at,
    'member_name',m.name,'actor_name',a.name
  ) order by t.created_at desc),'[]'::jsonb)
  into v_rows from public.crew_wardrobe_transactions t
  join public.crew_profiles m on m.auth_id=t.member_id
  join public.crew_profiles a on a.auth_id=t.actor_id
  where t.item_id=p_item_id;
  return v_rows;
end;
$$;
revoke all on function public.crew_wardrobe_move(uuid,text,text,integer,text) from public,anon;
revoke all on function public.crew_wardrobe_history(uuid) from public,anon;
grant execute on function public.crew_wardrobe_move(uuid,text,text,integer,text) to authenticated;
grant execute on function public.crew_wardrobe_history(uuid) to authenticated;

-- 3) Emergency alerts remain in the existing crew_announcements feed and use the existing push pipeline.
alter table public.crew_announcements
  add column if not exists is_emergency boolean not null default false,
  add column if not exists priority text not null default 'normal',
  add column if not exists ack_required boolean not null default false;
alter table public.crew_announcements drop constraint if exists crew_announcements_priority_check;
alter table public.crew_announcements add constraint crew_announcements_priority_check
  check(priority in ('normal','urgent','critical'));

create table if not exists public.crew_announcement_acknowledgements (
  announcement_id uuid not null references public.crew_announcements(id) on delete cascade,
  member_id text not null references public.crew_profiles(auth_id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  primary key(announcement_id,member_id)
);
alter table public.crew_announcement_acknowledgements enable row level security;
revoke all on public.crew_announcement_acknowledgements from public,anon,authenticated;
create index if not exists crew_announcement_ack_member_idx
  on public.crew_announcement_acknowledgements(member_id,acknowledged_at desc);

create or replace function public.crew_announcement_publish_emergency(
  p_title text,p_body text,p_audience text default 'all',p_ack_required boolean default true
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_id uuid;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role not in ('admin','super_admin') then raise exception 'Admin access required to publish emergency alerts.'; end if;
  if length(trim(coalesce(p_title,'')))<1 or length(trim(coalesce(p_body,'')))<1 then raise exception 'Emergency headline and message are required.'; end if;
  if p_audience not in ('all','member','admin','super_admin') then raise exception 'Invalid audience.'; end if;
  insert into public.crew_announcements(title,body,audience,author_id,is_emergency,priority,ack_required)
    values(left(trim(p_title),140),left(trim(p_body),5000),p_audience,v_uid,true,'critical',coalesce(p_ack_required,true))
    returning id into v_id;
  return jsonb_build_object('id',v_id,'message','Emergency alert published.');
end;
$$;

create or replace function public.crew_announcement_acknowledge(p_announcement_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_audience text; v_required boolean;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid and approval_status='approved';
  if v_role is null then raise exception 'Approved crew access required.'; end if;
  select audience,ack_required into v_audience,v_required
    from public.crew_announcements where id=p_announcement_id and is_emergency=true;
  if not found then raise exception 'Emergency alert not found.'; end if;
  if not v_required then raise exception 'This alert does not require acknowledgement.'; end if;
  if not (v_audience='all' or v_audience=v_role or (v_role='audition_participant' and v_audience='member')) then
    raise exception 'This alert is not addressed to your account.';
  end if;
  insert into public.crew_announcement_acknowledgements(announcement_id,member_id)
    values(p_announcement_id,v_uid) on conflict(announcement_id,member_id) do nothing;
  return jsonb_build_object('acknowledged',true,'message','Emergency alert acknowledged.');
end;
$$;

create or replace function public.crew_announcement_enrichment()
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_rows jsonb;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role is null then raise exception 'Crew profile not found.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'is_emergency',a.is_emergency,'priority',a.priority,'ack_required',a.ack_required,
    'acknowledged',exists(select 1 from public.crew_announcement_acknowledgements x where x.announcement_id=a.id and x.member_id=v_uid),
    'acknowledged_count',(select count(*)::integer from public.crew_announcement_acknowledgements x where x.announcement_id=a.id),
    'target_count',(select count(*)::integer from public.crew_profiles p where p.approval_status='approved' and
      (a.audience='all' or p.role=a.audience or (p.role='audition_participant' and a.audience='member')))
  ) order by a.created_at desc),'[]'::jsonb)
  into v_rows from public.crew_announcements a
  where a.audience='all' or a.audience=v_role or (v_role='audition_participant' and a.audience='member');
  return v_rows;
end;
$$;
revoke all on function public.crew_announcement_publish_emergency(text,text,text,boolean) from public,anon;
revoke all on function public.crew_announcement_acknowledge(uuid) from public,anon;
revoke all on function public.crew_announcement_enrichment() from public,anon;
grant execute on function public.crew_announcement_publish_emergency(text,text,text,boolean) to authenticated;
grant execute on function public.crew_announcement_acknowledge(uuid) to authenticated;
grant execute on function public.crew_announcement_enrichment() to authenticated;

-- 4) Super Admin-only encrypted-at-client-side application-data backup and missing-record recovery.
-- Excludes Auth credentials, push tokens, PIN hashes, private messages, audition credential hashes and Storage file bytes.
create table if not exists public.crew_backup_history (
  id uuid primary key default gen_random_uuid(),
  action text not null check(action in ('export_created','restore_attempted')),
  actor_id text not null references public.crew_profiles(auth_id),
  table_counts jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.crew_backup_history enable row level security;
revoke all on public.crew_backup_history from public,anon,authenticated;
create index if not exists crew_backup_history_created_idx on public.crew_backup_history(created_at desc);

create or replace function public.crew_backup_export()
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_table text; v_rows jsonb;
  v_tables jsonb:='{}'::jsonb; v_counts jsonb:='{}'::jsonb; v_backup jsonb;
  v_table_names text[]:=array[
    'crew_events','crew_announcements','crew_wardrobe_items','crew_feature_items','crew_social_posts','crew_social_stories',
    'crew_registrations','crew_attendance','crew_event_finalizations','crew_attendance_audit','crew_feature_votes',
    'crew_birthday_wishes','crew_runner_scores','crew_rehearsal_registrations','crew_profile_follows',
    'crew_profile_reminders','crew_social_likes','crew_social_comments','crew_social_story_views',
    'crew_announcement_acknowledgements','crew_wardrobe_transactions','crew_onboarding_progress'
  ];
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role<>'super_admin' then raise exception 'Only the Super Admin can create application backups.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'auth_id',p.auth_id,'email',p.email,'name',p.name,'username',p.username,'bio',p.bio,
    'avatar_url',p.avatar_url,'banner_url',p.banner_url,'date_of_birth',p.date_of_birth,
    'instagram_username',p.instagram_username,'profession',p.profession,'designation',p.designation,
    'registration_number',p.registration_number
  ) order by p.created_at),'[]'::jsonb)
  into v_rows from public.crew_profiles p;
  v_tables:=v_tables||jsonb_build_object('crew_profiles',v_rows);
  v_counts:=v_counts||jsonb_build_object('crew_profiles',jsonb_array_length(v_rows));

  foreach v_table in array v_table_names loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t',v_table) into v_rows;
    v_tables:=v_tables||jsonb_build_object(v_table,v_rows);
    v_counts:=v_counts||jsonb_build_object(v_table,jsonb_array_length(v_rows));
  end loop;

  v_backup:=jsonb_build_object(
    'format','kc-core-v1','generated_at',now(),'project_ref','lkdfjiweqxshbbcadfna',
    'tables',v_tables,
    'included_scope','Crew profiles, events, registrations, attendance, announcements, wardrobe inventory, rehearsal/feature records, birthday records and social feed metadata.',
    'excluded_scope','Supabase Auth credentials, push tokens, PIN/security hashes, private chat messages, audition credential hashes and Storage file bytes.'
  );
  insert into public.crew_backup_history(action,actor_id,table_counts)
    values('export_created',v_uid,v_counts);
  return v_backup;
end;
$$;

create or replace function public.crew_backup_restore(p_backup jsonb)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_table text; v_rows jsonb;
  v_counts jsonb:='{}'::jsonb; v_inserted integer:=0; v_profiles integer:=0;
  v_errors jsonb:='{}'::jsonb;
  v_table_names text[]:=array[
    'crew_events','crew_announcements','crew_wardrobe_items','crew_feature_items','crew_social_posts','crew_social_stories',
    'crew_registrations','crew_attendance','crew_event_finalizations','crew_attendance_audit','crew_feature_votes',
    'crew_birthday_wishes','crew_runner_scores','crew_rehearsal_registrations','crew_profile_follows',
    'crew_profile_reminders','crew_social_likes','crew_social_comments','crew_social_story_views',
    'crew_announcement_acknowledgements','crew_wardrobe_transactions','crew_onboarding_progress'
  ];
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role<>'super_admin' then raise exception 'Only the Super Admin can restore application backups.'; end if;
  if coalesce(p_backup->>'format','')<>'kc-core-v1' or jsonb_typeof(p_backup->'tables')<>'object' then
    raise exception 'This is not a supported Kinetic Crew backup file.';
  end if;
  if coalesce(p_backup->>'project_ref','')<>'lkdfjiweqxshbbcadfna' then
    raise exception 'This backup belongs to a different Kinetic Crew project.';
  end if;
  if pg_column_size(p_backup)>10000000 then
    raise exception 'Backup is too large for an in-app restore. Use the Supabase database restore workflow for larger exports.';
  end if;

  v_rows:=p_backup->'tables'->'crew_profiles';
  if jsonb_typeof(v_rows)='array' then
    insert into public.crew_profiles(
      auth_id,email,name,username,bio,avatar_url,banner_url,date_of_birth,
      instagram_username,profession,designation,registration_number,role,approval_status
    )
    select r.auth_id,r.email,coalesce(r.name,'Crew member'),r.username,coalesce(r.bio,''),
      r.avatar_url,r.banner_url,r.date_of_birth,coalesce(r.instagram_username,''),
      coalesce(r.profession,''),coalesce(r.designation,''),r.registration_number,'member','pending'
    from jsonb_populate_recordset(null::public.crew_profiles,v_rows) r
    where exists(select 1 from auth.users u where u.id::text=r.auth_id)
    on conflict do nothing;
    get diagnostics v_profiles=row_count;
  end if;
  v_counts:=v_counts||jsonb_build_object('crew_profiles',v_profiles);

  foreach v_table in array v_table_names loop
    v_rows:=p_backup->'tables'->v_table;
    if jsonb_typeof(v_rows)<>'array' then
      v_counts:=v_counts||jsonb_build_object(v_table,0);
      continue;
    end if;
    begin
      execute format(
        'insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',
        v_table,v_table
      ) using v_rows;
      get diagnostics v_inserted=row_count;
      v_counts:=v_counts||jsonb_build_object(v_table,v_inserted);
    exception when foreign_key_violation then
      v_errors:=v_errors||jsonb_build_object(v_table,'Skipped because a referenced member or parent record is not present.');
      v_counts:=v_counts||jsonb_build_object(v_table,0);
    end;
  end loop;

  insert into public.crew_backup_history(action,actor_id,table_counts)
    values('restore_attempted',v_uid,v_counts);
  return jsonb_build_object(
    'ok',true,'message','Missing records restored where their parent records still exist. Existing live rows were not overwritten.',
    'restored',v_counts,'skipped',v_errors,
    'limitations','Auth accounts, private messages, push tokens, PIN/security hashes and Storage file bytes are not restored. Profiles restored for existing Auth users are reset to the Member role and pending approval.'
  );
end;
$$;

create or replace function public.crew_backup_history_list()
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,auth
as $$
declare v_uid text; v_role text; v_rows jsonb;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role<>'super_admin' then raise exception 'Only the Super Admin can view backup history.'; end if;
  select coalesce(jsonb_agg(q.row_data order by q.created_at desc),'[]'::jsonb)
    into v_rows
    from (
      select jsonb_build_object('id',h.id,'action',h.action,'table_counts',h.table_counts,
        'created_at',h.created_at,'actor_name',p.name) as row_data,h.created_at
      from public.crew_backup_history h
      join public.crew_profiles p on p.auth_id=h.actor_id
      order by h.created_at desc limit 30
    ) q;
  return v_rows;
end;
$$;
revoke all on function public.crew_backup_export() from public,anon;
revoke all on function public.crew_backup_restore(jsonb) from public,anon;
revoke all on function public.crew_backup_history_list() from public,anon;
grant execute on function public.crew_backup_export() to authenticated;
grant execute on function public.crew_backup_restore(jsonb) to authenticated;
grant execute on function public.crew_backup_history_list() to authenticated;

notify pgrst,'reload schema';
