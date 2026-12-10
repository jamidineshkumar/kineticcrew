create table if not exists public.crew_social_story_reactions (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.crew_social_stories(id) on delete cascade,
  user_id text not null,
  reaction text not null check (reaction in ('❤️','😂','😮','🔥','👏')),
  created_at timestamptz not null default now(),
  constraint crew_social_story_reactions_story_user_unique unique (story_id,user_id)
);
alter table public.crew_social_story_reactions enable row level security;
grant select,insert,update,delete on public.crew_social_story_reactions to authenticated;
drop policy if exists "Approved crew read active Gram story reactions" on public.crew_social_story_reactions;
create policy "Approved crew read active Gram story reactions" on public.crew_social_story_reactions for select to authenticated
using (public.crew_is_approved() and exists (select 1 from public.crew_social_stories s where s.id=story_id and s.expires_at>now()));
drop policy if exists "Approved crew add own Gram story reaction" on public.crew_social_story_reactions;
create policy "Approved crew add own Gram story reaction" on public.crew_social_story_reactions for insert to authenticated
with check (public.crew_is_approved() and user_id=(select auth.uid())::text and exists (select 1 from public.crew_social_stories s where s.id=story_id and s.expires_at>now()));
drop policy if exists "Members update own Gram story reaction" on public.crew_social_story_reactions;
create policy "Members update own Gram story reaction" on public.crew_social_story_reactions for update to authenticated
using (public.crew_is_approved() and user_id=(select auth.uid())::text)
with check (public.crew_is_approved() and user_id=(select auth.uid())::text and exists (select 1 from public.crew_social_stories s where s.id=story_id and s.expires_at>now()));
drop policy if exists "Members delete own Gram story reaction" on public.crew_social_story_reactions;
create policy "Members delete own Gram story reaction" on public.crew_social_story_reactions for delete to authenticated
using (public.crew_is_approved() and user_id=(select auth.uid())::text);
create index if not exists crew_social_story_reactions_story_idx on public.crew_social_story_reactions(story_id,created_at desc);
notify pgrst, 'reload schema';
