-- Kinetic Crew Forms: admin-managed forms and private member submissions.
create table if not exists public.crew_forms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields)='array' and jsonb_array_length(fields) between 1 and 40),
  slug text unique,
  status text not null default 'draft' check (status in ('draft','published','closed')),
  created_by text not null references public.crew_profiles(auth_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crew_forms add column if not exists slug text;
create unique index if not exists crew_forms_slug_uidx on public.crew_forms(slug);
alter table public.crew_forms add column if not exists settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings)='object');
update public.crew_forms set slug=lower(substr(replace(gen_random_uuid()::text,'-',''),1,8)) where slug is null;
create index if not exists crew_forms_status_created_idx on public.crew_forms(status,created_at desc);
create table if not exists public.crew_form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.crew_forms(id) on delete cascade,
  respondent_id text not null references public.crew_profiles(auth_id) on delete cascade,
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers)='object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(form_id,respondent_id)
);
alter table public.crew_form_submissions alter column respondent_id drop not null;
create index if not exists crew_form_submissions_form_created_idx on public.crew_form_submissions(form_id,created_at desc);
alter table public.crew_forms enable row level security;
alter table public.crew_form_submissions enable row level security;
revoke all on public.crew_forms, public.crew_form_submissions from anon, authenticated;

create or replace function public.crew_forms_api(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth,extensions
as $$
declare
  v_uid text; v_role text; v_id uuid; v_form public.crew_forms%rowtype;
  v_fields jsonb; v_answers jsonb; v_field jsonb; v_key text; v_title text;
  v_rows jsonb; v_result jsonb; v_count integer;
begin
  if p_action='public_get' then
    select * into v_form from public.crew_forms where slug=lower(trim(p_payload->>'slug')) and status='published';
    if not found then raise exception 'This form is unavailable or no longer accepting responses.'; end if;
    return jsonb_build_object('id',v_form.id,'slug',v_form.slug,'title',v_form.title,'description',v_form.description,'fields',v_form.fields,'settings',v_form.settings);
  end if;
  if p_action='public_submit' then
    select * into v_form from public.crew_forms where slug=lower(trim(p_payload->>'slug')) and status='published';
    if not found then raise exception 'This form is unavailable or no longer accepting responses.'; end if;
    if nullif(v_form.settings->>'closeDate','') is not null and (v_form.settings->>'closeDate')::timestamptz <= now() then
      raise exception 'This form is closed.';
    end if;
    if coalesce((v_form.settings->>'responseLimit')::integer,0)>0 then
      select count(*) into v_count from public.crew_form_submissions where form_id=v_form.id;
      if v_count >= (v_form.settings->>'responseLimit')::integer then raise exception 'This form has reached its response limit.'; end if;
    end if;
    v_answers:=coalesce(p_payload->'answers','{}'::jsonb);
    if jsonb_typeof(v_answers)<>'object' then raise exception 'Invalid form answers.'; end if;
    for v_field in select value from jsonb_array_elements(v_form.fields) loop
      v_key:=coalesce(v_field->>'id','');
      if coalesce((v_field->>'required')::boolean,false) and (not (v_answers ? v_key) or nullif(trim(v_answers->>v_key),'') is null) then
        raise exception 'Please answer: %',coalesce(v_field->>'label','required question');
      end if;
      if nullif(v_answers->>v_key,'') is not null then
        if v_field->>'type'='email' and (position('@' in v_answers->>v_key)=0 or position('.' in split_part(v_answers->>v_key,'@',2))=0) then
          raise exception 'Enter a valid email address for %',coalesce(v_field->>'label','this question');
        elsif v_field->>'type'='number' and nullif(v_field->>'min','') is not null and (v_answers->>v_key)::numeric < (v_field->>'min')::numeric then
          raise exception '% must be at least %',coalesce(v_field->>'label','This field'),v_field->>'min';
        elsif v_field->>'type'='number' and nullif(v_field->>'max','') is not null and (v_answers->>v_key)::numeric > (v_field->>'max')::numeric then
          raise exception '% must be at most %',coalesce(v_field->>'label','This field'),v_field->>'max';
        elsif v_field->>'type' in ('text','textarea') and nullif(v_field->>'min','') is not null and char_length(v_answers->>v_key) < (v_field->>'min')::int then
          raise exception '% is too short',coalesce(v_field->>'label','This field');
        elsif v_field->>'type' in ('text','textarea') and nullif(v_field->>'max','') is not null and char_length(v_answers->>v_key) > (v_field->>'max')::int then
          raise exception '% is too long',coalesce(v_field->>'label','This field');
        end if;
      end if;
    end loop;
    if coalesce((v_form.settings->>'collectEmail')::boolean,false) and not coalesce(v_answers ? '_respondent_email',false) then raise exception 'Please enter your email address.'; end if;
    insert into public.crew_form_submissions(form_id,respondent_id,answers) values(v_form.id,null,v_answers);
    return jsonb_build_object('message','Your response has been submitted.');
  end if;
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  v_uid:=auth.uid()::text;
  select role into v_role from public.crew_profiles where auth_id=v_uid;
  if v_role is null then raise exception 'Crew profile not found.'; end if;

  if p_action='list' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',f.id,'slug',f.slug,'title',f.title,'description',f.description,'fields',f.fields,
      'status',f.status,'settings',f.settings,'created_at',f.created_at,'updated_at',f.updated_at,
      'submission_count',(select count(*)::int from public.crew_form_submissions s where s.form_id=f.id),
      'submitted_by_me',exists(select 1 from public.crew_form_submissions s where s.form_id=f.id and s.respondent_id=v_uid)
    ) order by f.created_at desc),'[]'::jsonb)
    into v_rows from public.crew_forms f
    where (v_role in ('admin','super_admin') or f.status='published')
    and (v_role in ('admin','super_admin') or f.created_by is not null);
    return jsonb_build_object('forms',v_rows,'can_manage',v_role in ('admin','super_admin'));
  end if;

  if p_action='create' then
    if v_role not in ('admin','super_admin') then raise exception 'Only Admins and Super Admins can create forms.'; end if;
    v_title:=left(trim(coalesce(p_payload->>'title','')),160);
    v_fields:=coalesce(p_payload->'fields','[]'::jsonb);
    if v_title='' then raise exception 'Enter a form title.'; end if;
    if jsonb_typeof(v_fields)<>'array' or jsonb_array_length(v_fields)<1 or jsonb_array_length(v_fields)>40 then raise exception 'Add between 1 and 40 questions.'; end if;
    insert into public.crew_forms(title,description,fields,settings,slug,status,created_by)
    values(v_title,left(coalesce(p_payload->>'description',''),1000),v_fields,coalesce(p_payload->'settings','{}'::jsonb),lower(substr(replace(gen_random_uuid()::text,'-',''),1,8)),'draft',v_uid)
    returning * into v_form;
    return jsonb_build_object('id',v_form.id,'slug',v_form.slug,'message','Form saved as draft.');
  end if;

  if p_action='update' then
    if v_role not in ('admin','super_admin') then raise exception 'Admin access required.'; end if;
    v_id:=(p_payload->>'id')::uuid;
    v_title:=left(trim(coalesce(p_payload->>'title','')),160);
    v_fields:=coalesce(p_payload->'fields','[]'::jsonb);
    if v_title='' then raise exception 'Enter a form title.'; end if;
    if jsonb_typeof(v_fields)<>'array' or jsonb_array_length(v_fields)<1 or jsonb_array_length(v_fields)>40 then raise exception 'Add between 1 and 40 questions.'; end if;
    update public.crew_forms set title=v_title,description=left(coalesce(p_payload->>'description',''),1000),fields=v_fields,settings=coalesce(p_payload->'settings',settings),updated_at=now()
    where id=v_id and status='draft' returning * into v_form;
    if not found then raise exception 'Only existing draft forms can be edited.'; end if;
    return jsonb_build_object('id',v_form.id,'message','Form updated.');
  end if;

  if p_action in ('publish','close','delete') then
    if v_role not in ('admin','super_admin') then raise exception 'Admin access required.'; end if;
    v_id:=(p_payload->>'id')::uuid;
    if p_action='delete' then
      delete from public.crew_forms where id=v_id;
      if not found then raise exception 'Form not found.'; end if;
      return jsonb_build_object('message','Form deleted.');
    end if;
    update public.crew_forms set status=case when p_action='publish' then 'published' else 'closed' end,updated_at=now()
    where id=v_id returning * into v_form;
    if not found then raise exception 'Form not found.'; end if;
    return jsonb_build_object('message',case when p_action='publish' then 'Form published.' else 'Form closed.' end);
  end if;

  if p_action='submit' then
    v_id:=(p_payload->>'id')::uuid;
    v_answers:=coalesce(p_payload->'answers','{}'::jsonb);
    if jsonb_typeof(v_answers)<>'object' then raise exception 'Invalid form answers.'; end if;
    select * into v_form from public.crew_forms where id=v_id and status='published';
    if not found then raise exception 'This form is no longer accepting responses.'; end if;
    for v_field in select value from jsonb_array_elements(v_form.fields) loop
      v_key:=coalesce(v_field->>'id','');
      if coalesce((v_field->>'required')::boolean,false)
        and (not (v_answers ? v_key) or nullif(trim(v_answers->>v_key),'') is null) then
        raise exception 'Please answer: %',coalesce(v_field->>'label','required question');
      end if;
      if nullif(v_answers->>v_key,'') is not null then
        if v_field->>'type'='email' and (position('@' in v_answers->>v_key)=0 or position('.' in split_part(v_answers->>v_key,'@',2))=0) then
          raise exception 'Enter a valid email address for %',coalesce(v_field->>'label','this question');
        elsif v_field->>'type'='number' and nullif(v_field->>'min','') is not null and (v_answers->>v_key)::numeric < (v_field->>'min')::numeric then
          raise exception '% must be at least %',coalesce(v_field->>'label','This field'),v_field->>'min';
        elsif v_field->>'type'='number' and nullif(v_field->>'max','') is not null and (v_answers->>v_key)::numeric > (v_field->>'max')::numeric then
          raise exception '% must be at most %',coalesce(v_field->>'label','This field'),v_field->>'max';
        elsif v_field->>'type' in ('text','textarea') and nullif(v_field->>'min','') is not null and char_length(v_answers->>v_key) < (v_field->>'min')::int then
          raise exception '% is too short',coalesce(v_field->>'label','This field');
        elsif v_field->>'type' in ('text','textarea') and nullif(v_field->>'max','') is not null and char_length(v_answers->>v_key) > (v_field->>'max')::int then
          raise exception '% is too long',coalesce(v_field->>'label','This field');
        end if;
      end if;
    end loop;
    insert into public.crew_form_submissions(form_id,respondent_id,answers)
    values(v_id,v_uid,v_answers)
    on conflict(form_id,respondent_id) do update set answers=excluded.answers,updated_at=now();
    return jsonb_build_object('message','Your response has been submitted.');
  end if;

  if p_action='responses' then
    if v_role not in ('admin','super_admin') then raise exception 'Only administrators can view responses.'; end if;
    v_id:=(p_payload->>'id')::uuid;
    if not exists(select 1 from public.crew_forms where id=v_id) then raise exception 'Form not found.'; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'answers',s.answers,'created_at',s.created_at,
      'respondent_name',p.name,'respondent_email',p.email,'registration_number',p.registration_number
    ) order by s.created_at desc),'[]'::jsonb) into v_result
    from public.crew_form_submissions s
    join public.crew_profiles p on p.auth_id=s.respondent_id
    where s.form_id=v_id;
    return v_result;
  end if;
  raise exception 'Unsupported forms action.';
end;
$$;
revoke all on function public.crew_forms_api(text,jsonb) from public;
grant execute on function public.crew_forms_api(text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
