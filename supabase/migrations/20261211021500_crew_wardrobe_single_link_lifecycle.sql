-- Kinetic Wardrobe: one permanent tracking link and a five-stage fulfilment lifecycle.
alter table public.crew_wardrobe_orders add column if not exists tracking_token uuid not null default gen_random_uuid();
alter table public.crew_wardrobe_orders drop constraint if exists crew_wardrobe_orders_status_check;
alter table public.crew_wardrobe_order_events drop constraint if exists crew_wardrobe_order_events_status_check;
update public.crew_wardrobe_orders set status=case status when 'confirmed' then 'order_confirmed' when 'preparing' then 'processing' when 'ready_for_pickup' then 'collect_from_admin' when 'issued' then 'delivered' else status end where status in ('confirmed','preparing','ready_for_pickup','issued');
update public.crew_wardrobe_order_events set status=case status when 'confirmed' then 'order_confirmed' when 'preparing' then 'processing' when 'ready_for_pickup' then 'collect_from_admin' when 'issued' then 'delivered' else status end where status in ('confirmed','preparing','ready_for_pickup','issued');
alter table public.crew_wardrobe_orders add constraint crew_wardrobe_orders_status_check check(status in ('placed','order_confirmed','payment_confirmed','processing','out_for_delivery','collect_from_admin','delivered','cancelled','returned'));
alter table public.crew_wardrobe_order_events add constraint crew_wardrobe_order_events_status_check check(status in ('placed','order_confirmed','payment_confirmed','processing','out_for_delivery','collect_from_admin','delivered','cancelled','returned'));
create unique index if not exists crew_wardrobe_orders_tracking_token_uidx on public.crew_wardrobe_orders(tracking_token);

create or replace function public.crew_wardrobe_order_create(p_item_id uuid,p_quantity integer,p_size text,p_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_profile public.crew_profiles%rowtype; v_item public.crew_wardrobe_items%rowtype; v_order public.crew_wardrobe_orders%rowtype;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.'; end if;
 v_uid:=auth.uid()::text;
 select * into v_profile from public.crew_profiles where auth_id=v_uid and approval_status='approved';
 if not found then raise exception 'Only approved crew members can place wardrobe orders.'; end if;
 if p_quantity is null or p_quantity<1 or p_quantity>20 then raise exception 'Choose a quantity between 1 and 20.'; end if;
 if p_size not in ('XS','S','M','L','XL','XXL','3XL','Free size') then raise exception 'Choose a valid size.'; end if;
 select * into v_item from public.crew_wardrobe_items where id=p_item_id for update;
 if not found or not v_item.is_active then raise exception 'This wardrobe item is no longer available.'; end if;
 if v_item.stock_total<1 then raise exception 'Ordering is not available for this item yet. Ask an admin to configure stock.'; end if;
 if v_item.stock_available<p_quantity then raise exception 'Only % item(s) are currently available.',v_item.stock_available; end if;
 update public.crew_wardrobe_items set stock_available=stock_available-p_quantity,updated_at=now() where id=p_item_id;
 insert into public.crew_wardrobe_orders(order_code,item_id,member_id,quantity,size,note,status,stock_reserved)
 values('KC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),p_item_id,v_uid,p_quantity,p_size,left(coalesce(p_note,''),500),'placed',true)
 returning * into v_order;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(v_order.id,'placed','Order request received. Awaiting crew confirmation.',v_uid);
 return jsonb_build_object('ok',true,'order_id',v_order.id,'order_code',v_order.order_code,'tracking_token',v_order.tracking_token,'status',v_order.status,'message','Order request placed. Your permanent tracking link will be emailed after order confirmation.');
end;
$$;

create or replace function public.crew_wardrobe_orders_list()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_role text; v_rows jsonb;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.'; end if;
 v_uid:=auth.uid()::text;
 select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role is null then raise exception 'Crew profile not found.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'order_code',o.order_code,'tracking_token',o.tracking_token,'item_id',o.item_id,'item_title',i.title,'category',i.category,'image_url',i.image_url,'quantity',o.quantity,'size',o.size,'note',o.note,'status',o.status,'admin_note',o.admin_note,'member_name',m.name,'member_email',m.email,'created_at',o.created_at,'updated_at',o.updated_at,'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'actor_name',a.name,'created_at',e.created_at) order by e.created_at asc) from public.crew_wardrobe_order_events e left join public.crew_profiles a on a.auth_id=e.actor_id where e.order_id=o.id),'[]'::jsonb)) order by o.created_at desc),'[]'::jsonb)
 into v_rows from public.crew_wardrobe_orders o join public.crew_wardrobe_items i on i.id=o.item_id join public.crew_profiles m on m.auth_id=o.member_id
 where v_role in ('admin','super_admin') or o.member_id=v_uid;
 return v_rows;
end;
$$;

create or replace function public.crew_wardrobe_order_track(p_tracking_token uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_order public.crew_wardrobe_orders%rowtype; v_item public.crew_wardrobe_items%rowtype; v_rows jsonb;
begin
 select * into v_order from public.crew_wardrobe_orders where tracking_token=p_tracking_token;
 if not found then raise exception 'This tracking link is invalid or expired.'; end if;
 select * into v_item from public.crew_wardrobe_items where id=v_order.item_id;
 select coalesce(jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at asc),'[]'::jsonb) into v_rows from public.crew_wardrobe_order_events e where e.order_id=v_order.id;
 return jsonb_build_object('order_code',v_order.order_code,'item_title',v_item.title,'category',v_item.category,'quantity',v_order.quantity,'size',v_order.size,'status',v_order.status,'admin_note',v_order.admin_note,'created_at',v_order.created_at,'updated_at',v_order.updated_at,'events',v_rows);
end;
$$;

create or replace function public.crew_wardrobe_order_update(p_order_id uuid,p_status text,p_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_role text; v_order public.crew_wardrobe_orders%rowtype; v_actor_note text;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.'; end if;
 v_uid:=auth.uid()::text;
 select role into v_role from public.crew_profiles where auth_id=v_uid;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id for update;
 if not found then raise exception 'Order not found.'; end if;
 if v_role not in ('admin','super_admin') then
  if v_order.member_id<>v_uid or v_order.status<>'placed' or p_status<>'cancelled' then raise exception 'You can only cancel your own order while it is awaiting confirmation.'; end if;
 end if;
 if p_status not in ('order_confirmed','payment_confirmed','processing','out_for_delivery','collect_from_admin','delivered','cancelled') then raise exception 'Choose a valid order status.'; end if;
 if p_status='order_confirmed' and v_order.status<>'placed' then raise exception 'Only a new order can be confirmed.'; end if;
 if p_status='payment_confirmed' and v_order.status<>'order_confirmed' then raise exception 'Confirm the order before confirming payment.'; end if;
 if p_status='processing' and v_order.status not in ('payment_confirmed','processing') then raise exception 'Confirm payment before processing the order.'; end if;
 if p_status='processing' and coalesce(trim(p_note),'')='' then raise exception 'Write a processing update before publishing it.'; end if;
 if p_status='out_for_delivery' and v_order.status<>'processing' then raise exception 'The order must be processing before it goes out for delivery.'; end if;
 if p_status='collect_from_admin' and v_order.status<>'out_for_delivery' then raise exception 'Mark the order out for delivery first.'; end if;
 if p_status='delivered' and v_order.status<>'collect_from_admin' then raise exception 'The order must be at the admin collection stage before marking it delivered.'; end if;
 if p_status='cancelled' and v_order.status not in ('placed','order_confirmed','payment_confirmed','processing','out_for_delivery') then raise exception 'This order can no longer be cancelled.'; end if;
 if p_status='cancelled' and v_order.stock_reserved then update public.crew_wardrobe_items set stock_available=least(stock_total,stock_available+v_order.quantity),updated_at=now() where id=v_order.item_id;
 elsif p_status='delivered' and v_order.stock_reserved then insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id) values(v_order.item_id,v_order.member_id,'issue',v_order.quantity,'Wardrobe order '||v_order.order_code,v_uid); end if;
 update public.crew_wardrobe_orders set status=p_status,stock_reserved=case when p_status in ('delivered','cancelled') then false else stock_reserved end,admin_note=case when v_role in ('admin','super_admin') and coalesce(trim(p_note),'')<>'' then left(trim(p_note),500) else admin_note end,updated_at=now() where id=p_order_id;
 v_actor_note:=case p_status when 'order_confirmed' then 'Order confirmation: your wardrobe order is confirmed.' when 'payment_confirmed' then 'Payment confirmation: payment has been verified by the crew team.' when 'processing' then left(trim(p_note),500) when 'out_for_delivery' then 'Order marked out for delivery.' when 'collect_from_admin' then 'Your order is ready to collect from the Kinetic Crew admin.' when 'delivered' then 'Order delivered and handover completed.' when 'cancelled' then 'Order cancelled.'||case when coalesce(trim(p_note),'')<>'' then ' '||left(trim(p_note),350) else '' end else 'Order updated.' end;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,p_status,v_actor_note,v_uid);
 return jsonb_build_object('ok',true,'message',case when p_status='processing' then 'Processing update published.' else 'Order updated: '||replace(p_status,'_',' ') end,'status',p_status);
end;
$$;

revoke all on function public.crew_wardrobe_order_create(uuid,integer,text,text) from public,anon;
revoke all on function public.crew_wardrobe_orders_list() from public,anon;
revoke all on function public.crew_wardrobe_order_update(uuid,text,text) from public,anon;
revoke all on function public.crew_wardrobe_order_track(uuid) from public;
grant execute on function public.crew_wardrobe_order_create(uuid,integer,text,text) to authenticated;
grant execute on function public.crew_wardrobe_orders_list() to authenticated;
grant execute on function public.crew_wardrobe_order_update(uuid,text,text) to authenticated;
grant execute on function public.crew_wardrobe_order_track(uuid) to anon,authenticated;
notify pgrst,'reload schema';
