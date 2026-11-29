-- Allow the server-side birthday automation to publish its own system announcements.
-- Keep ordinary announcements restricted to the Super Admin.
CREATE OR REPLACE FUNCTION public.crew_guard_announcement_publisher()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_role text;
  v_request_role text;
begin
  v_request_role := coalesce(current_setting('request.jwt.claim.role', true), '');
  if v_request_role = 'service_role' then
    if coalesce(new.title, '') like 'KC Meet invitation:%' then
      if not exists (
        select 1 from public.crew_profiles
        where auth_id = new.author_id
          and approval_status = 'approved'
          and role in ('admin','super_admin')
      ) then
        raise exception 'KC Meet invitation must be created by an approved Admin or Super Admin.';
      end if;
      return new;
    end if;

    if coalesce(new.title, '') like 'Happy Birthday, %!'
       and coalesce(new.author_id, '') = 'Kinetic Crew' then
      return new;
    end if;

    raise exception 'Service role may only create KC Meet invitation or system birthday announcements.';
  end if;

  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  select role into v_role from public.crew_profiles where auth_id = auth.uid()::text;
  if coalesce(v_role,'') <> 'super_admin' then
    raise exception 'Only the Super Admin can publish crew updates.';
  end if;
  new.author_id := auth.uid()::text;
  return new;
end;
$function$;
