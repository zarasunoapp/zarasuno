# QR Campaign Landing Page — Full Spec & Build Prompt

**Written for:** another Claude Code session (or developer) building this feature,
plus the project owner deciding hosting/DB. Self-contained — assumes no prior
knowledge of this conversation.

Working name: **Campaign Landing** (`/c/[slug]`). Example use: a QR code on a
Karachi Book Fair pamphlet that unlocks 2–3 books free, for a limited time.

---

## 1. Decisions up front (read this first)

These are the answers to the four questions the owner asked. Rationale follows
in the sections below.

| Question | Answer |
|---|---|
| **Separate repo?** | **No.** Build inside the existing `zarasuno-website` repo as a new route `/c/[slug]`. |
| **Separate deploy?** | **No.** Same Next.js app, same host. |
| **New database?** | **No.** Use the existing Supabase project. Add 2 small tables + 1 RPC. |
| **How to host the QR URL?** | A subdomain (`go.zarasuno.app`) or a short path on the existing domain, pointing at the same app. DNS at Spaceship. See §7. |

**Why one repo, one deploy, one DB:** the page must show real books, play the
real audio samples from the private `book-audio` bucket, create real rows in
`book_unlocks`, and make the book appear in the user's Library. Every one of
those is existing code in this app and existing data in this Supabase project.
A separate repo would need the service-role key copied, the storage buckets
re-signed, and `book_unlocks` written cross-project — strictly more work, more
secrets in more places, and two codebases to keep in sync for zero benefit.

---

## 2. What exists already (do not rebuild)

The repo is Next.js 14 App Router + Supabase + Tailwind. Verified facts:

- **`public.book_unlocks`** — `(user_id, book_id, unlock_method, coins_spent)`,
  unique on `(user_id, book_id)`. This **is** the "purchased / lifetime access"
  table. `unlock_method` is currently `check (… in ('coins','admin','promo','free'))`.
- **Library page** ([app/library/page.tsx](app/library/page.tsx)) — its
  **"Unlocked"** tab already reads `book_unlocks` directly. **So a campaign
  unlock shows up in the user's library with zero changes to that page.**
- **`unlock_book_with_coins(p_book_id uuid)`** — existing RPC in
  [db/zarasuno-full.sql](db/zarasuno-full.sql). Spends coins. The campaign needs
  a *parallel* RPC that spends **no** coins; do not modify this one.
- **Audio access** ([app/api/audio/route.ts](app/api/audio/route.ts)) — returns a
  1-hour signed URL for a chapter, allowed if `chapter.is_preview` **or**
  `book.is_free` **or** the user has a `book_unlocks` row. **Preview chapters are
  already playable signed-out.** The campaign sample button needs no new API.
- **`?next=` redirect convention** — already wired end to end:
  signup ([app/(auth)/signup/page.tsx](app/(auth)/signup/page.tsx) reads `?next=`,
  carries it to login) → login ([app/(auth)/login/page.tsx](app/(auth)/login/page.tsx)
  line ~39, `window.location.href = next`) → OAuth
  ([app/auth/callback/route.ts](app/auth/callback/route.ts) honours `?next=`).
  **The "signup then come back to the landing page" step is already solved.**
- **`hero_features` table + `db/admin-hero-feature-prompt.md`** — the established
  pattern for "admin picks a book + uploads a sample + toggles active". The
  campaign tables follow the same shape deliberately.
- **`components/BookCard.tsx`** — the carousel card. Shows cover, title,
  optional subtitle, author, **coin price**, and a type badge
  (`Audiobook` / `Summary` / `eBook`) + duration. Campaign cards must keep the
  badge and **hide the coin price** (see §5.2).
- **Brand colours** ([tailwind.config.ts](tailwind.config.ts)) —
  `brand` green `#0B5D4B`, `gold` `#D9A94C`, `clay`, `cream`, `ivory`.
  Helper classes `btn-gold`, `btn-green`, `shadow-card`, `display` already exist
  in [app/globals.css](app/globals.css). **Reuse these; define no new palette.**

### Two gotchas to know before you start

1. **The committed SQL is behind the live DB.** `books.book_type`,
   `books.metadata->>'ebook_file'`, `books.is_recommended`, `is_top_selling`,
   `author_2_id..author_4_id`, and the `user_languages` table are used in code
   but are **not** all in `db/*.sql`. Treat the live Supabase project as the
   source of truth; write new migrations additively and never re-run
   `db/zarasuno-full.sql` against production.
2. **There is no admin panel in this repo.** It is a separate application that
   talks to the same Supabase project. So "the owner can edit the title" means
   *the admin panel must add a section* — §6 is the prompt for that panel's
   developer. Until it is built, rows are editable from the Supabase dashboard.

---

## 3. Target workflow (the spec)

1. Visitor scans the QR on the pamphlet → lands on `/c/karachi-book-fair`.
2. The page shows:
   - a **large, prominent heading** (admin-editable),
   - an optional **subheading** — smaller, less prominent, blank by default
     (admin-editable),
   - a **large countdown** to the campaign deadline, in **red**,
   - **2–3 books side by side**, larger than the home carousel cards. Each shows
     cover, title, subtitle, author, the **Audiobook** badge, and **no coin price**.
   - Under each book: a **sample** button and an **Unlock** button.
3. **Sample** plays the book's free-preview audio inline, on the page — no
   navigation, no sign-in. Same audio the main site serves.
4. **Unlock**, signed-out → `/signup?next=/c/karachi-book-fair`. After signup
   (and the existing auto sign-in hop through `/login`) the visitor is returned
   to the same campaign page.
5. **Unlock**, signed-in → unlocks **all** the campaign's books in one call,
   free, and every button becomes **Listen**.
6. **Listen** → `/book/[id]` — the normal site book page, where they play the
   full audiobook as usual.
7. Each unlocked book now appears in **Library → Unlocked** (lifetime access).

### Edge cases the build must handle

- **Deadline passed** → show an "offer ended" state. Unlock is disabled
  server-side too, not just hidden in the UI.
- **Already unlocked** (returning visitor) → buttons read **Listen** on load.
- **Unknown slug** → `notFound()` (the app has [app/not-found.tsx](app/not-found.tsx)).
- **Campaign inactive** (`is_active = false`) → treated as not found.
- **A book is already owned** from an earlier purchase → the unique constraint
  must not error; skip it and count it as unlocked.

---

## 4. Database changes

**The SQL is written and already verified against the live project** — see
[db/qr-campaigns.sql](db/qr-campaigns.sql). It is additive, idempotent, and safe
to run on production. Run STEP 1–7, then edit and run STEP 8 (seed), then STEP 9
(verify).

What it creates:

| Step | What |
|---|---|
| 1 | Adds `'campaign'` to the `book_unlocks.unlock_method` CHECK constraint |
| 2 | `public.campaigns` — slug, heading, subheading, deadline, expired_message, is_active |
| 3 | `public.campaign_books` — which 2–3 books, with `sort_order` |
| 4 | `public.campaign_unlocks` — conversion tracking |
| 5 | `touch_campaigns()` + trigger for `updated_at` |
| 6 | RLS — public read on active campaigns, admin-only writes |
| 7 | `unlock_campaign(p_slug text)` RPC — free unlock, server-side deadline check |
| 8 | Seed the first campaign (edit the book UUIDs) |
| 9 | Verification query |

**Verified live facts** (project `ttxgowlsvutggtqauuza`, 2026-12-15):
`unlock_method` allowed only `('coins','admin','promo','free')` so step 1 is
required; no campaign tables existed; `public.is_admin()` exists; and **every
published book has exactly one `is_preview` chapter**, so the Sample button
works for any book you choose.

## 5. Website changes

### 5.1 Files to add

```
app/c/[slug]/page.tsx              server component — fetch + notFound + metadata
components/CampaignClient.tsx      client — countdown, sample player, unlock, Listen
components/CampaignBookCard.tsx    large campaign card (no coin price)
db/qr-campaigns.sql                the migration from §4
```

Files to **edit**:

```
lib/queries.ts    add getCampaign(slug)
lib/types.ts      add Campaign interface
```

Nothing else. The Library, audio API, signup/login redirect, and book page all
already behave correctly.

### 5.2 `components/CampaignBookCard.tsx`

Start from [components/BookCard.tsx](components/BookCard.tsx) and change exactly
these things:

- **Bigger.** Width `w-full sm:w-64 lg:w-80` instead of `w-44 sm:w-48`. The
  campaign page shows 2–3 cards, not a 10-card scroller, so they get the space.
- **Remove the coin price block entirely** — the `<Coins /> {book.coin_price}`
  span and the `Free` pill. The visitor must not see a price on an offer page.
- **Keep** the content-type badge (`Audiobook`) and the duration.
- **Keep** cover, title, subtitle, author — subtitle always on (`showSubtitle`
  is already a prop on `BookCard`).
- **Remove** the favourite heart (signed-out visitors can't use it anyway).
- **Add** the two action buttons underneath, as props from the parent:
  `onSample()` and the unlock/listen button.

Buttons, using classes that already exist in `globals.css`:

| State | Button | Class |
|---|---|---|
| sample idle | `▶ Sample` | `btn-green` rounded-full |
| sample playing | `⏸ Pause` | `btn-green` |
| locked | `Unlock` | `btn-gold` |
| unlocking | `Unlocking…` | `btn-gold` disabled |
| unlocked | `Listen` → `/book/[id]` | `btn-green` |
| expired | `Offer ended` | disabled, gray |

### 5.3 `app/c/[slug]/page.tsx`

```tsx
import { notFound } from "next/navigation";
import { getCampaign } from "@/lib/queries";
import CampaignClient from "@/components/CampaignClient";

export const revalidate = 60; // countdown is client-side; copy can be cached

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const c = await getCampaign(params.slug);
  if (!c) return { title: "Offer not found" };
  return {
    title: c.heading,
    description: c.subheading ?? undefined,
    openGraph: { title: c.heading, description: c.subheading ?? undefined },
  };
}

export default async function CampaignPage({ params }: { params: { slug: string } }) {
  const campaign = await getCampaign(params.slug);
  if (!campaign) notFound();
  return <CampaignClient campaign={campaign} />;
}
```

### 5.4 `lib/queries.ts` — `getCampaign`

Follow the existing `getHeroFeature()` style (same file, ~line 66). Reuse
`BOOK_SELECT` and `mapBook` so campaign books are identical `Book` objects to
the rest of the site.

```ts
export interface Campaign {
  id: string;
  slug: string;
  heading: string;
  subheading: string | null;
  deadline: string | null;
  expired_message: string;
  books: Book[];
}

export async function getCampaign(slug: string): Promise<Campaign | null> {
  const db = createClient();
  const { data: c } = await db
    .from("campaigns")
    .select("id, slug, heading, subheading, deadline, expired_message")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();
  if (!c) return null;

  const { data: links } = await db
    .from("campaign_books")
    .select("book_id, sort_order")
    .eq("campaign_id", c.id)
    .order("sort_order")
    .limit(3);

  const ids = (links ?? []).map((l) => l.book_id);
  let books: Book[] = [];
  if (ids.length) {
    const { data: rows } = await db
      .from("books")
      .select(BOOK_SELECT)
      .in("id", ids)
      .eq("is_published", true);
    const order = new Map(ids.map((id, i) => [id, i]));
    books = (rows ?? []).map(mapBook).sort(
      (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
    );
  }
  return { ...c, expired_message: c.expired_message ?? "This offer has ended.", books };
}
```

### 5.5 `components/CampaignClient.tsx`

A client component. Four responsibilities:

**(a) Layout** — match the site's visual language exactly:

```
bg-ivory, page wrapper: mx-auto max-w-5xl px-4 py-12 pb-28 sm:px-6 md:pb-12

  <h1 class="display text-4xl sm:text-5xl lg:text-6xl text-brand-900 text-center">
     {heading}
  </h1>
  {subheading && <p class="mt-4 text-center text-lg text-gray-600">{subheading}</p>}

  <CountdownBanner />                     // large, red — see (b)

  <div class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 justify-items-center">
     {books.map(b => <CampaignBookCard … />)}
  </div>
```

With 2 books use `sm:grid-cols-2`; with 3, `lg:grid-cols-3`. Derive the column
count from `books.length` so two books don't leave a hole.

**(b) Countdown — large and red, as specified**

```tsx
// tick every second; render ends when deadline passes
<div className="mt-6 text-center">
  <p className="text-xs font-bold uppercase tracking-[0.25em] text-gray-500">
    Offer ends in
  </p>
  <p className="display mt-2 text-4xl font-extrabold tabular-nums text-red-600 sm:text-6xl">
    {d}d : {h}h : {m}m : {s}s
  </p>
</div>
```

Guard against hydration mismatch: compute the remaining time in a `useEffect`,
starting from `null`, so the server and first client render agree. If
`deadline` is null, render nothing. Once expired, swap the whole block for
`expired_message` in the same red style.

**(c) Sample playback** — one shared `<audio>` element for the page, so playing
one book's sample stops the other's.

```tsx
const [playing, setPlaying] = useState<string | null>(null);
const audioRef = useRef<HTMLAudioElement | null>(null);

async function playSample(book: Book) {
  if (playing === book.id) { audioRef.current?.pause(); setPlaying(null); return; }
  // find the book's preview chapter
  const res = await fetch(`/api/campaign/sample?book=${book.id}`);
  const { url } = await res.json();
  if (!url) return;                       // no preview chapter configured
  if (!audioRef.current) audioRef.current = new Audio();
  audioRef.current.src = url;
  audioRef.current.onended = () => setPlaying(null);
  await audioRef.current.play();
  setPlaying(book.id);
}
```

This needs the book's **preview chapter id**. Two options — pick one:

- **Preferred:** have `getCampaign` also fetch, per book, the first chapter with
  `is_preview = true` (`chapters` has a `public read` RLS policy, so this works
  signed-out) and put `preview_chapter_id` on the campaign book. Then the client
  calls the **existing** `/api/audio?chapter=<id>` and **no new API route is
  needed**. Do this.
- Fallback: add `app/api/campaign/sample/route.ts` that maps `book` → preview
  chapter → signed URL. Only if you need per-campaign sample overrides later.

**(d) Unlock**

```tsx
const { signedIn, ready, refresh, isBookUnlocked } = useStore();
const supabase = createClient();

async function unlock() {
  if (!signedIn) {
    window.location.href = `/signup?next=${encodeURIComponent(`/c/${campaign.slug}`)}`;
    return;
  }
  setBusy(true);
  const { data, error } = await supabase.rpc("unlock_campaign", { p_slug: campaign.slug });
  setBusy(false);
  if (error || !(data as any)?.success) {
    setToast((data as any)?.error === "campaign_expired"
      ? "This offer has ended."
      : "Couldn't unlock. Please try again.");
    return;
  }
  await refresh();     // reloads store.unlocked → cards flip to "Listen"
}
```

`refresh` is already exposed by the store
([lib/store.tsx](lib/store.tsx) — `refresh: load`), and `isBookUnlocked(id)`
drives the Listen state. So after one `refresh()` every card updates and the
book is in the Library.

One **Unlock** button per card is simplest and matches the owner's description
("press the unlock button under the book"), but the RPC unlocks the whole
campaign — so pressing any one of them flips all of them to **Listen**. If you
prefer, also add a single prominent "Unlock all N books free" button above the
grid; it calls the same RPC.

### 5.6 Important detail — the signup return hop

`/signup` posts to `/api/auth/register`, then **redirects to `/login` carrying
`?next=`**, and the login page does `window.location.href = next`. So
`?next=/c/karachi-book-fair` already lands the user back on the campaign page
after signing up. **Verify this works before writing any new redirect code** —
it very likely needs none.

---

## 6. Admin panel section (prompt for the admin-panel developer)

The admin panel is a **separate app** on the same Supabase project. Add one
section, **"QR Campaigns"**, modelled on the existing "Hero Featured Book"
section (see [db/admin-hero-feature-prompt.md](db/admin-hero-feature-prompt.md)).

**List view** — all rows of `public.campaigns`: slug, heading, deadline,
`is_active`, and the unlock count from `campaign_unlocks`. Plus a "Copy link"
button giving `https://<campaign-domain>/c/<slug>`.

**Edit form:**

| Field | Control | Notes |
|---|---|---|
| `slug` | text | lowercase, `a-z0-9-` only. **Warn loudly before changing it** — printed QR codes point at the old slug and will 404. |
| `heading` | text | required. The big prominent title. |
| `subheading` | text | **optional, blank by default.** Empty = the site renders nothing. |
| `deadline` | datetime | with timezone; blank = no countdown, never expires. |
| `expired_message` | text | default `This offer has ended.` |
| `is_active` | toggle | off = the public page 404s. |
| **Books** | picker | search published books; **2 minimum, 3 maximum**; drag to reorder → writes `campaign_books.sort_order`. |

Validation the panel must enforce:
- at most 3 books (the RPC also caps at 3, but tell the admin, don't silently drop),
- warn if a chosen book has **no chapter with `is_preview = true`** — the Sample
  button will be dead for it,
- unique slug.

Also useful: a **QR preview + PNG download** for the campaign URL, so the
pamphlet designer can grab it straight from the panel.

---

## 7. The QR code itself

**The owner is not deploying the QR** — they will generate it and hand it to the
printer. So there is nothing to build here. Two things only:

**1. The URL to encode.** Whatever the campaign page's final address is:

```
https://zarasuno.app/c/karachi-book-fair
```

If you later want a shorter printed URL, add a rewrite in
[next.config.mjs](next.config.mjs) — no new route, no new deploy target:

```js
async rewrites() {
  return [{ source: "/kbf", destination: "/c/karachi-book-fair" }];
}
```

**2. Generate the PNG.** Any QR generator works. Give the printer a high-res
PNG or SVG.

**Printing notes to pass along:** include `https://` in the encoded text; keep
the URL short so the QR stays low-density and scans off paper; error correction
level **M** or **Q**; print at **2.5 cm or larger**; and **print the URL as text
under the QR** as a fallback. Test the real printed pamphlet with 2–3 phones
before the fair.

**Don't** point the QR at a third-party shortener — if it goes down or is
blocked, every printed pamphlet is dead. A rewrite on your own domain gives the
same shortness with no third party.

## 8. Build order

**Database is done first and separately** — [db/qr-campaigns.sql](db/qr-campaigns.sql)
STEP 1–9. Already verified against the live project; nothing to figure out.

Then the website, in this order:

1. `lib/types.ts` + `lib/queries.ts` → `Campaign`, `getCampaign`
   (include `preview_chapter_id` per book so Sample can reuse `/api/audio`).
2. `components/CampaignBookCard.tsx` (fork of `BookCard`, no coin price, larger).
3. `components/CampaignClient.tsx` (countdown → sample → unlock → Listen).
4. `app/c/[slug]/page.tsx`.
5. Run every acceptance test in §9, signed out, in incognito.
6. Generate the QR from the final URL (§7) and test the printed pamphlet.
7. Hand §6 to the admin-panel developer.

---

## 9. Acceptance tests

Run these in a **fresh incognito window**, signed out:

1. `/c/karachi-book-fair` → heading, optional subheading, red countdown ticking,
   2 large cards, **no coin price anywhere**, `Audiobook` badge present.
2. **Sample** on book 1 → audio plays inline, no navigation, no sign-in.
   Press Sample on book 2 → book 1 stops, book 2 plays.
3. **Unlock** → `/signup?next=%2Fc%2Fkarachi-book-fair`. Complete signup →
   **you land back on `/c/karachi-book-fair`**, signed in.
4. **Unlock** again → both buttons become **Listen**; no coins were deducted
   (check `profiles.coin_balance` is unchanged and `transactions` has no new
   `spend` row).
5. **Listen** → `/book/[id]`, the normal page, full audio plays past the preview
   chapter.
6. `/library` → **Unlocked** tab lists both books.
7. `book_unlocks` has 2 rows for this user with `unlock_method = 'campaign'`,
   `coins_spent = 0`.
8. Set `deadline` to the past → page shows the expired message, Unlock is
   disabled, **and** calling the RPC directly returns `campaign_expired`.
9. Set `is_active = false` → the page 404s.
10. `/c/does-not-exist` → 404.
11. A user who already owned one of the books → unlocking does not error and
    they end with both.

---

## 10. One-paragraph prompt (paste into another Claude Code session)

> In this Next.js 14 + Supabase repo, build a QR-code campaign landing page at
> `/c/[slug]`. Read `QR_CAMPAIGN_FEATURE.md` in the repo root first — it has the
> full spec, the file list, and the acceptance tests. **The database side is
> already done**: `db/qr-campaigns.sql` has been run on the live Supabase
> project, so the `campaigns` / `campaign_books` / `campaign_unlocks` tables and
> the `unlock_campaign(p_slug text)` RPC already exist, and a campaign with slug
> `karachi-book-fair` is seeded — write no SQL, just read from those. Build it
> inside this repo (not a new one) against the existing Supabase project.
> Reuse the existing `book_unlocks` table, the existing `/api/audio` signed-URL
> route for preview chapters, the existing `?next=` signup redirect convention,
> and the existing brand palette and `btn-gold` / `btn-green` / `display`
> classes — define no new colours. The page shows an admin-editable prominent
> heading, an optional smaller subheading, a large red countdown to the
> deadline, and 2–3 large book cards side by side showing cover, title,
> subtitle, author and the Audiobook badge but **no coin price**, each with a
> Sample button that plays the preview chapter inline and an Unlock button.
> Unlock sends signed-out visitors to `/signup?next=/c/<slug>` and, once signed
> in, calls the `unlock_campaign(p_slug)` RPC which grants free lifetime access
> with `unlock_method = 'campaign'` and `coins_spent = 0`; afterwards the
> buttons read Listen and link to `/book/[id]`, and the books appear in
> Library → Unlocked. Enforce the deadline server-side in the RPC, not only in
> the UI. Then run every test in §9 of the spec and report the results.
