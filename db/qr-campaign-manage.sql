-- ============================================================================
-- QR CAMPAIGN — ROZMARRA KA ISTEMAL (books / heading / deadline badalna)
-- ----------------------------------------------------------------------------
-- Ye file un logon ke liye hai jo campaign page ko bina admin panel ke
-- chalana chahte hain.
--
-- KAHAN CHALAYEN:
--   Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
--   https://supabase.com/dashboard/project/ttxgowlsvutggtqauuza/sql
--
-- Live page: https://www.zarasuno.app/c/karachi-book-fair
--
-- NOTE: page per-request render hota hai, is liye SQL chalate hi change
-- foran live ho jata hai (page refresh karein).
-- ============================================================================


-- ============================================================================
-- A) BOOKS DEKHEN — abhi campaign mein kaun si books hain?
-- ============================================================================
select b.title, b.id as book_id, cb.sort_order
  from public.campaign_books cb
  join public.books b on b.id = cb.book_id
  join public.campaigns c on c.id = cb.campaign_id
 where c.slug = 'karachi-book-fair'
 order by cb.sort_order;


-- ============================================================================
-- B) BOOK DHOONDHEN — jo book add karni hai uska naam yahan likhein
-- ============================================================================
-- 'Abdullah' ki jagah book ka naam (ya uska hissa) likhein.
-- IMPORTANT: 'previews' column 1 hona chahiye. Agar 0 hai to us book ka
-- Sample button kaam nahi karega (us book mein preview chapter nahi hai).
select b.id as book_id,
       b.title,
       a.name as author,
       (select count(*) from public.chapters ch
         where ch.book_id = b.id and ch.is_preview) as previews
  from public.books b
  left join public.authors a on a.id = b.author_id
 where b.is_published = true
   and b.title ilike '%Abdullah%'          -- <<< YAHAN BOOK KA NAAM
 order by b.title
 limit 20;


-- ============================================================================
-- C) BOOKS BADLEN — sabse aasan tareeqa (purani hatao, nai lagao)
-- ============================================================================
-- Step B se book_id copy karke neeche lagayen.
-- Kam az kam 2, zyada se zyada 3 books.
--
-- NOTE: ye sirf ye badalta hai ke page par kaun si books DIKHENGI.
-- Jin logon ne pehle se books unlock kar li hain, unki books unke paas
-- hamesha rahengi — unse kuch wapas nahi liya jata.

begin;

-- 1) purani books hatao
delete from public.campaign_books
 where campaign_id = (select id from public.campaigns where slug = 'karachi-book-fair');

-- 2) nai books lagao  <<< YAHAN APNI BOOK IDs DAALEN
insert into public.campaign_books (campaign_id, book_id, sort_order)
select c.id, v.book_id, v.sort_order
  from public.campaigns c,
       (values
         ('ee4b8f92-3658-4507-b75b-017747e498b8'::uuid, 1),   -- pehli book
         ('cb2f9c2a-d6c6-4a9a-8b66-8bb9593a08e1'::uuid, 2)    -- doosri book
         -- ,('YAHAN-TEESRI-BOOK-KA-ID'::uuid, 3)             -- teesri (optional)
       ) as v(book_id, sort_order)
 where c.slug = 'karachi-book-fair';

commit;

-- 3) check karein (previews 1 hona chahiye har book ka)
select b.title, cb.sort_order,
       (select count(*) from public.chapters ch
         where ch.book_id = b.id and ch.is_preview) as previews
  from public.campaign_books cb
  join public.books b on b.id = cb.book_id
  join public.campaigns c on c.id = cb.campaign_id
 where c.slug = 'karachi-book-fair'
 order by cb.sort_order;


-- ============================================================================
-- D) HEADING / SUBHEADING BADLEN
-- ============================================================================
update public.campaigns
   set heading    = 'Karachi Book Fair Special Offer',   -- bara title
       subheading = null                                  -- chhota text; null = chhupa hua
 where slug = 'karachi-book-fair';

-- misal ke taur par subheading ke saath:
-- update public.campaigns
--    set heading    = 'Karachi Expo Special Offer',
--        subheading = 'Scan karein aur 2 books bilkul free hasil karein'
--  where slug = 'karachi-book-fair';


-- ============================================================================
-- E) DEADLINE BADLEN  (red countdown)
-- ============================================================================
-- +05 ka matlab Pakistan ka waqt hai.
update public.campaigns
   set deadline = '2026-12-31 23:59:59+05'
 where slug = 'karachi-book-fair';

-- countdown bilkul hata dena ho (offer kabhi khatam na ho):
-- update public.campaigns set deadline = null where slug = 'karachi-book-fair';


-- ============================================================================
-- F) OFFER BAND / CHALU KAREN
-- ============================================================================
-- band (page 404 dikhayega):
-- update public.campaigns set is_active = false where slug = 'karachi-book-fair';
-- chalu:
-- update public.campaigns set is_active = true  where slug = 'karachi-book-fair';


-- ============================================================================
-- G) NAYA CAMPAIGN BANAYEN (doosre expo / event ke liye)
-- ============================================================================
-- Naya slug = naya page = naya QR code.
-- Misal: slug 'lahore-expo' -> https://www.zarasuno.app/c/lahore-expo
--
-- insert into public.campaigns (slug, heading, subheading, deadline)
-- values ('lahore-expo', 'Lahore Expo Special Offer', null, '2027-03-31 23:59:59+05');
--
-- phir uski books lagayen:
-- insert into public.campaign_books (campaign_id, book_id, sort_order)
-- select c.id, v.book_id, v.sort_order
--   from public.campaigns c,
--        (values ('BOOK-ID-1'::uuid,1), ('BOOK-ID-2'::uuid,2)) as v(book_id, sort_order)
--  where c.slug = 'lahore-expo';


-- ============================================================================
-- H) RESULTS DEKHEN — kitne logon ne unlock kiya?
-- ============================================================================
select c.slug,
       c.heading,
       count(distinct cu.user_id) as logon_ne_unlock_kiya,
       coalesce(sum(cu.book_count), 0) as kul_books_unlocked
  from public.campaigns c
  left join public.campaign_unlocks cu on cu.campaign_id = c.id
 group by c.slug, c.heading
 order by c.slug;
