-- Wardrobe OTP delivery, return/exchange workflow and Super Admin order deletion.
alter table public.crew_wardrobe_orders add column if not exists delivery_otp text, add column if not exists delivery_otp_expires_at timestamptz, add column if not exists delivery_otp_verified_at timestamptz;
create table if not exists public.crew_wardrobe_order_issues (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.crew_wardrobe_orders(id) on delete cascade,
 member_id text not null,
 issue_type text not null check(issue_type in ('return','exchange')),
 reason text not null check(reason in ('wrong_size','damaged','wrong_item','missing_item','quality_issue','other')),
 description text not null default '',
 status text not null default 'submitted' check(status in ('submitted','under_review','more_info_needed','approved','rejected','resolved')),
 admin_note text,resolution text,reviewed_by text,reviewed_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists crew_wardrobe_order_issues_order_idx on public.crew_wardrobe_order_issues(order_id,created_at desc);
alter table public.crew_wardrobe_order_issues enable row level security;
revoke all on public.crew_wardrobe_order_issues from anon,authenticated;

create or replace function public.crew_wardrobe_order_verify_delivery_otp(p_order_id uuid,p_otp text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_order public.crew_wardrobe_orders%rowtype;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role not in ('admin','super_admin') then raise exception 'Only an admin can verify delivery.';end if;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id for update;
 if not found then raise exception 'Order not found.';end if;
 if v_order.status<>'collect_from_admin' then raise exception 'Order is not awaiting collection.';end if;
 if v_order.delivery_otp is null or v_order.delivery_otp_expires_at<now() then raise exception 'The delivery OTP has expired. Ask the member to contact an admin.';end if;
 if coalesce(trim(p_otp),'')<>v_order.delivery_otp then raise exception 'Incorrect delivery OTP. Check the code with the member.';end if;
 if v_order.stock_reserved then insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id) values(v_order.item_id,v_order.member_id,'issue',v_order.quantity,'Wardrobe order '||v_order.order_code,v_uid);end if;
 update public.crew_wardrobe_orders set status='delivered',stock_reserved=false,delivery_otp=null,delivery_otp_expires_at=null,delivery_otp_verified_at=now(),updated_at=now() where id=p_order_id;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,'delivered','Delivery OTP verified. Member handover completed.',v_uid);
 return jsonb_build_object('ok',true,'message','Delivery verified. Order marked delivered.','status','delivered');
end;$$;

create or replace function public.crew_wardrobe_order_delete(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_order public.crew_wardrobe_orders%rowtype;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role<>'super_admin' then raise exception 'Only the Super Admin can permanently delete wardrobe orders.';end if;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id for update;
 if not found then raise exception 'Order not found.';end if;
 if v_order.stock_reserved then update public.crew_wardrobe_items set stock_available=least(stock_total,stock_available+v_order.quantity),updated_at=now() where id=v_order.item_id;end if;
 delete from public.crew_wardrobe_order_events where order_id=p_order_id;
 delete from public.crew_wardrobe_orders where id=p_order_id;
 return jsonb_build_object('ok',true,'message','Order permanently deleted.');
end;$$;

create or replace function public.crew_wardrobe_issue_create(p_order_id uuid,p_issue_type text,p_reason text,p_description text default '')
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_order public.crew_wardrobe_orders%rowtype;v_id uuid;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;
 if p_issue_type not in ('return','exchange') or p_reason not in ('wrong_size','damaged','wrong_item','missing_item','quality_issue','other') then raise exception 'Choose a valid return or exchange reason.';end if;
 if length(trim(coalesce(p_description,'')))<5 then raise exception 'Please describe the issue in at least 5 characters.';end if;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id and member_id=v_uid for update;
 if not found then raise exception 'Your order was not found.';end if;
 if v_order.status<>'delivered' then raise exception 'Return and exchange requests are available after delivery.';end if;
 if exists(select 1 from public.crew_wardrobe_order_issues where order_id=p_order_id and status not in ('rejected','resolved')) then raise exception 'An open issue already exists for this order.';end if;
 insert into public.crew_wardrobe_order_issues(order_id,member_id,issue_type,reason,description) values(p_order_id,v_uid,p_issue_type,p_reason,left(trim(p_description),1000)) returning id into v_id;
 return jsonb_build_object('ok',true,'issue_id',v_id,'message','Your return / exchange request has been submitted.');
end;$$;

create or replace function public.crew_wardrobe_issues_list()
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_rows jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'order_id',x.order_id,'order_code',o.order_code,'member_name',m.name,'member_email',m.email,'item_title',i.title,'issue_type',x.issue_type,'reason',x.reason,'description',x.description,'status',x.status,'admin_note',x.admin_note,'resolution',x.resolution,'created_at',x.created_at) order by x.created_at desc),'[]'::jsonb)
 into v_rows from public.crew_wardrobe_order_issues x join public.crew_wardrobe_orders o on o.id=x.order_id join public.crew_profiles m on m.auth_id=x.member_id join public.crew_wardrobe_items i on i.id=o.item_id
 where v_role in ('admin','super_admin') or x.member_id=v_uid;
 return v_rows;
end;$$;

create or replace function public.crew_wardrobe_issue_review(p_issue_id uuid,p_status text,p_admin_note text default '',p_resolution text default '')
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;
begin
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role not in ('admin','super_admin') then raise exception 'Admin access required.';end if;
 if p_status not in ('under_review','more_info_needed','approved','rejected','resolved') then raise exception 'Invalid issue status.';end if;
 update public.crew_wardrobe_order_issues set status=p_status,admin_note=nullif(left(trim(coalesce(p_admin_note,'')),1000),''),resolution=nullif(left(trim(coalesce(p_resolution,'')),1000),''),reviewed_by=v_uid,reviewed_at=now(),updated_at=now() where id=p_issue_id;
 if not found then raise exception 'Return / exchange request not found.';end if;
 return jsonb_build_object('ok',true,'message','Return / exchange request updated.');
end;$$;

-- Replace the status RPC so direct "delivered" transitions are impossible and an OTP is generated on collection.
create or replace function public.crew_wardrobe_order_update(p_order_id uuid,p_status text,p_note text default '')
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_order public.crew_wardrobe_orders%rowtype;v_actor_note text;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id for update;
 if not found then raise exception 'Order not found.';end if;
 if v_role not in ('admin','super_admin') then
  if v_order.member_id<>v_uid or v_order.status<>'placed' or p_status<>'cancelled' then raise exception 'You can only cancel your own order while it is awaiting confirmation.';end if;
 end if;
 if p_status='delivered' then raise exception 'Delivery requires the member OTP. Use Verify delivery OTP.';end if;
 if p_status not in ('order_confirmed','payment_confirmed','processing','out_for_delivery','collect_from_admin','cancelled') then raise exception 'Choose a valid order status.';end if;
 if p_status='order_confirmed' and v_order.status<>'placed' then raise exception 'Only a new order can be confirmed.';end if;
 if p_status='payment_confirmed' and v_order.status<>'order_confirmed' then raise exception 'Confirm the order before confirming payment.';end if;
 if p_status='processing' and v_order.status not in ('payment_confirmed','processing') then raise exception 'Confirm payment before processing the order.';end if;
 if p_status='processing' and coalesce(trim(p_note),'')='' then raise exception 'Write a processing update before publishing it.';end if;
 if p_status='out_for_delivery' and v_order.status<>'processing' then raise exception 'The order must be processing before it goes out for delivery.';end if;
 if p_status='collect_from_admin' and v_order.status<>'out_for_delivery' then raise exception 'Mark the order out for delivery first.';end if;
 if p_status='cancelled' and v_order.status not in ('placed','order_confirmed','payment_confirmed','processing','out_for_delivery') then raise exception 'This order can no longer be cancelled.';end if;
 if p_status='cancelled' and v_order.stock_reserved then update public.crew_wardrobe_items set stock_available=least(stock_total,stock_available+v_order.quantity),updated_at=now() where id=v_order.item_id;end if;
 update public.crew_wardrobe_orders set status=p_status,stock_reserved=case when p_status='cancelled' then false else stock_reserved end,
 delivery_otp=case when p_status='collect_from_admin' then lpad((floor(random()*1000000))::int::text,6,'0') else delivery_otp end,
 delivery_otp_expires_at=case when p_status='collect_from_admin' then now()+interval '72 hours' else delivery_otp_expires_at end,
 delivery_otp_verified_at=case when p_status='collect_from_admin' then null else delivery_otp_verified_at end,
 admin_note=case when v_role in ('admin','super_admin') and coalesce(trim(p_note),'')<>'' then left(trim(p_note),500) else admin_note end,updated_at=now() where id=p_order_id;
 v_actor_note:=case p_status when 'order_confirmed' then 'Order confirmation: your wardrobe order is confirmed.' when 'payment_confirmed' then 'Payment confirmation: payment has been verified by the crew team.' when 'processing' then left(trim(p_note),500) when 'out_for_delivery' then 'Order marked out for delivery.' when 'collect_from_admin' then 'Your order is ready to collect from the Kinetic Crew admin. Open My Orders in the app to view your delivery OTP.' when 'cancelled' then 'Order cancelled.'||case when coalesce(trim(p_note),'')<>'' then ' '||left(trim(p_note),350) else '' end else 'Order updated.' end;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,p_status,v_actor_note,v_uid);
 return jsonb_build_object('ok',true,'message',case when p_status='processing' then 'Processing update published.' else 'Order updated: '||replace(p_status,'_',' ') end,'status',p_status);
end;$$;

create or replace function public.crew_wardrobe_orders_list()
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_rows jsonb;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role is null then raise exception 'Crew profile not found.';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',o.id,'order_code',o.order_code,'tracking_token',o.tracking_token,'item_id',o.item_id,'item_title',i.title,'category',i.category,'image_url',i.image_url,
 'quantity',o.quantity,'size',o.size,'note',o.note,'status',o.status,'admin_note',o.admin_note,
 'delivery_otp',case when o.member_id=v_uid then o.delivery_otp else null end,'delivery_otp_expires_at',case when o.member_id=v_uid then o.delivery_otp_expires_at else null end,
 'member_name',m.name,'member_email',m.email,'created_at',o.created_at,'updated_at',o.updated_at,
 'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'actor_name',a.name,'created_at',e.created_at) order by e.created_at asc) from public.crew_wardrobe_order_events e left join public.crew_profiles a on a.auth_id=e.actor_id where e.order_id=o.id),'[]'::jsonb),
 'issues',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'issue_type',x.issue_type,'reason',x.reason,'description',x.description,'status',x.status,'admin_note',x.admin_note,'resolution',x.resolution,'created_at',x.created_at) order by x.created_at desc) from public.crew_wardrobe_order_issues x where x.order_id=o.id and (v_role in ('admin','super_admin') or x.member_id=v_uid)),'[]'::jsonb)
 ) order by o.created_at desc),'[]'::jsonb) into v_rows
 from public.crew_wardrobe_orders o join public.crew_wardrobe_items i on i.id=o.item_id join public.crew_profiles m on m.auth_id=o.member_id
 where v_role in ('admin','super_admin') or o.member_id=v_uid;
 return v_rows;
end;$$;

grant execute on function public.crew_wardrobe_order_verify_delivery_otp(uuid,text) to authenticated;
grant execute on function public.crew_wardrobe_order_delete(uuid) to authenticated;
grant execute on function public.crew_wardrobe_issue_create(uuid,text,text,text) to authenticated;
grant execute on function public.crew_wardrobe_issues_list() to authenticated;
grant execute on function public.crew_wardrobe_issue_review(uuid,text,text,text) to authenticated;
