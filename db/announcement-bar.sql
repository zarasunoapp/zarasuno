-- ============================================================================
-- ANNOUNCEMENT BAR — scrolling marquee above the site header
-- ----------------------------------------------------------------------------
-- Ek patti jo website ke sabse upar, header ke upar chalti rehti hai.
-- Text admin panel se badla ja sakta hai.
--
-- KAHAN CHALAYEN:
--   Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
--   https://supabase.com/dashboard/project/ttxgowlsvutggtqauuza/sql
--
-- Additive only. Idempotent (dobara chalana mehfooz hai).
-- ============================================================================


-- ----------------------------------------------------------------------------
-- STEP 1 — the table
-- ----------------------------------------------------------------------------
-- Ek se zyada rows ho sakti hain; website sirf PEHLI active row dikhati hai
-- (sort_order asc, phir created_at desc) — bilkul hero_features ki tarah.
create table if not exists public.announcements (
  id uuid primary key default uuid_generate_v4(),
  message text not null,                       -- jo text chalega (zaroori)
  link_url text,                               -- optional: poori patti clickable
  link_label text,                             -- optional: chhota button text
  bg_color text not null default 'brand',      -- 'brand' | 'gold' | 'dark'
  speed_seconds integer not null default 28,   -- ek chakkar ka waqt (kam = tez)
  is_dismissible boolean not null default false, -- user band kar sake?
  starts_at timestamptz,                       -- null = foran shuru
  ends_at timestamptz,                         -- null = kabhi khatam nahi
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- ----------------------------------------------------------------------------
-- STEP 2 — keep updated_at fresh
-- ----------------------------------------------------------------------------
create or replace function public.touch_announcements()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

drop trigger if exists trg_touch_announcements on public.announcements;
create trigger trg_touch_announcements
before update on public.announcements
for each row execute function public.touch_announcements();


-- ----------------------------------------------------------------------------
-- STEP 3 — Row Level Security
-- ----------------------------------------------------------------------------
-- Har visitor (signed out bhi) active announcement parh sake; likhna sirf admin.
alter table public.announcements enable row level security;

do $$ begin
  begin
    create policy "public read" on public.announcements
      for select using (is_active);
  exception when duplicate_object then null; end;

  begin
    create policy "admin all announcements" on public.announcements
      for all using (public.is_admin());
  exception when duplicate_object then null; end;
end $$;


-- ----------------------------------------------------------------------------
-- STEP 4 — pehla announcement (EDIT karke chalayen)
-- ----------------------------------------------------------------------------
insert into public.announcements (message, link_url, link_label, bg_color, is_active)
select
  'Karachi Book Fair Special Offer — scan karein aur 3 books bilkul free hasil karein!',
  '/c/karachi-book-fair',
  'Offer dekhein',
  'brand',
  true
where not exists (select 1 from public.announcements);


-- ----------------------------------------------------------------------------
-- STEP 5 — VERIFY (read-only)
-- ----------------------------------------------------------------------------
select id, message, link_url, bg_color, speed_seconds,
       is_dismissible, starts_at, ends_at, is_active, sort_order
  from public.announcements
 order by sort_order, created_at desc;


-- ============================================================================
-- ROZMARRA KA ISTEMAL (admin panel banne tak)
-- ============================================================================

-- Text badlein:
-- update public.announcements
--    set message = 'Yahan naya text likhein'
--  where is_active = true;

-- Link hatayen (patti clickable na rahe):
-- update public.announcements set link_url = null, link_label = null
--  where is_active = true;

-- Rang badlein ('brand' = green, 'gold' = golden, 'dark' = dark green):
-- update public.announcements set bg_color = 'gold' where is_active = true;

-- Raftaar: chhota number = tez (20 tez, 40 sust):
-- update public.announcements set speed_seconds = 20 where is_active = true;

-- Patti band karein (website se ghayab):
-- update public.announcements set is_active = false where is_active = true;

-- Waqt muqarrar karein (sirf in tareekhon ke darmiyan dikhe):
-- update public.announcements
--    set starts_at = '2026-12-20 00:00:00+05',
--        ends_at   = '2026-12-31 23:59:59+05'
--  where is_active = true;


-- ============================================================================
-- ROLLBACK (sab kuch hatana ho to)
-- ============================================================================
-- drop table if exists public.announcements;
-- drop function if exists public.touch_announcements();
