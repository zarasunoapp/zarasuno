"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, CheckCircle2 } from "lucide-react";
import type { Campaign, CampaignBook } from "@/lib/types";
import { useStore } from "@/lib/store";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import CampaignBookCard from "@/components/CampaignBookCard";

// QR campaign landing page. Everything here is additive — it reuses the
// existing /api/audio route, the existing ?next= signup convention, the
// existing store, and the existing brand palette.

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default function CampaignClient({ campaign }: { campaign: Campaign }) {
  const { ready, signedIn, isBookUnlocked, refresh } = useStore();
  const supabase = createClient();

  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // ---- countdown -----------------------------------------------------------
  // Starts as null so the server render and the first client render agree
  // (otherwise React logs a hydration mismatch).
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!campaign.deadline) return;
    const end = new Date(campaign.deadline).getTime();
    const tick = () => setRemaining(Math.max(0, end - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [campaign.deadline]);

  const expired = remaining !== null && remaining <= 0;

  // ---- toast auto-dismiss --------------------------------------------------
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---- stop audio when leaving ---------------------------------------------
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  // ---- sample playback (one shared audio element) --------------------------
  const playSample = useCallback(async (book: CampaignBook) => {
    if (!audioRef.current) audioRef.current = new Audio();
    const el = audioRef.current;

    if (playing === book.id) {
      el.pause();
      setPlaying(null);
      return;
    }
    if (!book.preview_chapter_id) {
      setToast("No sample available for this book yet.");
      return;
    }

    el.pause();
    setPlaying(null);
    try {
      const res = await fetch(`/api/audio?chapter=${book.preview_chapter_id}`);
      const data = await res.json();
      if (!res.ok || !data?.url) {
        setToast("Couldn't load the sample. Please try again.");
        return;
      }
      el.src = data.url;
      el.onended = () => setPlaying(null);
      await el.play();
      setPlaying(book.id);
    } catch {
      setToast("Couldn't load the sample. Please try again.");
    }
  }, [playing]);

  // ---- unlock --------------------------------------------------------------
  const unlock = useCallback(async () => {
    // signed out → signup, then come back here (existing ?next= convention)
    if (!signedIn) {
      window.location.href = `/signup?next=${encodeURIComponent(`/c/${campaign.slug}`)}`;
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("unlock_campaign", { p_slug: campaign.slug });
    setBusy(false);

    const res = data as { success?: boolean; error?: string; unlocked?: number } | null;
    if (error || !res?.success) {
      setToast(
        res?.error === "campaign_expired" ? "This offer has ended."
        : res?.error === "campaign_not_found" ? "This offer is no longer available."
        : "Couldn't unlock. Please try again."
      );
      return;
    }
    await refresh(); // reloads store.unlocked → every card flips to "Listen"
    setToast(
      res.unlocked && res.unlocked > 0
        ? `Unlocked! ${res.unlocked} ${res.unlocked === 1 ? "book is" : "books are"} now in your library.`
        : "These books are already in your library."
    );
  }, [signedIn, supabase, campaign.slug, refresh]);

  // ---- countdown display ---------------------------------------------------
  const cd = (() => {
    if (remaining === null) return null;
    const s = Math.floor(remaining / 1000);
    return {
      d: Math.floor(s / 86400),
      h: Math.floor((s % 86400) / 3600),
      m: Math.floor((s % 3600) / 60),
      s: s % 60,
    };
  })();

  const cols = campaign.books.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2";

  return (
    <div className="min-h-screen bg-ivory">
      <div className="mx-auto max-w-5xl px-4 py-12 pb-28 sm:px-6 md:pb-16">
        {/* heading */}
        <div className="text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-gold-100 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-gold-600 ring-1 ring-gold-200">
            <Sparkles className="h-3.5 w-3.5" /> Limited offer
          </span>

          <h1 className="display mt-5 text-4xl text-brand-900 sm:text-5xl lg:text-6xl">
            {campaign.heading}
          </h1>

          {campaign.subheading && (
            <p className="mx-auto mt-4 max-w-2xl text-base text-gray-600 sm:text-lg">
              {campaign.subheading}
            </p>
          )}
        </div>

        {/* countdown — large and red */}
        {campaign.deadline && (
          <div className="mt-8 text-center">
            {expired ? (
              <p className="display text-3xl font-extrabold text-red-600 sm:text-4xl">
                {campaign.expired_message}
              </p>
            ) : cd ? (
              <>
                <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-gray-500">
                  Offer ends in
                </p>
                <p className="display mt-2 text-4xl font-extrabold tabular-nums text-red-600 sm:text-6xl">
                  {cd.d}d : {pad(cd.h)}h : {pad(cd.m)}m : {pad(cd.s)}s
                </p>
              </>
            ) : (
              // reserve the space so the layout doesn't jump on hydration
              <div className="h-[72px] sm:h-[96px]" aria-hidden />
            )}
          </div>
        )}

        {/* books */}
        <div className={cn("mt-10 grid justify-items-center gap-6", cols)}>
          {campaign.books.map((book) => (
            <CampaignBookCard
              key={book.id}
              book={book}
              unlocked={ready && signedIn && isBookUnlocked(book.id, book.is_free)}
              playing={playing === book.id}
              busy={busy}
              expired={expired}
              onSample={() => playSample(book)}
              onUnlock={unlock}
            />
          ))}
        </div>

        {campaign.books.length === 0 && (
          <p className="mt-10 text-center text-gray-400">
            No books have been added to this offer yet.
          </p>
        )}

        {/* helper line */}
        {!expired && campaign.books.length > 0 && (
          <p className="mt-10 text-center text-sm text-gray-500">
            {signedIn
              ? "Unlocking is free — these books stay in your library forever."
              : "Listen to a sample free. Create an account to unlock both books at no cost."}
          </p>
        )}
      </div>

      {/* toast */}
      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <div className="flex items-center gap-2 rounded-full bg-brand-900 px-5 py-3 text-sm font-medium text-white shadow-glow">
            <CheckCircle2 className="h-4 w-4 text-gold-300" />
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
