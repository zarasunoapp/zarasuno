import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { convertedPrice } from "@/lib/pricing";
import type {
  Author, Book, Category, Subcategory, Chapter, CoinPackage, PaymentConfig,
  Campaign, CampaignBook, Announcement,
} from "@/lib/types";

// Server-side data access for ZaraSuno. Reads run with the anon key under RLS.

// Deterministic display rating (schema has no rating column).
function ratingFor(listen: number, id: string) {
  const h = id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return Math.min(5, 4.4 + ((h + listen) % 6) / 10);
}

function mapBook(row: any): Book {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    cover_url: row.cover_url || `https://picsum.photos/seed/${row.id}/600/600`,
    author_id: row.author_id,
    subcategory_id: row.subcategory_id,
    language_code: row.language_code,
    coin_price: row.coin_price,
    is_free: row.is_free,
    is_locked: row.is_locked,
    duration_seconds: row.duration_seconds ?? 0,
    book_type: row.book_type ?? "audiobook",
    ebook_file: row.metadata?.ebook_file ?? null,
    chapter_count: row.chapter_count ?? 0,
    listen_count: row.listen_count ?? 0,
    is_book_of_month: row.is_book_of_month ?? false,
    is_book_of_day: row.is_book_of_day ?? false,
    is_recommended: row.is_recommended ?? false,
    is_top_selling: row.is_top_selling ?? false,
    is_published: row.is_published,
    created_at: row.created_at,
    rating: ratingFor(row.listen_count ?? 0, row.id),
    author_name: row.authors?.name,
    category_name: row.subcategories?.categories?.name,
  };
}

// books now has multiple author FKs (author_id, author_2_id…), so the authors
// embed must be disambiguated to the primary author FK or PostgREST errors.
const BOOK_SELECT =
  "*, authors!books_author_id_fkey(name), subcategories(name, category_id, categories(name))";

// cache(): the home page needs the catalogue and getHomeSections needs it too.
// Without this the same query ran twice per render. React dedupes it per request.
export const getAllBooks = cache(async function getAllBooks(): Promise<Book[]> {
  const db = createClient();
  const { data } = await db.from("books").select(BOOK_SELECT).eq("is_published", true);
  return (data ?? []).map(mapBook);
});

export interface HeroFeature {
  book_id: string;
  title: string;
  author_name: string | null;
  cover_url: string;
  sample_audio_url: string | null;
  sample_label: string;
}

// Admin-managed book shown inside the landing-hero phone (real book + ~1-min
// audio sample). Returns the first active row, or null to fall back to a cover.
export async function getHeroFeature(): Promise<HeroFeature | null> {
  const db = createClient();
  const { data } = await db
    .from("hero_features")
    .select("book_id, sample_audio_url, sample_label, books(title, cover_url, authors!books_author_id_fkey(name))")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data || !data.book_id || !(data as any).books) return null;
  const b: any = (data as any).books;
  return {
    book_id: data.book_id,
    title: b.title,
    author_name: b.authors?.name ?? null,
    cover_url: b.cover_url || `https://picsum.photos/seed/${data.book_id}/600/600`,
    sample_audio_url: (data as any).sample_audio_url ?? null,
    sample_label: (data as any).sample_label ?? "Free 1-min sample",
  };
}

export interface PopularAuthor {
  id: string;
  name: string;
  avatar_url: string | null;
  book_count: number;
}

// Every author who has at least one published book (as primary OR co-author),
// ranked by total listens then book count.
export async function getPopularAuthors(): Promise<PopularAuthor[]> {
  const db = createClient();
  const { data: books } = await db
    .from("books")
    .select("author_id, author_2_id, author_3_id, author_4_id, listen_count")
    .eq("is_published", true);
  const agg: Record<string, { count: number; listens: number }> = {};
  for (const b of books ?? []) {
    const ids = new Set([b.author_id, b.author_2_id, b.author_3_id, b.author_4_id].filter(Boolean));
    for (const id of ids) {
      agg[id] = agg[id] || { count: 0, listens: 0 };
      agg[id].count += 1;
      agg[id].listens += b.listen_count ?? 0;
    }
  }
  const ids = Object.keys(agg);
  if (!ids.length) return [];
  const { data: authors } = await db.from("authors").select("id, name, avatar_url").in("id", ids);
  return (authors ?? [])
    .map((a: any) => ({ id: a.id, name: a.name, avatar_url: a.avatar_url ?? null, book_count: agg[a.id].count, listens: agg[a.id].listens }))
    .sort((x: any, y: any) => y.listens - x.listens || y.book_count - x.book_count)
    .slice(0, 20)
    .map(({ id, name, avatar_url, book_count }: any) => ({ id, name, avatar_url, book_count }));
}

// Every author with at least one published book, sorted A→Z by name — for the
// "Browse by author" page (grouped alphabetically).
export async function getAllAuthors(): Promise<PopularAuthor[]> {
  const db = createClient();
  const { data: books } = await db
    .from("books")
    .select("author_id, author_2_id, author_3_id, author_4_id")
    .eq("is_published", true);
  const count: Record<string, number> = {};
  for (const b of books ?? []) {
    const ids = new Set([b.author_id, b.author_2_id, b.author_3_id, b.author_4_id].filter(Boolean));
    for (const id of ids) count[id] = (count[id] || 0) + 1;
  }
  const ids = Object.keys(count);
  if (!ids.length) return [];
  const { data: authors } = await db.from("authors").select("id, name, avatar_url").in("id", ids);
  return (authors ?? [])
    .map((a: any) => ({ id: a.id, name: a.name, avatar_url: a.avatar_url ?? null, book_count: count[a.id] }))
    .sort((x: any, y: any) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }));
}

export async function getBooksByAuthor(authorId: string): Promise<Book[]> {
  const db = createClient();
  const { data } = await db
    .from("books")
    .select(BOOK_SELECT)
    .or(`author_id.eq.${authorId},author_2_id.eq.${authorId},author_3_id.eq.${authorId},author_4_id.eq.${authorId}`)
    .eq("is_published", true);
  return (data ?? []).map(mapBook);
}

export const getCategories = cache(async function getCategories(): Promise<Category[]> {
  const db = createClient();
  const { data } = await db.from("categories").select("*").eq("is_active", true).order("sort_order");
  return (data ?? []).map((c: any) => ({
    id: c.id, name: c.name, slug: c.slug, icon: c.icon_url || "📚",
    sort_order: c.sort_order, is_active: c.is_active,
  }));
});

export const getSubcategories = cache(async function getSubcategories(): Promise<Subcategory[]> {
  const db = createClient();
  const { data } = await db.from("subcategories").select("*").eq("is_active", true).order("sort_order");
  return (data ?? []).map((s: any) => ({
    id: s.id, category_id: s.category_id, name: s.name, slug: s.slug,
    sort_order: s.sort_order, is_active: s.is_active,
  }));
});

export interface FeaturedBook {
  id: string;
  book_id: string | null;
  title: string | null;
  image_url: string;
  sort_order: number;
}

// Admin-managed Featured Books band — images only, ordered by sort_order.
export async function getFeaturedBooks(): Promise<FeaturedBook[]> {
  const db = createClient();
  const { data } = await db
    .from("featured_books")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  return (data ?? [])
    .filter((r: any) => r.image_url)
    .map((r: any) => ({
      id: r.id,
      book_id: r.book_id ?? null,
      title: r.title ?? null,
      image_url: r.image_url,
      sort_order: r.sort_order ?? 0,
    }));
}

export interface HomeSection {
  id: string;
  title: string;
  type: string;
  books: Book[];
}

// deterministic shuffle so a list is stable within a period but rotates by seed
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Row curation for Most Popular / Recently Added / Recommended:
//   • the first 4 slots are always audiobooks (never summaries),
//   • audiobooks keep their popularity/recency order,
//   • summaries are capped at ~15% of the row and sprinkled randomly after
//     slot 4 (excess summaries drop out — those rows are audiobook-first),
//   • everything else (ebooks) counts with the audiobooks.
// Deterministic per `seed` so it's stable within a week and rotates weekly.
function arrangeByType(list: Book[], seed: number): Book[] {
  if (list.length <= 1) return list;
  const summaries = list.filter((b) => b.book_type === "summary");
  const others = list.filter((b) => b.book_type !== "summary");
  if (!summaries.length || !others.length) return list;

  const maxSummaries = Math.floor(list.length * 0.15);
  if (maxSummaries <= 0) return others; // too short for any summary → audiobooks only

  const picked = seededShuffle(summaries, seed).slice(0, maxSummaries);

  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;

  const result = [...others]; // audiobooks, in order
  for (const sum of picked) {
    const minPos = Math.min(4, result.length); // never in the first 4
    const pos = minPos + Math.floor(rand() * (result.length - minPos + 1));
    result.splice(pos, 0, sum);
  }
  return result;
}

export async function getHomeSections(
  signedIn: boolean,
  selectedCategoryIds: string[] = [],
  selectedLanguageCodes: string[] = []
): Promise<HomeSection[]> {
  const db = createClient();
  const [{ data: carousels }, books] = await Promise.all([
    db.from("home_carousels").select("*").eq("is_active", true).order("sort_order"),
    getAllBooks(),
  ]);

  const byId = new Map(books.map((b) => [b.id, b]));
  const weekSeed = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000)); // changes weekly

  // Fetch the subcategories and EVERY manual/collection carousel's book list up
  // front, in parallel. These used to run one await at a time inside the loop
  // below, so each extra carousel added a full round-trip to the page's time to
  // first byte (with several manual carousels that was seconds, which is why
  // the feed appeared to fill in late).
  const list2 = carousels ?? [];
  const manualIds = list2.filter((c: any) => c.type === "manual").map((c: any) => c.id);
  const collectionIds = list2
    .filter((c: any) => c.type === "collection" && c.collection_id)
    .map((c: any) => c.collection_id);

  const [subs, manualRows, collectionRows] = await Promise.all([
    getSubcategories(),
    manualIds.length
      ? db.from("carousel_books").select("carousel_id, book_id, sort_order").in("carousel_id", manualIds).order("sort_order")
      : Promise.resolve({ data: [] as any[] }),
    collectionIds.length
      ? db.from("collection_books").select("collection_id, book_id, sort_order").in("collection_id", collectionIds).order("sort_order")
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const manualByCarousel = new Map<string, string[]>();
  for (const r of (manualRows as any).data ?? []) {
    const arr = manualByCarousel.get(r.carousel_id) ?? [];
    arr.push(r.book_id);
    manualByCarousel.set(r.carousel_id, arr);
  }
  const booksByCollection = new Map<string, string[]>();
  for (const r of (collectionRows as any).data ?? []) {
    const arr = booksByCollection.get(r.collection_id) ?? [];
    arr.push(r.book_id);
    booksByCollection.set(r.collection_id, arr);
  }

  const sections: HomeSection[] = [];
  for (const c of carousels ?? []) {
    if (c.requires_auth && !signedIn) continue;
    // language-gated carousels: hide from signed-in users who picked languages
    // that don't include this one (they still show for guests / no-pref users).
    if (c.type === "language" && signedIn && selectedLanguageCodes.length > 0 && c.language_code && !selectedLanguageCodes.includes(c.language_code)) continue;

    let list: Book[] = [];
    switch (c.type) {
      case "books_of_month":
        list = books.filter((b) => b.is_book_of_month || b.is_book_of_day);
        break;
      case "recently_added":
        list = [...books].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
        break;
      case "most_popular":
        list = [...books].sort((a, b) => b.listen_count - a.listen_count);
        break;
      case "recommended": {
        // based on the user's selected categories, randomised, rotating weekly
        if (selectedCategoryIds.length > 0) {
          const subIds = subs.filter((s) => selectedCategoryIds.includes(s.category_id)).map((s) => s.id);
          const pool = books.filter((b) => subIds.includes(b.subcategory_id));
          list = seededShuffle(pool.length ? pool : books.filter((b) => b.is_recommended), weekSeed);
        } else {
          list = books.filter((b) => b.is_recommended);
        }
        break;
      }
      case "top_selling":
        list = books.filter((b) => b.is_top_selling);
        break;
      case "category": {
        const subIds = subs.filter((s) => s.category_id === c.category_id).map((s) => s.id);
        list = books.filter((b) => subIds.includes(b.subcategory_id));
        break;
      }
      case "language":
        list = books.filter((b) => b.language_code === c.language_code);
        break;
      case "collection": {
        if (c.collection_id) {
          list = (booksByCollection.get(c.collection_id) ?? [])
            .map((id) => byId.get(id))
            .filter(Boolean) as Book[];
        }
        break;
      }
      case "manual": {
        list = (manualByCarousel.get(c.id) ?? [])
          .map((id) => byId.get(id))
          .filter(Boolean) as Book[];
        break;
      }
      default:
        list = books;
    }
    // audiobook-first curation (first 4 audiobooks, ≤15% summaries sprinkled after)
    if (list.length && (c.type === "most_popular" || c.type === "recently_added" || c.type === "recommended")) {
      list = arrangeByType(list, weekSeed);
    }
    // Recently Added shows the newest 50 (by created_at); others use their limit.
    const shown = c.type === "recently_added" ? 50 : (c.book_limit ?? 12);
    if (list.length) sections.push({ id: c.id, title: c.title, type: c.type, books: list.slice(0, shown) });
  }
  return sections;
}

export async function getBookById(id: string): Promise<Book | null> {
  const db = createClient();
  const { data } = await db.from("books").select(BOOK_SELECT).eq("id", id).maybeSingle();
  return data ? mapBook(data) : null;
}

export async function getAuthorById(id: string | null): Promise<Author | null> {
  if (!id) return null;
  const db = createClient();
  const { data } = await db.from("authors").select("*").eq("id", id).maybeSingle();
  return data ? { id: data.id, name: data.name, bio: data.bio, avatar_url: data.avatar_url } : null;
}

export async function getChaptersForBook(bookId: string): Promise<Chapter[]> {
  const db = createClient();
  const { data } = await db.from("chapters").select("*").eq("book_id", bookId).order("chapter_number");
  return (data ?? []).map((c: any) => ({
    id: c.id, book_id: c.book_id, chapter_number: c.chapter_number, title: c.title,
    audio_path: c.audio_path, duration_seconds: c.duration_seconds ?? 0, is_preview: c.is_preview ?? false,
  }));
}

export async function getCoinPackages(country?: string): Promise<CoinPackage[]> {
  const db = createClient();
  const { data } = await db.from("coin_packages").select("*").eq("is_active", true).order("sort_order");

  // per-country price overrides (falls back to the package's default price)
  const overrides: Record<string, { price: number; currency: string }> = {};
  if (country) {
    const { data: prices } = await db
      .from("coin_package_prices")
      .select("package_id, price, currency")
      .eq("country_code", country)
      .eq("is_active", true);
    for (const r of prices ?? []) overrides[r.package_id] = { price: Number(r.price), currency: r.currency };
  }

  return Promise.all((data ?? []).map(async (p: any, i: number) => {
    let price = Number(p.price);
    let currency = p.currency;
    if (overrides[p.id]) {
      price = overrides[p.id].price;
      currency = overrides[p.id].currency;
    } else if (country) {
      // no manual override → auto-convert at today's FX rate
      const c = await convertedPrice(Number(p.price), p.currency, country);
      price = c.price;
      currency = c.currency;
    }
    return {
      id: p.id, name: p.name, coin_amount: p.coin_amount, bonus_coins: p.bonus_coins ?? 0,
      price, currency, is_active: p.is_active, sort_order: p.sort_order, popular: i === 1,
    };
  }));
}

// Manual per-country override for a package (coin_package_prices), if any.
export async function countryPrice(
  db: ReturnType<typeof createClient>,
  packageId: string,
  country: string | null | undefined
): Promise<{ price: number; currency: string } | null> {
  if (!country) return null;
  const { data } = await db
    .from("coin_package_prices")
    .select("price, currency")
    .eq("package_id", packageId)
    .eq("country_code", country)
    .eq("is_active", true)
    .maybeSingle();
  return data ? { price: Number(data.price), currency: data.currency } : null;
}

// Server-side authoritative price for a package in a country: manual override
// first, else auto FX conversion, else the package's base price.
export async function priceForPackage(
  db: ReturnType<typeof createClient>,
  pkg: { id: string; price: number | string; currency: string },
  country: string | null | undefined
): Promise<{ price: number; currency: string }> {
  if (country) {
    const manual = await countryPrice(db, pkg.id, country);
    if (manual) return manual;
    return await convertedPrice(Number(pkg.price), pkg.currency, country);
  }
  return { price: Number(pkg.price), currency: pkg.currency };
}

export async function getPaymentConfigs(country: string): Promise<PaymentConfig[]> {
  const db = createClient();
  // Always keep the home (PK) local methods (JazzCash/EasyPaisa) available, plus
  // any methods for the visitor's own country — so IP geolocation never hides them.
  const countries = Array.from(new Set([country, "PK"]));
  const { data } = await db.from("payment_configs").select("*").eq("is_active", true).in("country", countries).order("sort_order");
  return (data ?? []).map((p: any) => ({
    id: p.id, country: p.country, provider: p.provider, display_name: p.display_name,
    description: p.description ?? "", account_details: p.account_details, qr_code_url: p.qr_code_url,
    is_active: p.is_active,
  }));
}

export async function getContentPage(slug: string) {
  const db = createClient();
  const { data } = await db.from("content_pages").select("*").eq("slug", slug).maybeSingle();
  return data
    ? { title: data.title as string, body: (data.body as string) ?? "", updated_at: data.updated_at as string | null }
    : null;
}

export interface Faq { id: string; question: string; answer: string }

export async function getFaqs(): Promise<Faq[]> {
  const db = createClient();
  const { data } = await db.from("faqs").select("*").eq("is_active", true).order("sort_order");
  return (data ?? []).map((f: any) => ({ id: f.id, question: f.question, answer: f.answer }));
}

export interface Testimonial {
  id: string;
  name: string;
  title: string | null;
  message: string;
  rating: number;
  avatar_url: string | null;
}

export async function getTestimonials(): Promise<Testimonial[]> {
  const db = createClient();
  const { data } = await db.from("testimonials").select("*").eq("is_active", true).order("sort_order", { ascending: true });
  return (data ?? []).map((t: any) => ({
    id: t.id, name: t.name, title: t.title ?? null, message: t.message,
    rating: t.rating ?? 5, avatar_url: t.avatar_url ?? null,
  }));
}

// Read an admin-controlled app_settings jsonb value by key (e.g. 'home_hero', 'brand').
export async function getAppSetting<T = any>(key: string): Promise<T | null> {
  const db = createClient();
  const { data } = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
  return (data?.value as T) ?? null;
}

export async function getSessionUser() {
  const db = createClient();
  const { data } = await db.auth.getUser();
  return data.user;
}

// ---------------------------------------------------------------------------
// QR CAMPAIGNS — /c/[slug] landing pages (see QR_CAMPAIGN_FEATURE.md)
// ---------------------------------------------------------------------------
// Public read: `campaigns` has RLS `using (is_active)` and `campaign_books`
// `using (true)`, so a signed-OUT visitor can load this. Each book carries its
// first is_preview chapter id, so the Sample button reuses /api/audio.
export async function getCampaign(slug: string): Promise<Campaign | null> {
  const db = createClient();

  // If the campaigns tables are missing (e.g. the migration has not been run
  // in this environment), fall back to "no campaign" -> 404, rather than
  // throwing and turning the whole route into a 500.
  const { data: c, error } = await db
    .from("campaigns")
    .select("id, slug, heading, subheading, deadline, expired_message")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();
  if (error || !c) return null;

  const { data: links } = await db
    .from("campaign_books")
    .select("book_id, sort_order")
    .eq("campaign_id", c.id)
    .order("sort_order")
    .limit(3);

  const ids = (links ?? []).map((l: any) => l.book_id);
  let books: CampaignBook[] = [];

  if (ids.length) {
    const [{ data: rows }, { data: previews }] = await Promise.all([
      db.from("books").select(BOOK_SELECT).in("id", ids).eq("is_published", true),
      db.from("chapters")
        .select("id, book_id, chapter_number")
        .in("book_id", ids)
        .eq("is_preview", true)
        .order("chapter_number"),
    ]);

    // first preview chapter per book
    const previewByBook = new Map<string, string>();
    for (const ch of previews ?? []) {
      if (!previewByBook.has(ch.book_id)) previewByBook.set(ch.book_id, ch.id);
    }

    const order = new Map<string, number>(
      ids.map((id: string, i: number) => [id, i] as [string, number])
    );
    books = (rows ?? [])
      .map((row: any): CampaignBook => ({
        ...mapBook(row),
        preview_chapter_id: previewByBook.get(row.id) ?? null,
      }))
      .sort((a: CampaignBook, b: CampaignBook) =>
        (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
      );
  }

  return {
    id: c.id,
    slug: c.slug,
    heading: c.heading,
    subheading: c.subheading,
    deadline: c.deadline,
    expired_message: c.expired_message ?? "This offer has ended.",
    books,
  };
}

// ---------------------------------------------------------------------------
// ANNOUNCEMENT BAR — scrolling strip above the header
// ---------------------------------------------------------------------------
// Returns the first active announcement that is within its schedule window,
// or null. Public read (RLS: using (is_active)), so signed-out visitors see it.
// Fails soft: if the table does not exist yet, the bar simply does not render.
export async function getAnnouncement(): Promise<Announcement | null> {
  const db = createClient();
  const nowIso = new Date().toISOString();

  const { data, error } = await db
    .from("announcements")
    .select("id, message, link_url, link_label, bg_color, speed_seconds, is_dismissible, starts_at, ends_at")
    .eq("is_active", true)
    .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
    .or(`ends_at.is.null,ends_at.gte.${nowIso}`)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data || !data.message) return null;

  return {
    id: data.id,
    message: data.message,
    link_url: data.link_url,
    link_label: data.link_label,
    bg_color: data.bg_color ?? "brand",
    speed_seconds: data.speed_seconds ?? 28,
    is_dismissible: !!data.is_dismissible,
  };
}
