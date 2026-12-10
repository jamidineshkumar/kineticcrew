create unique index if not exists crew_referrals_referred_email_unique_idx
  on public.crew_referrals (lower(referred_email));

create or replace function public.crew_referral_capture_application()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public','auth'
as $function$
declare
  v_input text := upper(trim(coalesce(new.application_data->>'referralCode','')));
  v_referrer text;
  v_code text;
  v_referrer_email text;
begin
  if v_input='' then return new; end if;
  if v_input !~ '^KC-(?:[A-F0-9]{8}|[A-F0-9]{16})$' then
    raise exception 'The referral code format is invalid. Return to KC Connect and enter a valid code.';
  end if;
  select c.user_id,c.code,p.email into v_referrer,v_code,v_referrer_email
  from public.crew_referral_codes c
  join public.crew_profiles p on p.auth_id=c.user_id
  left join public.crew_referral_code_aliases a on a.user_id=c.user_id and a.alias_code=v_input
  where (c.code=v_input or a.alias_code is not null) and p.approval_status='approved'
  limit 1;
  if v_referrer is null then
    raise exception 'This referral code is not active. Verify it on KC Connect before submitting.';
  end if;
  if lower(v_referrer_email)=lower(new.email) then raise exception 'You cannot use your own referral code.'; end if;
  if exists(select 1 from public.crew_profiles existing where lower(existing.email)=lower(new.email)) then
    raise exception 'Referral codes can only be used by new applicants who are not already Kinetic Crew members.';
  end if;
  if exists(select 1 from public.crew_referrals existing where lower(existing.referred_email)=lower(new.email)) then
    raise exception 'A referral has already been recorded for this applicant email address.';
  end if;
  insert into public.crew_referrals(referrer_id,referral_code,referred_application_id,referred_email,referred_name)
  values(v_referrer,v_code,new.id,lower(new.email),new.name);
  return new;
end
$function$;

revoke all on function public.crew_referral_capture_application() from public,anon,authenticated;
notify pgrst,'reload schema';
