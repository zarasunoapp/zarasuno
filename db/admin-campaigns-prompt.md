# Admin Panel — "Campaigns" tab (build prompt)

**Written for:** the Claude Code session / developer working on the **ZaraSuno
admin panel** (a separate app from the public website).

Paste this whole file as your task. It describes ONE new tab that lets an admin
run the QR campaign landing pages without touching SQL.

---

## Context you need

The public website already has the campaign feature live:

**https://www.zarasuno.app/c/karachi-book-fair**

A visitor scans a QR code on a printed pamphlet, lands on that page, plays a
free sample, signs up, and unlocks 2–3 books free. The page is driven entirely
by database rows — **the website needs no changes for this work.**

What is missing is an admin UI. Right now the only way to change the heading,
the deadline or the books is to run SQL in the Supabase dashboard, which is
not something the client should be doing. **Your job is to replace that with a
tab.**

Same Supabase project as the rest of the admin panel. Use the admin panel's
existing Supabase client, auth, layout, table/form components and styling —
**do not invent a new design language, and do not add a new database table.**

---

## The data model (already exists — do not create or alter it)

### `public.campaigns`

| column | type | notes |
|---|---|---|
| `id` | uuid pk | auto |
| `slug` | text **unique, not null** | the URL: `/c/<slug>` |
| `heading` | text **not null** | the big prominent title on the page |
| `subheading` | text, nullable | small description under it; `null` = hidden |
| `deadline` | timestamptz, nullable | drives the big red countdown; `null` = no countdown, never expires |
| `expired_message` | text | default `'This offer has ended.'` |
| `is_active` | boolean not null | default `true`; `false` = the public page 404s |
| `created_at` | timestamptz | auto |
| `updated_at` | timestamptz | auto (trigger) |

### `public.campaign_books`

| column | type | notes |
|---|---|---|
| `campaign_id` | uuid | FK → `campaigns.id`, `on delete cascade` |
| `book_id` | uuid | FK → `books.id`, `on delete cascade` |
| `sort_order` | integer | display order, 1-based |

Primary key is `(campaign_id, book_id)`, so **the same book cannot be added to
one campaign twice** — the insert will fail. Guard against it in the UI.

### `public.campaign_unlocks` (read-only for you)

| column | type | notes |
|---|---|---|
| `campaign_id` | uuid | FK |
| `user_id` | uuid | FK |
| `book_count` | integer | how many books that user got |
| `created_at` | timestamptz | |

Unique on `(campaign_id, user_id)` — one row per person, so
`count(*)` = how many people converted from the QR.

### RLS — already configured

Writes to all three tables require `public.is_admin()`, which checks
`profiles.role = 'admin'`. If the admin panel already signs in as an admin
user, **writes will just work**. If it uses the service-role key, they also
work. No RLS changes are needed.

---

## What to build

A new tab called **"Campaigns"**, placed alongside the panel's other tabs.

### 1. List view

Table of all rows in `campaigns`, newest first:

| Column | Content |
|---|---|
| Name | `heading` |
| Link | `/c/<slug>` as a clickable link to `https://www.zarasuno.app/c/<slug>`, plus a **Copy link** button |
| Deadline | formatted date-time; show **"Expired"** in red if past; **"No deadline"** if null |
| Books | count, e.g. `2 / 3` |
| Unlocks | `count(distinct user_id)` from `campaign_unlocks` — how many people used it |
| Active | toggle, writes `is_active` |
| | Edit / Delete buttons |

A **"New campaign"** button opens the same form, empty.

Delete must confirm first, and the confirm text should say that the public page
will stop working and any printed QR code pointing at it will break.

### 2. Create / edit form

| Field | Control | Rules |
|---|---|---|
| **Campaign name** | text | required → saves to `heading`. This is the big title on the page. |
| **Description** | textarea, 2 rows | optional → saves to `subheading`. Empty input must save as **`null`**, not `""`, so the website hides it. Show a hint: "Optional. Leave empty to hide." |
| **URL slug** | text | required, unique, lowercase `a-z0-9-` only. Auto-generate from the name while creating (e.g. "Karachi Book Fair" → `karachi-book-fair`), but let the admin override it. Show a live preview: `https://www.zarasuno.app/c/<slug>`. |
| **Deadline** | date-time picker | optional. Interpret as **Pakistan time (UTC+5)** and store as `timestamptz`. Add a "No deadline" checkbox that saves `null`. |
| **Expired message** | text | optional, default `This offer has ended.` |
| **Active** | toggle | default on |
| **Books** | picker — see below | **minimum 2, maximum 3** |

### 3. The book picker (the important part)

This is what the client actually wants: picking their own books.

- A search box that queries `books` on `title` (`ilike '%...%'`),
  filtered to `is_published = true`. Debounce it.
- Show each result with its **cover thumbnail, title and author name**
  (join `authors` on `books.author_id`) so the admin can tell books apart.
- Clicking a result adds it to the selected list. **Cap at 3** — once 3 are
  selected, disable adding and show "Maximum 3 books".
- The selected list is **reorderable by drag** (or simple up/down arrows —
  either is fine). The order maps to `sort_order`, 1-based, and it is the
  left-to-right order the books appear on the public page.
- Each selected book has a remove button.
- **Block saving with fewer than 2 books** — the page is designed for 2–3.
- Do not let the same book be added twice (the primary key forbids it).

#### Warn about missing samples

For each selected book, check whether it has a preview chapter:

```sql
select count(*) from chapters
 where book_id = :id and is_preview = true;
```

If that is **0**, show an amber warning next to the book:

> ⚠️ This book has no preview chapter — the "Play sample" button will not work
> for it on the campaign page.

Let them save anyway (it is their call), but make the warning clear. In
practice every published book currently has exactly one preview chapter, so
this should be rare — but it is the one thing that silently breaks the page.

### 4. Saving

Wrap the write so the books and the campaign cannot get out of sync:

1. `insert` or `update` the `campaigns` row.
2. `delete from campaign_books where campaign_id = <id>`.
3. `insert` the selected books with `sort_order` 1, 2, 3.

Replacing the rows wholesale is simplest and correct. **Important:** changing
the books does **not** take any books away from people who already unlocked
them — those live in `book_unlocks` and are permanent. You may want to say this
in the UI so the admin is not afraid to edit.

After saving, show the public link and a "View page" button.

### 5. QR code (nice to have)

On the list row and the edit form, show a **QR preview** of
`https://www.zarasuno.app/c/<slug>` with a **Download PNG** and **Download SVG**
button, so the client can hand the file straight to a printer without asking a
developer.

Any QR library is fine (e.g. `qrcode` on npm). Use error correction level
**M** or **Q** — the QR gets printed on paper and needs to survive it.

---

## Validation summary

- `heading` required
- `slug` required, unique, `^[a-z0-9-]+$` — **warn loudly when editing the slug
  of an existing campaign**: printed QR codes point at the old slug and will
  404 the moment it changes
- between **2 and 3** books
- empty description saves as `null`
- deadline optional; if set, treat input as UTC+5

## Do NOT

- Do not change the `campaigns`, `campaign_books` or `campaign_unlocks` schema
- Do not touch `book_unlocks`, `transactions`, or the `unlock_campaign()` RPC —
  those are the public site's unlock path and are already live and tested
- Do not add a coin price field — campaign books are always free, by design

---

## How to verify when you are done

1. Create a campaign with a name, a description, a deadline and 2 books.
2. Open `https://www.zarasuno.app/c/<your-slug>` in a private window →
   the name is the big heading, the description shows under it, a large red
   countdown ticks down, and both books appear with a working **Play sample**.
3. Edit the campaign: change the description, add a 3rd book, reorder them.
   Reload the public page → all three changes are visible. (The page renders per
   request, so there is nothing to redeploy or purge.)
4. Clear the description → it disappears from the public page.
5. Set the deadline to the past → the page shows the expired message.
6. Toggle Active off → the public page 404s.
7. Check the **Unlocks** column counts real people after someone unlocks.
