-- Include the pickup OTP only on the private, unguessable order tracking URL.
create or replace function public.crew_wardrobe_order_track(p_tracking_token uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_order public.crew_wardrobe_orders%rowtype; v_item public.crew_wardrobe_items%rowtype; v_rows jsonb;
begin
 select * into v_order from public.crew_wardrobe_orders where tracking_token=p_tracking_token;
 if not found then raise exception 'This tracking link is invalid or expired.'; end if;
 select * into v_item from public.crew_wardrobe_items where id=v_order.item_id;
 select coalesce(jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'created_at',e.created_at) order by e.created_at asc),'[]'::jsonb)
 into v_rows from public.crew_wardrobe_order_events e where e.order_id=v_order.id;
 return jsonb_build_object(
  'order_code',v_order.order_code,'item_title',v_item.title,'category',v_item.category,
  'quantity',v_order.quantity,'size',v_order.size,'status',v_order.status,
  'admin_note',v_order.admin_note,'created_at',v_order.created_at,'updated_at',v_order.updated_at,
  'delivery_otp',case when v_order.status='collect_from_admin' then v_order.delivery_otp else null end,
  'delivery_otp_expires_at',case when v_order.status='collect_from_admin' then v_order.delivery_otp_expires_at else null end,
  'events',v_rows
 );
end;
$$;
revoke all on function public.crew_wardrobe_order_track(uuid) from public;
grant execute on function public.crew_wardrobe_order_track(uuid) to anon,authenticated;
notify pgrst,'reload schema';