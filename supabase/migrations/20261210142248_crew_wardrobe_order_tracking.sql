
-- Kinetic Crew wardrobe order requests and ecommerce-style fulfilment tracking.
create table if not exists public.crew_wardrobe_orders (
 id uuid primary key default gen_random_uuid(), order_code text not null unique,
 item_id uuid not null references public.crew_wardrobe_items(id) on delete restrict,
 member_id text not null references public.crew_profiles(auth_id) on delete restrict,
 quantity integer not null check(quantity between 1 and 10000),
 size text not null check(size in ('XS','S','M','L','XL','XXL','3XL','Free size')),
 note text not null default '',
 status text not null default 'placed' check(status in ('placed','confirmed','preparing','ready_for_pickup','issued','cancelled','returned')),
 stock_reserved boolean not null default true, admin_note text not null default '',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists crew_wardrobe_orders_member_created_idx on public.crew_wardrobe_orders(member_id,created_at desc);
create index if not exists crew_wardrobe_orders_status_created_idx on public.crew_wardrobe_orders(status,created_at desc);
create table if not exists public.crew_wardrobe_order_events (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.crew_wardrobe_orders(id) on delete cascade,
 status text not null check(status in ('placed','confirmed','preparing','ready_for_pickup','issued','cancelled','returned')),
 note text not null default '', actor_id text not null references public.crew_profiles(auth_id) on delete restrict,
 created_at timestamptz not null default now()
);
create index if not exists crew_wardrobe_order_events_order_time_idx on public.crew_wardrobe_order_events(order_id,created_at asc);
alter table public.crew_wardrobe_orders enable row level security;
alter table public.crew_wardrobe_order_events enable row level security;
revoke all on public.crew_wardrobe_orders from public,anon,authenticated;
revoke all on public.crew_wardrobe_order_events from public,anon,authenticated;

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
 if not found then raise exception 'This wardrobe item is no longer available.'; end if;
 if v_item.stock_total<1 then raise exception 'Ordering is not available for this item yet. Ask an admin to configure stock.'; end if;
 if v_item.stock_available<p_quantity then raise exception 'Only % item(s) are currently available.',v_item.stock_available; end if;
 update public.crew_wardrobe_items set stock_available=stock_available-p_quantity,updated_at=now() where id=p_item_id;
 insert into public.crew_wardrobe_orders(order_code,item_id,member_id,quantity,size,note,status,stock_reserved)
 values('KC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),p_item_id,v_uid,p_quantity,p_size,left(coalesce(p_note,''),500),'placed',true)
 returning * into v_order;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id)
 values(v_order.id,'placed','Order request placed. Awaiting crew admin confirmation.',v_uid);
 return jsonb_build_object('ok',true,'order_id',v_order.id,'order_code',v_order.order_code,'status',v_order.status,'message','Wardrobe order placed. You can track its progress in My Orders.');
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
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',o.id,'order_code',o.order_code,'item_id',o.item_id,'item_title',i.title,'category',i.category,'image_url',i.image_url,
  'quantity',o.quantity,'size',o.size,'note',o.note,'status',o.status,'admin_note',o.admin_note,
  'member_name',m.name,'member_email',m.email,'created_at',o.created_at,'updated_at',o.updated_at,
  'events',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'note',e.note,'actor_name',a.name,'created_at',e.created_at) order by e.created_at asc)
   from public.crew_wardrobe_order_events e left join public.crew_profiles a on a.auth_id=e.actor_id where e.order_id=o.id),'[]'::jsonb)
 ) order by o.created_at desc),'[]'::jsonb)
 into v_rows from public.crew_wardrobe_orders o
 join public.crew_wardrobe_items i on i.id=o.item_id
 join public.crew_profiles m on m.auth_id=o.member_id
 where v_role in ('admin','super_admin') or o.member_id=v_uid;
 return v_rows;
end;
$$;

create or replace function public.crew_wardrobe_order_update(p_order_id uuid,p_status text,p_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_role text; v_order public.crew_wardrobe_orders%rowtype; v_item public.crew_wardrobe_items%rowtype; v_actor_note text;
begin
 perform public.crew_assert_not_blocked();
 if auth.uid() is null then raise exception 'Sign in required.'; end if;
 v_uid:=auth.uid()::text;
 select role into v_role from public.crew_profiles where auth_id=v_uid;
 select * into v_order from public.crew_wardrobe_orders where id=p_order_id for update;
 if not found then raise exception 'Order not found.'; end if;
 if v_role not in ('admin','super_admin') and (v_order.member_id<>v_uid or v_order.status<>'placed' or p_status<>'cancelled') then
  raise exception 'You can only cancel your own order while it is awaiting confirmation.';
 end if;
 if p_status not in ('confirmed','preparing','ready_for_pickup','issued','cancelled','returned') then raise exception 'Choose a valid order status.'; end if;
 select * into v_item from public.crew_wardrobe_items where id=v_order.item_id for update;
 if p_status='confirmed' and v_order.status<>'placed' then raise exception 'Only newly placed orders can be confirmed.'; end if;
 if p_status='preparing' and v_order.status<>'confirmed' then raise exception 'Confirm the order before preparing it.'; end if;
 if p_status='ready_for_pickup' and v_order.status<>'preparing' then raise exception 'The order must be preparing before it is ready.'; end if;
 if p_status='issued' and v_order.status<>'ready_for_pickup' then raise exception 'Mark the order ready for pickup before issuing it.'; end if;
 if p_status='returned' and v_order.status<>'issued' then raise exception 'Only an issued order can be marked returned.'; end if;
 if p_status='cancelled' and v_order.status not in ('placed','confirmed','preparing','ready_for_pickup') then raise exception 'This order can no longer be cancelled.'; end if;
 if p_status='cancelled' and v_order.stock_reserved then
  update public.crew_wardrobe_items set stock_available=least(stock_total,stock_available+v_order.quantity),updated_at=now() where id=v_order.item_id;
 elsif p_status='issued' then
  insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id)
  values(v_order.item_id,v_order.member_id,'issue',v_order.quantity,'Wardrobe order '||v_order.order_code,v_uid);
 elsif p_status='returned' then
  update public.crew_wardrobe_items set stock_available=least(stock_total,stock_available+v_order.quantity),updated_at=now() where id=v_order.item_id;
  insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id)
  values(v_order.item_id,v_order.member_id,'return',v_order.quantity,'Wardrobe order return '||v_order.order_code,v_uid);
 end if;
 update public.crew_wardrobe_orders set status=p_status,
  stock_reserved=case when p_status in ('issued','cancelled','returned') then false else stock_reserved end,
  admin_note=case when v_role in ('admin','super_admin') and coalesce(trim(p_note),'')<>'' then left(trim(p_note),500) else admin_note end,
  updated_at=now() where id=p_order_id;
 v_actor_note:=case p_status
  when 'confirmed' then 'Order confirmed by the crew team.'
  when 'preparing' then 'Your order is being prepared.'
  when 'ready_for_pickup' then 'Your order is ready for collection.'
  when 'issued' then 'Order handed over to the member.'
  when 'cancelled' then 'Order cancelled.'||case when coalesce(trim(p_note),'')<>'' then ' '||left(trim(p_note),350) else '' end
  when 'returned' then 'Item return recorded by the crew team.'
  else 'Order updated.' end;
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id) values(p_order_id,p_status,v_actor_note,v_uid);
 return jsonb_build_object('ok',true,'message','Order updated to '||replace(p_status,'_',' ')||'.','status',p_status);
end;
$$;

revoke all on function public.crew_wardrobe_order_create(uuid,integer,text,text) from public,anon;
revoke all on function public.crew_wardrobe_orders_list() from public,anon;
revoke all on function public.crew_wardrobe_order_update(uuid,text,text) from public,anon;
grant execute on function public.crew_wardrobe_order_create(uuid,integer,text,text) to authenticated;
grant execute on function public.crew_wardrobe_orders_list() to authenticated;
grant execute on function public.crew_wardrobe_order_update(uuid,text,text) to authenticated;

create or replace function public.crew_wardrobe_move(p_item_id uuid,p_member_email text,p_action text,p_quantity integer,p_note text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text; v_role text; v_item public.crew_wardrobe_items%rowtype; v_member public.crew_profiles%rowtype;
 v_outstanding integer; v_reserved integer; v_available integer;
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
  select coalesce(sum(case when action='issue' then quantity when action='return' then -quantity else 0 end),0)::integer
   into v_outstanding from public.crew_wardrobe_transactions where item_id=p_item_id;
  select coalesce(sum(quantity),0)::integer into v_reserved from public.crew_wardrobe_orders where item_id=p_item_id and stock_reserved=true;
  if p_quantity<v_outstanding+v_reserved then raise exception 'Total stock cannot be lower than issued and reserved quantities.'; end if;
  v_available:=p_quantity-v_outstanding-v_reserved;
  update public.crew_wardrobe_items set stock_total=p_quantity,stock_available=v_available,updated_at=now() where id=p_item_id;
  insert into public.crew_wardrobe_transactions(item_id,member_id,action,quantity,note,actor_id)
   values(p_item_id,v_uid,'stock_adjustment',greatest(1,abs(p_quantity-v_item.stock_total)),left(coalesce(p_note,''),500),v_uid);
  return jsonb_build_object('message','Inventory stock updated.','stock_total',p_quantity,'stock_available',v_available);
 end if;
 if p_action not in ('issue','return') then raise exception 'Choose issue, return or stock adjustment.'; end if;
 select * into v_member from public.crew_profiles where lower(email)=lower(trim(coalesce(p_member_email,''))) and approval_status='approved';
 if not found then raise exception 'Approved crew member not found. Check the email address.'; end if;
 if v_item.stock_total=0 then raise exception 'Set the total stock for this item before issuing or returning it.'; end if;
 if p_action='issue' then
  if v_item.stock_available<p_quantity then raise exception 'Not enough stock available.'; end if;
  v_available:=v_item.stock_available-p_quantity;
 else
  select coalesce(sum(case when action='issue' then quantity when action='return' then -quantity else 0 end),0)::integer
   into v_outstanding from public.crew_wardrobe_transactions where item_id=p_item_id and member_id=v_member.auth_id;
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
revoke all on function public.crew_wardrobe_move(uuid,text,text,integer,text) from public,anon;
grant execute on function public.crew_wardrobe_move(uuid,text,text,integer,text) to authenticated;
notify pgrst,'reload schema';
