# Admin Panel — "Announcement Bar" section (build prompt)

**Written for:** the Claude Code session / developer working on the **ZaraSuno
admin panel** (a separate app from the public website).

Paste this whole file as your task. It describes ONE new section that controls
the scrolling announcement strip at the very top of the public website.

---

## Context

The public website already renders the bar. It is a strip above the site
header whose text scrolls continuously (a marquee). It is live on
**https://www.zarasuno.app**.

It reads from `public.announcements` in the same Supabase project the admin
panel already uses. **The website needs no changes for this work** — you are
only building the UI that edits those rows.

Today the only way to change the text is to run SQL in the Supabase dashboard,
which is not something the client should be doing. **Replace that with a form.**

Use the admin panel's existing Supabase client, auth, layout, form components
and styling. **Do not invent a new design language, and do not change the
database schema.**

---

## The table (already exists — do not create or alter it)

`public.announcements`

| column | type | notes |
|---|---|---|
| `id` | uuid pk | auto |
| `message` | text **not null** | the scrolling text |
| `link_url` | text, nullable | optional. If set, the whole bar becomes a link. Use a site-relative path like `/c/karachi-book-fair` |
| `link_label` | text, nullable | optional little pill after the text, e.g. "See offer" |
| `bg_color` | text not null | `'brand'` (green), `'gold'`, or `'dark'`. Default `'brand'` |
| `speed_seconds` | integer not null | one full loop in seconds. Default `28`. Lower = faster. The site clamps to a minimum of 8 |
| `is_dismissible` | boolean not null | default `false`. If true the visitor gets an ✕ and it stays hidden **for that message** |
| `starts_at` | timestamptz, nullable | `null` = show immediately |
| `ends_at` | timestamptz, nullable | `null` = never expires |
| `is_active` | boolean not null | default `true` |
| `sort_order` | integer not null | default `0` |
| `created_at` / `updated_at` | timestamptz | auto (trigger keeps `updated_at`) |

### Which row the website shows

Exactly **one**: the first row that is `is_active = true` **and** inside its
schedule window (`starts_at` null or past, `ends_at` null or future), ordered
by `sort_order` ascending, then `created_at` descending.

**Make this visible in the UI** — if several rows are active, the admin must be
able to tell which one is actually live. Show a clear **"Live now"** badge on
that row, and grey out the others.

### RLS — already configured

Writes require `public.is_admin()` (checks `profiles.role = 'admin'`). If the
panel signs in as an admin user, or uses the service-role key, writes just work.
No RLS changes needed.

---

## What to build

A section called **"Announcement Bar"**.

### Simple mode (make this the default view)

The client's real need is "change the text". So the first thing on screen
should be the live announcement's **message** in a textarea, with a **Save**
button. Nothing else required.

Everything below is secondary — put it under the message, or behind a
"More options" toggle.

| Field | Control | Notes |
|---|---|---|
| **Message** | textarea, 2–3 rows | required. Trim whitespace. Keep it short — it scrolls, so ~120 characters reads best. Show a character count and a gentle warning past 150 |
| **Link** | text | optional. Accept a path (`/c/karachi-book-fair`) or a full URL. Validate that it starts with `/` or `https://`. Empty must save as **`null`**, not `""` |
| **Link label** | text | optional, short (≤ 20 chars). Empty saves as `null` |
| **Colour** | 3 swatches | `brand` green / `gold` / `dark`. Show the actual colours, not the words alone |
| **Speed** | slider or number | 8–60 seconds, default 28. Label it "Slower ← → Faster" since a *lower* number means faster — the raw number is confusing on its own |
| **Dismissible** | toggle | default off. Hint: "Lets visitors close the bar. It stays closed for them until you change the message." |
| **Schedule** | two date-time pickers | both optional, Pakistan time (UTC+5). Add a "Show immediately / never expires" default. Validate `ends_at` is after `starts_at` |
| **Active** | toggle | default on |

### Live preview — please include this

Above the form, render a **working preview** of the bar: the chosen colour, the
message actually scrolling at the chosen speed. The client is picking a scroll
speed and a colour; a static mock does not tell them what they are choosing.

A minimal version of the website's own implementation:

```html
<div class="overflow-hidden" style="background:#0B5D4B;color:#fff">
  <div class="marquee" style="animation-duration:28s">
    <span>MESSAGE&nbsp;&nbsp;·&nbsp;&nbsp;MESSAGE&nbsp;&nbsp;·&nbsp;&nbsp;</span>
    <span>MESSAGE&nbsp;&nbsp;·&nbsp;&nbsp;MESSAGE&nbsp;&nbsp;·&nbsp;&nbsp;</span>
  </div>
</div>
```

```css
.marquee { display:flex; white-space:nowrap; width:max-content;
           animation:marquee-scroll linear infinite; }
@keyframes marquee-scroll { from{transform:translateX(0)} to{transform:translateX(-50%)} }
```

The content is duplicated and the track moves `-50%`, which is what makes the
loop seamless. Keep that trick in the preview or it will look wrong.

Colours: `brand` `#0B5D4B` (white text), `gold` gradient
`linear-gradient(135deg,#E4C169,#D9A94C,#C0902F)` (dark `#031d18` text),
`dark` `#031D18` (white text).

### History / multiple announcements (optional but useful)

A list of all rows, newest first, with the **"Live now"** badge, an Active
toggle, Edit and Delete. This lets the client prepare the next announcement
before the current one ends, and reuse old ones.

If you build the list, a **"New announcement"** button opens the same form
empty, and new rows should default to `is_active = false` so nothing goes live
by accident.

---

## Validation summary

- `message` required, trimmed, not empty
- `link_url` must start with `/` or `https://`; empty → `null`
- `link_label` empty → `null`
- `speed_seconds` between 8 and 60
- `ends_at` after `starts_at` when both set
- `bg_color` must be one of `brand`, `gold`, `dark`

## Do NOT

- Do not change the `announcements` schema
- Do not add HTML into `message` — the website renders it as plain text, so
  tags would show up literally as characters
- Do not delete rows automatically when they expire; let the admin decide

---

## How to verify when you are done

1. Change the message, save, then reload **https://www.zarasuno.app** → the new
   text scrolls at the top. (The page renders per request, so there is nothing
   to redeploy or purge.)
2. Change the colour to `gold` → the bar turns golden with dark text.
3. Set speed to 12 → it visibly scrolls faster.
4. Set a link and a label → clicking the bar navigates there.
5. Clear the link → the bar is no longer clickable.
6. Turn Active off → the bar disappears from the website entirely.
7. Set `starts_at` to tomorrow → the bar disappears until then.
8. Open `/login` on the website → the bar is **not** there (by design: the
   auth pages and the player are kept distraction-free).
