"use client";

import Link from "next/link";
import Image from "next/image";
import {
  Play, Pause, Lock, Headphones, Lightbulb, BookOpen, Clock, Check, Loader2,
} from "lucide-react";
import type { CampaignBook } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";

// FORK of components/BookCard.tsx for the QR campaign landing page.
// Differences, on purpose:
//   • larger (2–3 cards on a page, not a 10-card scroller)
//   • NO coin price / "Free" pill — never show a price on an offer page
//   • no favourite heart (visitors are usually signed out)
//   • adds the Sample + Unlock/Listen buttons underneath
// BookCard.tsx itself is untouched so the homepage and /explore keep their prices.

const TYPE_BADGE = {
  summary: { label: "Summary", icon: Lightbulb, cls: "bg-brand-50 text-brand-700 ring-brand-100" },
  audiobook: { label: "Audiobook", icon: Headphones, cls: "bg-gold-100 text-gold-600 ring-gold-200" },
  ebook: { label: "eBook", icon: BookOpen, cls: "bg-clay-100 text-brand-900 ring-clay-200" },
} as const;

export default function CampaignBookCard({
  book,
  unlocked,
  playing,
  busy,
  expired,
  onSample,
  onUnlock,
}: {
  book: CampaignBook;
  unlocked: boolean;
  playing: boolean;
  busy: boolean;
  expired: boolean;
  onSample: () => void;
  onUnlock: () => void;
}) {
  const badge = TYPE_BADGE[book.book_type as keyof typeof TYPE_BADGE] ?? TYPE_BADGE.audiobook;
  const BadgeIcon = badge.icon;

  return (
    <div className="w-full max-w-sm">
      <div className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white p-2.5 shadow-card ring-1 ring-black/5 transition-all duration-300 hover:-translate-y-1 hover:shadow-cardHover">
        {/* cover */}
        <Link href={`/book/${book.id}`} className="block">
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-gray-100">
            <Image
              src={book.cover_url}
              alt={book.title}
              fill
              sizes="(max-width: 640px) 90vw, 360px"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            {unlocked && (
              <span className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold text-white shadow">
                <Check className="h-3 w-3" /> Unlocked
              </span>
            )}
          </div>
        </Link>

        {/* text */}
        <div className="flex flex-1 flex-col px-1.5 pb-1 pt-3">
          <Link href={`/book/${book.id}`}>
            <h3 className="line-clamp-2 text-lg font-bold leading-tight text-gray-900 transition-colors group-hover:text-brand-700 sm:text-xl">
              {book.title}
            </h3>
          </Link>
          {book.subtitle && (
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-gray-500">{book.subtitle}</p>
          )}
          {book.author_name && (
            <p className="mt-1 truncate text-sm font-semibold text-gray-600">{book.author_name}</p>
          )}

          {/* type badge + duration — NO coin price here, by design */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1", badge.cls)}>
              <BadgeIcon className="h-3.5 w-3.5" /> {badge.label}
            </span>
            {book.duration_seconds > 0 && (
              <span className="flex items-center gap-1 text-[11px] font-medium text-gray-500">
                <Clock className="h-3.5 w-3.5" /> {formatDuration(book.duration_seconds)}
              </span>
            )}
          </div>

          {/* actions */}
          <div className="mt-4 flex flex-col gap-2">
            <button
              onClick={onSample}
              disabled={!book.preview_chapter_id}
              className="btn-green flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {playing ? (
                <><Pause className="h-4 w-4 fill-current" /> Pause sample</>
              ) : (
                <><Play className="h-4 w-4 translate-x-0.5 fill-current" /> Play sample</>
              )}
            </button>

            {unlocked ? (
              <Link
                href={`/book/${book.id}`}
                className="btn-gold flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold"
              >
                <Headphones className="h-4 w-4" /> Listen
              </Link>
            ) : expired ? (
              <button
                disabled
                className="flex cursor-not-allowed items-center justify-center gap-2 rounded-full bg-gray-200 px-5 py-3 text-sm font-semibold text-gray-500"
              >
                <Lock className="h-4 w-4" /> Offer ended
              </button>
            ) : (
              <button
                onClick={onUnlock}
                disabled={busy}
                className="btn-gold flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold disabled:opacity-60"
              >
                {busy ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Unlocking…</>
                ) : (
                  <><Lock className="h-4 w-4" /> Unlock free</>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
