-- Shared Crew Runner scores and member-only leaderboard RPCs.
create table if not exists public.crew_runner_scores (
  user_id text primary key references public.crew_profiles(auth_id) on delete cascade,
  best_score integer not null default 0 check (best_score >= 0 and best_score <= 1000000),
  runs_played integer not null default 0 check (runs_played >= 0),
  updated_at timestamptz not null default now()
);
alter table public.crew_runner_scores enable row level security;
revoke all on public.crew_runner_scores from anon, authenticated;
grant select on public.crew_runner_scores to authenticated;
drop policy if exists "Approved crew can read runner scores" on public.crew_runner_scores;
create policy "Approved crew can read runner scores"
on public.crew_runner_scores for select to authenticated
using (exists (
  select 1 from public.crew_profiles p
  where p.auth_id = (select auth.uid())::text
    and p.approval_status = 'approved'
    and p.role in ('member','admin','super_admin')
));
create or replace function public.crew_runner_submit_score(p_score integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_uid text := auth.uid()::text; v_profile public.crew_profiles%rowtype; v_row public.crew_runner_scores%rowtype;
begin
  if v_uid is null then raise exception 'Sign in to save your score.'; end if;
  if p_score is null or p_score < 0 or p_score > 1000000 then raise exception 'Invalid game score.'; end if;
  select * into v_profile from public.crew_profiles where auth_id = v_uid;
  if not found or v_profile.approval_status <> 'approved' or v_profile.role not in ('member','admin','super_admin') then
    raise exception 'Only approved KINETIC CREW members can submit scores.';
  end if;
  insert into public.crew_runner_scores(user_id,best_score,runs_played,updated_at)
  values(v_uid,p_score,1,now())
  on conflict(user_id) do update
    set best_score = greatest(public.crew_runner_scores.best_score, excluded.best_score),
        runs_played = public.crew_runner_scores.runs_played + 1, updated_at = now()
  returning * into v_row;
  return jsonb_build_object('best_score',v_row.best_score,'runs_played',v_row.runs_played);
end; $$;
revoke all on function public.crew_runner_submit_score(integer) from public, anon;
grant execute on function public.crew_runner_submit_score(integer) to authenticated;
create or replace function public.crew_runner_leaderboard(p_limit integer default 50)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_uid text := auth.uid()::text; v_result jsonb;
begin
  if v_uid is null then raise exception 'Sign in to view the crew leaderboard.'; end if;
  if not exists (select 1 from public.crew_profiles where auth_id=v_uid and approval_status='approved' and role in ('member','admin','super_admin')) then
    raise exception 'Crew access required.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.best_score desc, x.updated_at asc), '[]'::jsonb) into v_result
  from (
    select s.user_id, p.name, p.avatar_url, s.best_score, s.runs_played, s.updated_at
    from public.crew_runner_scores s join public.crew_profiles p on p.auth_id=s.user_id
    where p.approval_status='approved' and p.role in ('member','admin','super_admin')
    order by s.best_score desc, s.updated_at asc limit greatest(1,least(coalesce(p_limit,50),100))
  ) x;
  return v_result;
end; $$;
revoke all on function public.crew_runner_leaderboard(integer) from public, anon;
grant execute on function public.crew_runner_leaderboard(integer) to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='crew_runner_scores') then
    alter publication supabase_realtime add table public.crew_runner_scores;
  end if;
end $$;
