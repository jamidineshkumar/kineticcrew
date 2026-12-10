create or replace function public.crew_reward_request_redemption(p_reward_id uuid,p_delivery_details text default '')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_uid text:=auth.uid()::text;v_role text;v_reward public.crew_reward_catalog%rowtype;v_balance integer;v_id uuid;v_available integer;v_token uuid;
begin
 select role into v_role from public.crew_profiles where auth_id=v_uid and approval_status='approved';
 if v_uid is null or not found then raise exception 'Approved Kinetic Crew membership required.';end if;
 select * into v_reward from public.crew_reward_catalog where id=p_reward_id and is_active=true for update;
 if not found then raise exception 'This reward is no longer available.';end if;
 v_balance:=public.crew_reward_points_balance(v_uid);
 if v_balance<v_reward.points_cost then raise exception 'Not enough KC points for this reward.';end if;
 if v_reward.reward_type='voucher' then select count(*) into v_available from public.crew_reward_voucher_inventory where reward_id=v_reward.id and status='available';
 else v_available:=v_reward.quantity_available;end if;
 if v_available<=0 then raise exception 'This reward is currently out of stock.';end if;
 insert into public.crew_reward_redemptions(user_id,reward_id,points_cost,delivery_details)
 values(v_uid,v_reward.id,v_reward.points_cost,left(coalesce(p_delivery_details,''),1000))
 returning id,tracking_token into v_id,v_token;
 insert into public.crew_reward_redemption_events(redemption_id,status,note,actor_id)
 values(v_id,'pending',case when v_reward.reward_type='gift' then 'Gift redemption request submitted. Awaiting Super Admin approval.' else 'Voucher redemption request submitted. Awaiting Super Admin approval.' end,v_uid);
 return jsonb_build_object('ok',true,'redemption_id',v_id,'tracking_token',v_token,'status','pending');
end $$;
notify pgrst,'reload schema';