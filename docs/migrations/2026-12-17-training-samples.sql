-- Sled Finder: labeled training photos for the photo identifier ("Identify a sled").
--
-- Run this once in the Supabase SQL editor for project cpmieqcsbvozwrbjagqm
-- (Dashboard → SQL Editor). Safe to re-run.
--
-- Photos go in the existing public "photos" bucket under <user-id>/training/<random>.jpg
-- (the existing "photos: upload to own folder" policy already allows this; no new bucket).

create table if not exists public.training_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  maker_id integer,                          -- app maker id (null for Unknown maker / Custom)
  maker_name text not null,                  -- label as shown in the app, e.g. "Kaywood Corporation"
  brand text not null default '',            -- "Fire Fly" / "Yankee Clipper" when split from Planet Jr
  model text not null default '',
  years text not null default '',
  photo_url text not null,
  storage_path text not null,
  angle_note text not null default '',       -- e.g. "Top-down", "Side profile", "Decal / stamp"
  source text not null default 'identify',   -- identify-save / identify-add / identify-correct / identify-unknown
  created_at timestamptz not null default now()
);
create index if not exists training_samples_user_idx on public.training_samples (user_id, created_at desc);
create index if not exists training_samples_maker_idx on public.training_samples (maker_id);
-- The same photo saved again with the same label lands on the same path, so it is not stored twice.
create unique index if not exists training_samples_path_uidx on public.training_samples (storage_path);

alter table public.training_samples enable row level security;

drop policy if exists "training: insert own" on public.training_samples;
create policy "training: insert own" on public.training_samples for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "training: read own or admin" on public.training_samples;
create policy "training: read own or admin" on public.training_samples for select to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));
drop policy if exists "training: delete own or admin" on public.training_samples;
create policy "training: delete own or admin" on public.training_samples for delete to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));

revoke all on public.training_samples from anon;
grant select, insert, delete on public.training_samples to authenticated;
