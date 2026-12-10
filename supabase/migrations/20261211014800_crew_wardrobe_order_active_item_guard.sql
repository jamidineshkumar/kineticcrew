-- Prevent requests against products that an admin has removed from the active shop.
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
 insert into public.crew_wardrobe_order_events(order_id,status,note,actor_id)
 values(v_order.id,'placed','Order request placed. Awaiting crew admin confirmation.',v_uid);
 return jsonb_build_object('ok',true,'order_id',v_order.id,'order_code',v_order.order_code,'status',v_order.status,'message','Wardrobe order placed. You can track its progress in My Orders.');
end;
$$;

revoke all on function public.crew_wardrobe_order_create(uuid,integer,text,text) from public,anon;
grant execute on function public.crew_wardrobe_order_create(uuid,integer,text,text) to authenticated;
notify pgrst,'reload schema';
