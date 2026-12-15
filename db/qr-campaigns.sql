-- ============================================================================
-- QR CAMPAIGNS — scan-to-unlock landing pages (e.g. Karachi Book Fair)
-- ----------------------------------------------------------------------------
-- Verified against the LIVE project ttxgowlsvutggtqauuza on 2026-12-15:
--   • book_unlocks.unlock_method currently allows only
--     ('coins','admin','promo','free')  -> STEP 1 adds 'campaign'
--   • campaigns / campaign_books / campaign_unlocks do NOT exist yet
--   • public.is_admin() EXISTS (used by the RLS policies below)
--   • every published book has exactly 1 is_preview chapter (Sample works)
--
-- Additive only. Safe to run on production. Re-runnable (idempotent).
-- Run STEP 1..7 together, then STEP 8 (seed) after editing the book IDs.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- STEP 1 — allow the new unlock_method value 'campaign'
-- ----------------------------------------------------------------------------
-- Campaign unlocks get their own label so they are reportable and reversible
-- (you can always: delete from book_unlocks where unlock_method='campaign').
alter table public.book_unlocks
  drop constraint if exists book_unlocks_unlock_method_check;

alter table public.book_unlocks
  add constraint book_unlocks_unlock_method_check
  check (unlock_method in ('coins','admin','promo','free','campaign'));


-- ----------------------------------------------------------------------------
-- STEP 2 — the campaign itself (admin-editable copy)
-- ----------------------------------------------------------------------------
create table if not exists public.campaigns (
  id uuid primary key default uuid_generate_v4(),
  slug text unique not null,                 -- public URL: /c/<slug>
  heading text not null,                     -- BIG prominent title (editable)
  subheading text,                           -- optional, smaller (may be null)
  deadline timestamptz,                      -- null = no countdown, never expires
  expired_message text default 'This offer has ended.',
  is_active boolean not null default true,   -- false = page 404s
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- ----------------------------------------------------------------------------
-- STEP 3 — which books the campaign unlocks (2–3)
-- ----------------------------------------------------------------------------
create table if not exists public.campaign_books (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  sort_order integer not null default 0,
  primary key (campaign_id, book_id)
);

create index if not exists idx_campaign_books_campaign
  on public.campaign_books(campaign_id, sort_order);


-- ----------------------------------------------------------------------------
-- STEP 4 — conversion tracking (how many people unlocked from the QR)
-- ----------------------------------------------------------------------------
create table if not exists public.campaign_unlocks (
  id uuid primary key default uuid_generate_v4(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_count integer not null default 0,
  created_at timestamptz not null default now(),
  unique (campaign_id, user_id)
);


-- ----------------------------------------------------------------------------
-- STEP 5 — keep updated_at fresh
-- ----------------------------------------------------------------------------
create or replace function public.touch_campaigns()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

drop trigger if exists trg_touch_campaigns on public.campaigns;
create trigger trg_touch_campaigns
before update on public.campaigns
for each row execute function public.touch_campaigns();


-- ----------------------------------------------------------------------------
-- STEP 6 — Row Level Security
-- ----------------------------------------------------------------------------
-- Visitors (signed out) must be able to READ an active campaign + its books,
-- because the landing page is public. Nobody but an admin can write.
alter table public.campaigns        enable row level security;
alter table public.campaign_books   enable row level security;
alter table public.campaign_unlocks enable row level security;

do $$ begin
  begin
    create policy "public read" on public.campaigns
      for select using (is_active);
  exception when duplicate_object then null; end;

  begin
    create policy "public read" on public.campaign_books
      for select using (true);
  exception when duplicate_object then null; end;

  begin
    create policy "own campaign unlocks" on public.campaign_unlocks
      for select using (auth.uid() = user_id or public.is_admin());
  exception when duplicate_object then null; end;

  begin
    create policy "admin all campaigns" on public.campaigns
      for all using (public.is_admin());
  exception when duplicate_object then null; end;

  begin
    create policy "admin all campaign_books" on public.campaign_books
      for all using (public.is_admin());
  exception when duplicate_object then null; end;

  begin
    create policy "admin all campaign_unlocks" on public.campaign_unlocks
      for all using (public.is_admin());
  exception when duplicate_object then null; end;
end $$;


-- ----------------------------------------------------------------------------
-- STEP 7 — the unlock RPC (FREE lifetime access, zero coins)
-- ----------------------------------------------------------------------------
-- security definer: book_unlocks has no user-level INSERT policy, so the
-- function needs elevated rights — but it ONLY ever writes rows for auth.uid(),
-- and it re-checks the deadline server-side so the UI is never the only gate.
create or replace function public.unlock_campaign(p_slug text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id  uuid := auth.uid();
  v_campaign public.campaigns%rowtype;
  v_count    integer := 0;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'not_authenticated');
  end if;

  select * into v_campaign
    from public.campaigns
   where slug = p_slug and is_active = true;

  if not found then
    return json_build_object('success', false, 'error', 'campaign_not_found');
  end if;

  -- SERVER-SIDE deadline enforcement
  if v_campaign.deadline is not null and now() > v_campaign.deadline then
    return json_build_object('success', false, 'error', 'campaign_expired');
  end if;

  -- grant access to each published campaign book; skip ones already owned
  with picked as (
    select cb.book_id
      from public.campaign_books cb
      join public.books b
        on b.id = cb.book_id and b.is_published = true
     where cb.campaign_id = v_campaign.id
     order by cb.sort_order
     limit 3
  ), ins as (
    insert into public.book_unlocks (user_id, book_id, unlock_method, coins_spent)
    select v_user_id, book_id, 'campaign', 0 from picked
    on conflict (user_id, book_id) do nothing
    returning book_id
  ), hist as (
    -- purchase/wallet history row per newly granted book, so the unlock shows
    -- up in Profile > Wallet and on the Coins page like a coin unlock does.
    -- coin_change = 0 and amount = null because the campaign costs nothing.
    insert into public.transactions
      (user_id, type, coin_change, amount, book_id, payment_provider, payment_status)
    select v_user_id, 'spend', 0, null, ins.book_id, 'none', 'completed'
      from ins
    returning 1
  )
  select count(*) into v_count from hist;

  insert into public.campaign_unlocks (campaign_id, user_id, book_count)
  values (v_campaign.id, v_user_id, v_count)
  on conflict (campaign_id, user_id)
    do update set book_count = public.campaign_unlocks.book_count + excluded.book_count;

  return json_build_object('success', true, 'unlocked', v_count);
end; $$;

-- only signed-in users may call it
revoke all on function public.unlock_campaign(text) from public;
revoke all on function public.unlock_campaign(text) from anon;
grant execute on function public.unlock_campaign(text) to authenticated;


-- ============================================================================
-- STEP 8 — SEED the first campaign  (EDIT THIS before running)
-- ============================================================================
-- 8a) create the campaign. Change heading / deadline to taste.
insert into public.campaigns (slug, heading, subheading, deadline)
values (
  'karachi-book-fair',
  'Karachi Book Fair Special Offer',
  null,                                   -- subheading: leave null to hide it
  '2026-12-31 23:59:59+05'                -- Pakistan time (UTC+5)
)
on conflict (slug) do nothing;

-- 8b) attach the books. REPLACE these two UUIDs with the books you want.
--     (All published books have a preview chapter, so Sample works for any.)
--     These two are real IDs from the live DB, used here as a default:
--       ee4b8f92-3658-4507-b75b-017747e498b8  Abdullah Deewana
--       cb2f9c2a-d6c6-4a9a-8b66-8bb9593a08e1  Phir Yun Hua
insert into public.campaign_books (campaign_id, book_id, sort_order)
select c.id, v.book_id, v.sort_order
  from public.campaigns c,
       (values
         ('ee4b8f92-3658-4507-b75b-017747e498b8'::uuid, 1),
         ('cb2f9c2a-d6c6-4a9a-8b66-8bb9593a08e1'::uuid, 2)
         -- add a third line here for 3 books (maximum is 3)
       ) as v(book_id, sort_order)
 where c.slug = 'karachi-book-fair'
on conflict (campaign_id, book_id) do nothing;


-- ============================================================================
-- STEP 9 — VERIFY (read-only, run after the above)
-- ============================================================================
-- Should return one row per campaign book, each with preview_chapters = 1.
select c.slug, c.heading, c.deadline, c.is_active,
       b.title, cb.sort_order,
       count(ch.id) filter (where ch.is_preview) as preview_chapters
  from public.campaigns c
  join public.campaign_books cb on cb.campaign_id = c.id
  join public.books b on b.id = cb.book_id
  left join public.chapters ch on ch.book_id = b.id
 where c.slug = 'karachi-book-fair'
 group by c.slug, c.heading, c.deadline, c.is_active, b.title, cb.sort_order
 order by cb.sort_order;


-- ============================================================================
-- ROLLBACK (only if you need to undo everything)
-- ============================================================================
-- delete from public.book_unlocks where unlock_method = 'campaign';
-- drop function if exists public.unlock_campaign(text);
-- drop table if exists public.campaign_unlocks;
-- drop table if exists public.campaign_books;
-- drop table if exists public.campaigns;
-- drop function if exists public.touch_campaigns();
-- alter table public.book_unlocks drop constraint book_unlocks_unlock_method_check;
-- alter table public.book_unlocks add constraint book_unlocks_unlock_method_check
--   check (unlock_method in ('coins','admin','promo','free'));
