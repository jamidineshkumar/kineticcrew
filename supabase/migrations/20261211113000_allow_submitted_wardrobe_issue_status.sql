create or replace function public.crew_wardrobe_issue_review(p_issue_id uuid,p_status text,p_admin_note text default '',p_resolution text default '')
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public','auth' as $$
declare v_uid text;v_role text;
begin
 if auth.uid() is null then raise exception 'Sign in required.';end if;
 v_uid:=auth.uid()::text;select role into v_role from public.crew_profiles where auth_id=v_uid;
 if v_role not in ('admin','super_admin') then raise exception 'Admin access required.';end if;
 if p_status not in ('submitted','under_review','more_info_needed','approved','rejected','resolved') then raise exception 'Invalid issue status.';end if;
 update public.crew_wardrobe_order_issues set status=p_status,admin_note=nullif(left(trim(coalesce(p_admin_note,'')),1000),''),resolution=nullif(left(trim(coalesce(p_resolution,'')),1000),''),reviewed_by=v_uid,reviewed_at=now(),updated_at=now() where id=p_issue_id;
 if not found then raise exception 'Return / exchange request not found.';end if;
 return jsonb_build_object('ok',true,'message','Return / exchange request updated.');
end;$$;