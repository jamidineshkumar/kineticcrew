-- Kinetic Wardrobe Razorpay payments.
-- Product prices are stored in paise. Unpriced items keep the existing request-only workflow.
alter table public.crew_wardrobe_items add column if not exists price_paise bigint;
alter table public.crew_wardrobe_items drop constraint if exists crew_wardrobe_items_price_paise_check;
alter table public.crew_wardrobe_items add constraint crew_wardrobe_items_price_paise_check check(price_paise is null or price_paise between 100 and 100000000) not valid;

alter table public.crew_wardrobe_orders
 add column if not exists total_paise bigint,
 add column if not exists payment_status text not null default 'not_required',
 add column if not exists razorpay_order_id text,
 add column if not exists razorpay_payment_id text,
 add column if not exists paid_at timestamptz;
alter table public.crew_wardrobe_orders drop constraint if exists crew_wardrobe_orders_payment_status_check;
alter table public.crew_wardrobe_orders add constraint crew_wardrobe_orders_payment_status_check check(payment_status in ('not_required','pending','paid','failed','refunded')) not valid;
create unique index if not exists crew_wardrobe_orders_razorpay_order_uidx on public.crew_wardrobe_orders(razorpay_order_id) where razorpay_order_id is not null;
create unique index if not exists crew_wardrobe_orders_razorpay_payment_uidx on public.crew_wardrobe_orders(razorpay_payment_id) where razorpay_payment_id is not null;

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
 insert into public.crew_wardrobe_orders(order_code,item_id,member_id,quantity,size,note,status,stock_reserved,total_paise,payment_status)
 values('KC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),p_item_id,v_uid,p_quantity,p_size,left(coalesce(p_note,''),500),'placed',true,
  case when v_item.price_paise is not null then v_item.price_paise*p_quantity else null end,
  case when v_item.price_paise is not null then 'pending' else 'not_required' end)
 returning * into v_order;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(v_order.id,'placed','Order request received. Awaiting crew confirmation.',v_uid);
 return jsonb_build_object('ok',true,'order_id',v_order.id,'order_code',v_order.order_code,'tracking_token',v_order.tracking_token,'status',v_order.status,'total_paise',v_order.total_paise,'payment_status',v_order.payment_status,'message','Order request placed. Your permanent tracking link will be emailed after order confirmation.');
end;
$$;
revoke all on function public.crew_wardrobe_order_create(uuid,integer,text,text) from public,anon;
grant execute on function public.crew_wardrobe_order_create(uuid,integer,text,text) to authenticated;

create or replace function public.crew_wardrobe_orders_list()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_role text; v_rows jsonb;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.'; end if;
 v_uid:=auth.uid()::text;
 select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role is null then raise exception 'Crew profile not found.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',o.id,'order_code',o.order_code,'item_id',o.item_id,'item_title',i.title,'category',i.category,'image_url',i.image_url,
  'quantity',o.quantity,'size',o.size,'note',o.note,'status',o.status,'admin_note',o.admin_note,
  'member_name',m.name,'member_email',m.email,'created_at',o.created_at,'updated_at',o.updated_at,
  'total_paise',o.total_paise,'item_price_paise',i.price_paise,'payment_status',o.payment_status,'paid_at',o.paid_at,
  'delivery_otp',o.delivery_otp,'delivery_otp_expires_at',o.delivery_otp_expires_at,'delivery_otp_verified_at',o.delivery_otp_verified_at,
  'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'actor_name',a.name,'created_at',e.created_at) order by e.created_at asc)
   from public.crew_wardrobe_order_events e left join public.crew_profiles a on a.auth_id=e.actor_id where e.order_id=o.id),'[]'::jsonb),
  'issues',coalesce((select jsonb_agg(to_jsonb(x)) from public.crew_wardrobe_order_issues x where x.order_id=o.id),'[]'::jsonb)
 ) order by o.created_at desc),'[]'::jsonb)
 into v_rows from public.crew_wardrobe_orders o
 join public.crew_wardrobe_items i on i.id=o.item_id
 join public.crew_profiles m on m.auth_id=o.member_id
 where v_role in ('admin','super_admin') or o.member_id=v_uid;
 return v_rows;
end;
$$;
revoke all on function public.crew_wardrobe_orders_list() from public,anon;
grant execute on function public.crew_wardrobe_orders_list() to authenticated;
notify pgrst,'reload schema';
