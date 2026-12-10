-- Preserve order history while allowing admins to remove a product from the active shop.
alter table public.crew_wardrobe_items
  add column if not exists is_active boolean not null default true;

create index if not exists crew_wardrobe_items_active_created_idx
  on public.crew_wardrobe_items(is_active, created_at desc);

notify pgrst, 'reload schema';
