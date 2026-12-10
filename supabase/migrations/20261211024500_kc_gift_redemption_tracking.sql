-- One permanent tracking link and live fulfilment updates for physical KC gift redemptions.
alter table public.crew_reward_redemptions add column if not exists tracking_token uuid not null default gen_random_uuid();
alter table public.crew_reward_redemptions drop constraint if exists crew_reward_redemptions_status_check;
alter table public.crew_reward_redemptions add constraint crew_reward_redemptions_status_check check(status in ('pending','approved','processing','out_for_delivery','collect_from_admin','rejected','fulfilled'));
create unique index if not exists crew_reward_redemptions_tracking_token_uidx on public.crew_reward_redemptions(tracking_token);
create table if not exists public.crew_reward_redemption_events(id uuid primary key default gen_random_uuid(),redemption_id uuid not null references public.crew_reward_redemptions(id) on delete cascade,status text not null check(status in ('pending','approved','processing','out_for_delivery','collect_from_admin','rejected','fulfilled')),note text not null default '',actor_id text references public.crew_profiles(auth_id),created_at timestamptz not null default now());
create index if not exists crew_reward_redemption_events_redemption_idx on public.crew_reward_redemption_events(redemption_id,created_at);
alter table public.crew_reward_redemption_events enable row level security;
revoke all on public.crew_reward_redemption_events from anon,authenticated;
grant all on public.crew_reward_redemption_events to service_role;
insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id)
select d.id,d.status,case when d.status='pending' then 'Gift redemption request submitted.' when d.status='approved' then 'Gift redemption approved. KC points have been deducted.' when d.status='fulfilled' then 'Gift handover completed.' when d.status='rejected' then 'Gift redemption request rejected.' else 'Gift redemption status recorded.' end,d.reviewed_by
from public.crew_reward_redemptions d join public.crew_reward_catalog r on r.id=d.reward_id and r.reward_type='gift'
where not exists(select 1 from public.crew_reward_redemption_events e where e.redemption_id=d.id);

create or replace function public.crew_reward_redemption_track(p_tracking_token uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare d public.crew_reward_redemptions%rowtype;r public.crew_reward_catalog%rowtype;ev jsonb;
begin
 select * into d from public.crew_reward_redemptions where tracking_token=p_tracking_token;
 if not found then raise exception 'This gift tracking link is invalid or expired.';end if;
 select * into r from public.crew_reward_catalog where id=d.reward_id;
 if r.reward_type<>'gift' then raise exception 'Tracking links are only available for physical gifts.';end if;
 select coalesce(jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at),'[]'::jsonb) into ev from public.crew_reward_redemption_events e where e.redemption_id=d.id;
 return jsonb_build_object('redemption_code','KC-GIFT-'||upper(substr(replace(d.id::text,'-',''),1,10)),'reward_title',r.title,'description',r.description,'image_url',r.image_url,'points_cost',d.points_cost,'status',d.status,'admin_note',d.admin_note,'requested_at',d.requested_at,'updated_at',coalesce(d.fulfilled_at,d.reviewed_at,d.requested_at),'events',ev);
end $$;
revoke all on function public.crew_reward_redemption_track(uuid) from public;
grant execute on function public.crew_reward_redemption_track(uuid) to anon,authenticated;

create or replace function public.crew_reward_review_redemption(p_redemption_id uuid,p_decision text,p_admin_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare u text:=auth.uid()::text;r text;d public.crew_reward_redemptions%rowtype;x public.crew_reward_catalog%rowtype;bal integer;c text;v_status text;v_note text;
begin
 select role into r from public.crew_profiles where auth_id=u and approval_status='approved';
 if coalesce(r,'')<>'super_admin' then raise exception 'Only the Super Admin can review reward redemptions.';end if;
 select * into d from public.crew_reward_redemptions where id=p_redemption_id for update;if not found then raise exception 'Redemption request not found.';end if;
 select * into x from public.crew_reward_catalog where id=d.reward_id;
 if p_decision='rejected' then
  if d.status<>'pending' then raise exception 'Only pending requests can be rejected.';end if;
  update public.crew_reward_redemptions set status='rejected',admin_note=left(coalesce(p_admin_note,''),500),reviewed_at=now(),reviewed_by=u where id=d.id;
  insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id) values(d.id,'rejected',coalesce(nullif(left(trim(p_admin_note),500),''),'Your gift redemption request was declined.'),u);
  return jsonb_build_object('ok',true,'status','rejected','reward_type',x.reward_type);
 elsif p_decision='fulfilled' then
  if d.status<>'collect_from_admin' then raise exception 'Only gifts ready for collection can be marked delivered.';end if;
  update public.crew_reward_redemptions set status='fulfilled',admin_note=left(coalesce(p_admin_note,''),500),fulfilled_at=now() where id=d.id;
  insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id) values(d.id,'fulfilled',coalesce(nullif(left(trim(p_admin_note),500),''),'Gift handed over. Redemption completed.'),u);
  return jsonb_build_object('ok',true,'status','fulfilled','reward_type',x.reward_type);
 elsif p_decision in ('processing','out_for_delivery','collect_from_admin') then
  if x.reward_type<>'gift' then raise exception 'Fulfilment tracking is only for physical gifts.';end if;
  if p_decision='processing' and d.status not in ('approved','processing') then raise exception 'Approve the gift redemption before processing it.';end if;
  if p_decision='processing' and coalesce(trim(p_admin_note),'')='' then raise exception 'Write a processing update before publishing it.';end if;
  if p_decision='out_for_delivery' and d.status<>'processing' then raise exception 'The gift must be processing before it goes out for delivery.';end if;
  if p_decision='collect_from_admin' and d.status<>'out_for_delivery' then raise exception 'Mark the gift out for delivery first.';end if;
  update public.crew_reward_redemptions set status=p_decision,admin_note=case when coalesce(trim(p_admin_note),'')<>'' then left(trim(p_admin_note),500) else admin_note end where id=d.id;
  v_note:=case p_decision when 'processing' then left(trim(p_admin_note),500) when 'out_for_delivery' then 'Gift marked out for delivery.' else 'Your gift is ready to collect from the Kinetic Crew admin.' end;
  insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id) values(d.id,p_decision,v_note,u);
  return jsonb_build_object('ok',true,'status',p_decision,'reward_type',x.reward_type,'message',case when p_decision='processing' then 'Gift processing update published.' else 'Gift status updated.' end,'tracking_token',d.tracking_token);
 elsif p_decision='approved' then
  if d.status<>'pending' then raise exception 'This redemption request has already been reviewed.';end if;
  perform 1 from public.crew_profiles where auth_id=d.user_id for update;
  select * into x from public.crew_reward_catalog where id=d.reward_id for update;if not found or not x.is_active then raise exception 'Reward is no longer active.';end if;
  bal:=public.crew_reward_points_balance(d.user_id);if bal<d.points_cost then raise exception 'Member no longer has enough points.';end if;
  if x.reward_type='gift' then
   if x.quantity_available<=0 then raise exception 'Gift is out of stock.';end if;
   update public.crew_reward_catalog set quantity_available=quantity_available-1,updated_at=now() where id=x.id;
  else
   select voucher_code into c from public.crew_reward_voucher_inventory where reward_id=x.id and status='available' order by created_at limit 1 for update skip locked;
   if c is null then raise exception 'No voucher codes remain for this reward.';end if;
   update public.crew_reward_voucher_inventory set status='issued',redemption_id=d.id where reward_id=x.id and voucher_code=c;
  end if;
  insert into public.crew_reward_points_transactions(user_id,points_delta,transaction_type,redemption_id,reason,actor_id) values(d.user_id,-d.points_cost,'redemption',d.id,'Redeemed: '||x.title,u);
  v_status:=case when x.reward_type='voucher' then 'fulfilled' else 'approved' end;
  update public.crew_reward_redemptions set status=v_status,voucher_code=c,admin_note=left(coalesce(p_admin_note,''),500),reviewed_at=now(),reviewed_by=u,fulfilled_at=case when x.reward_type='voucher' then now() else null end where id=d.id;
  v_note:=case when x.reward_type='voucher' then 'Voucher issued. Your points have been deducted.' else 'Gift redemption approved. Your KC points have been deducted and the gift is being prepared.' end;
  insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id) values(d.id,v_status,v_note,u);
  return jsonb_build_object('ok',true,'status',v_status,'reward_type',x.reward_type,'voucher_code',c,'tracking_token',d.tracking_token);
 else raise exception 'Choose approve, reject, processing, out_for_delivery, collect_from_admin or fulfilled.';end if;
end $$;

create or replace function public.crew_rewards_member_get()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text:=auth.uid()::text;v_role text;v_items jsonb;v_redemptions jsonb;v_balance integer;
begin
 if v_uid is null then raise exception 'Sign in required.';end if;
 select role into v_role from public.crew_profiles where auth_id=v_uid and approval_status='approved';if not found then raise exception 'Approved Kinetic Crew membership required.';end if;
 v_balance:=public.crew_reward_points_balance(v_uid);
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'description',r.description,'reward_type',r.reward_type,'points_cost',r.points_cost,'image_url',r.image_url,'available_quantity',case when r.reward_type='voucher' then (select count(*) from public.crew_reward_voucher_inventory vi where vi.reward_id=r.id and vi.status='available') else r.quantity_available end) order by r.created_at desc),'[]'::jsonb) into v_items from public.crew_reward_catalog r where r.is_active=true;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'tracking_token',d.tracking_token,'reward_title',r.title,'reward_type',r.reward_type,'points_cost',d.points_cost,'status',d.status,'admin_note',d.admin_note,'voucher_code',d.voucher_code,'requested_at',d.requested_at,'reviewed_at',d.reviewed_at,'fulfilled_at',d.fulfilled_at,'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at) from public.crew_reward_redemption_events e where e.redemption_id=d.id),'[]'::jsonb)) order by d.requested_at desc),'[]'::jsonb) into v_redemptions
 from public.crew_reward_redemptions d join public.crew_reward_catalog r on r.id=d.reward_id where d.user_id=v_uid;
 return jsonb_build_object('ok',true,'points_balance',v_balance,'catalog',v_items,'redemptions',v_redemptions);
end $$;

create or replace function public.crew_rewards_admin_get()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text:=auth.uid()::text;v_role text;v_items jsonb;v_redemptions jsonb;
begin
 if v_uid is null then raise exception 'Sign in required.';end if;
 select role into v_role from public.crew_profiles where auth_id=v_uid and approval_status='approved';if coalesce(v_role,'')<>'super_admin' then raise exception 'Only the Super Admin can manage KC Rewards.';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'description',r.description,'reward_type',r.reward_type,'points_cost',r.points_cost,'image_url',r.image_url,'quantity_available',r.quantity_available,'available_vouchers',(select count(*) from public.crew_reward_voucher_inventory vi where vi.reward_id=r.id and vi.status='available'),'available_voucher_codes',(select coalesce(jsonb_agg(vi.voucher_code order by vi.created_at),'[]'::jsonb) from public.crew_reward_voucher_inventory vi where vi.reward_id=r.id and vi.status='available'),'is_active',r.is_active,'created_at',r.created_at) order by r.created_at desc),'[]'::jsonb) into v_items from public.crew_reward_catalog r;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'user_id',d.user_id,'member_name',p.name,'member_username',p.username,'member_email',p.email,'reward_id',d.reward_id,'reward_title',r.title,'reward_type',r.reward_type,'points_cost',d.points_cost,'status',d.status,'delivery_details',d.delivery_details,'admin_note',d.admin_note,'voucher_code',d.voucher_code,'tracking_token',d.tracking_token,'requested_at',d.requested_at,'reviewed_at',d.reviewed_at,'fulfilled_at',d.fulfilled_at,'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at) from public.crew_reward_redemption_events e where e.redemption_id=d.id),'[]'::jsonb)) order by d.requested_at desc),'[]'::jsonb) into v_redemptions
 from public.crew_reward_redemptions d join public.crew_profiles p on p.auth_id=d.user_id join public.crew_reward_catalog r on r.id=d.reward_id;
 return jsonb_build_object('ok',true,'catalog',v_items,'redemptions',v_redemptions);
end $$;
notify pgrst,'reload schema';
