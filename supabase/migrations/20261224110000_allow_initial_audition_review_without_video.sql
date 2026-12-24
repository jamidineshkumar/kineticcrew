-- Allow the initial application review to be completed before an audition video exists.
-- Approval at this stage only grants audition-participant access/invitation; it does NOT select a full Crew Member.
create or replace function public.crew_audition_review(p_application_id uuid,p_decision text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public','auth'
as $function$
declare
  v_role text;
  v_row public.crew_audition_applications%rowtype;
  v_admin text;
  v_president text;
  v_status text;
begin
  perform public.crew_assert_not_blocked();
  if auth.uid() is null then raise exception 'Sign in required.'; end if;

  select role into v_role
  from public.crew_profiles
  where auth_id=auth.uid()::text and approval_status='approved';

  if coalesce(v_role,'') not in ('admin','super_admin') then
    raise exception 'Admin access required.';
  end if;

  if lower(trim(coalesce(p_decision,''))) not in ('accept','reject') then
    raise exception 'Choose Accept or Reject.';
  end if;

  select * into v_row
  from public.crew_audition_applications
  where id=p_application_id
  for update;

  if not found then raise exception 'Audition application not found.'; end if;

  -- Applicants can be reviewed while submitted, invited, or awaiting an audition video.
  if v_row.application_status not in ('submitted','audition_invited','credentials_sent','under_review','review_disagreement') then
    raise exception 'This application is not awaiting initial review.';
  end if;

  if v_role='admin' then
    insert into public.crew_audition_review_history(
      application_id,reviewer_auth_id,reviewer_role,previous_decision,new_decision
    ) values(
      v_row.id,auth.uid()::text,'admin',v_row.admin_decision,p_decision
    );

    update public.crew_audition_applications
    set admin_decision=p_decision,
        admin_reviewed_by=auth.uid()::text,
        admin_reviewed_at=now(),
        updated_at=now()
    where id=v_row.id
    returning * into v_row;
  else
    insert into public.crew_audition_review_history(
      application_id,reviewer_auth_id,reviewer_role,previous_decision,new_decision
    ) values(
      v_row.id,auth.uid()::text,'super_admin',v_row.president_decision,p_decision
    );

    update public.crew_audition_applications
    set president_decision=p_decision,
        president_reviewed_by=auth.uid()::text,
        president_reviewed_at=now(),
        updated_at=now()
    where id=v_row.id
    returning * into v_row;
  end if;

  v_admin:=v_row.admin_decision;
  v_president:=v_row.president_decision;

  if v_admin='accept' and v_president='accept' then
    -- Both reviewers approved the application. Keep the applicant in the
    -- audition stage; do not promote them to Member before video review.
    v_status:='audition_invited';
    update public.crew_audition_applications
    set application_status=v_status,updated_at=now()
    where id=v_row.id;
  elsif v_admin='reject' and v_president='reject' then
    v_status:='rejected';
    update public.crew_audition_applications
    set application_status=v_status,updated_at=now()
    where id=v_row.id;
  elsif v_admin is not null and v_president is not null then
    v_status:='review_disagreement';
    update public.crew_audition_applications
    set application_status=v_status,updated_at=now()
    where id=v_row.id;
  else
    v_status:='under_review';
    update public.crew_audition_applications
    set application_status=v_status,updated_at=now()
    where id=v_row.id;
  end if;

  return jsonb_build_object(
    'ok',true,
    'application_status',v_status,
    'auth_id',v_row.auth_id,
    'email',v_row.email,
    'name',v_row.name,
    'video_storage_path',v_row.video_storage_path,
    'message',
      case
        when v_status='audition_invited' then 'Both reviewers approved the application. The applicant can proceed to the audition video stage.'
        when v_status='rejected' then 'Both reviewers rejected the application.'
        when v_status='review_disagreement' then 'Reviewers disagree. The application remains under review.'
        else 'Your independent initial application review has been recorded.'
      end
  );
end;
$function$;

grant execute on function public.crew_audition_review(uuid,text) to authenticated;
