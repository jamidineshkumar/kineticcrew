-- Generate the wardrobe handover OTP when an order first moves to Out for Delivery.
-- Members receive it in My Orders; approved admins can verify it to complete handover.
create or replace function public.crew_wardrobe_order_update(p_order_id uuid,p_status text,p_note text default '')
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;v_order public.crew_wardrobe_orders%rowtype;v_actor_note text;v_new_otp boolean:=false;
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
 v_new_otp:=p_status='out_for_delivery' or (p_status='collect_from_admin' and v_order.delivery_otp is null);
 update public.crew_wardrobe_orders set status=p_status,
  stock_reserved=case when p_status='cancelled' then false else stock_reserved end,
  delivery_otp=case when v_new_otp then lpad((floor(random()*1000000))::int::text,6,'0') else delivery_otp end,
  delivery_otp_expires_at=case when v_new_otp then now()+interval '72 hours' else delivery_otp_expires_at end,
  delivery_otp_verified_at=case when v_new_otp then null else delivery_otp_verified_at end,
  admin_note=case when v_role in ('admin','super_admin') and coalesce(trim(p_note),'')<>'' then left(trim(p_note),500) else admin_note end,
  updated_at=now() where id=p_order_id;
 v_actor_note:=case p_status
  when 'order_confirmed' then 'Order confirmation: your wardrobe order is confirmed.'
  when 'payment_confirmed' then 'Payment confirmation: payment has been verified by the crew team.'
  when 'processing' then left(trim(p_note),500)
  when 'out_for_delivery' then 'Your order is out for delivery. Your six-digit collection OTP is available in My Orders. Email and app alerts are being dispatched.'
  when 'collect_from_admin' then 'Your order is ready to collect from the Kinetic Crew admin. Use the OTP already shared in My Orders.'
  when 'cancelled' then 'Order cancelled.'||case when coalesce(trim(p_note),'')<>'' then ' '||left(trim(p_note),350) else '' end
  else 'Order updated.' end;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,p_status,v_actor_note,v_uid);
 return jsonb_build_object('ok',true,'message',case when p_status='processing' then 'Processing update published.' else 'Order updated: '||replace(p_status,'_',' ') end,'status',p_status,'otp_generated',v_new_otp);
end;$$;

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
 if v_order.status not in ('out_for_delivery','collect_from_admin') then raise exception 'Order is not awaiting OTP verification.';end if;
 if v_order.delivery_otp is null or v_order.delivery_otp_expires_at is null or v_order.delivery_otp_expires_at<now() then raise exception 'The delivery OTP has expired. Ask the member to contact an admin.';end if;
 if coalesce(trim(p_otp),'')<>v_order.delivery_otp then raise exception 'Incorrect delivery OTP. Check the code with the member.';end if;
 if v_order.stock_reserved then insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id) values(v_order.item_id,v_order.member_id,'issue',v_order.quantity,'Wardrobe order '||v_order.order_code,v_uid);end if;
 update public.crew_wardrobe_orders set status='delivered',stock_reserved=false,delivery_otp=null,delivery_otp_expires_at=null,delivery_otp_verified_at=now(),updated_at=now() where id=p_order_id;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,'delivered','Delivery OTP verified. Member handover completed.',v_uid);
 return jsonb_build_object('ok',true,'message','Delivery verified. Order marked delivered.','status','delivered');
end;$$;

create or replace function public.crew_wardrobe_order_track(p_tracking_token uuid)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_order public.crew_wardrobe_orders%rowtype;v_item public.crew_wardrobe_items%rowtype;v_rows jsonb;
begin
 select * into v_order from public.crew_wardrobe_orders where tracking_token=p_tracking_token;
 if not found then raise exception 'This tracking link is invalid or expired.';end if;
 select * into v_item from public.crew_wardrobe_items where id=v_order.item_id;
 select coalesce(jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at asc),'[]'::jsonb) into v_rows from public.crew_wardrobe_order_events e where e.order_id=v_order.id;
 return jsonb_build_object('order_code',v_order.order_code,'item_title',v_item.title,'category',v_item.category,'quantity',v_order.quantity,'size',v_order.size,'status',v_order.status,'admin_note',v_order.admin_note,'created_at',v_order.created_at,'updated_at',v_order.updated_at,'delivery_otp',case when v_order.status in ('out_for_delivery','collect_from_admin') then v_order.delivery_otp else null end,'delivery_otp_expires_at',case when v_order.status in ('out_for_delivery','collect_from_admin') then v_order.delivery_otp_expires_at else null end,'events',v_rows);
end;$$;
grant execute on function public.crew_wardrobe_order_update(uuid,text,text) to authenticated;
grant execute on function public.crew_wardrobe_order_verify_delivery_otp(uuid,text) to authenticated;
grant execute on function public.crew_wardrobe_order_track(uuid) to anon,authenticated;
notify pgrst,'reload schema';