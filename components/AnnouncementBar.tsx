"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { X, Sparkles } from "lucide-react";
import type { Announcement } from "@/lib/types";
import { cn } from "@/lib/utils";

// Scrolling announcement strip that sits above the site header.
// The text is duplicated and the track translated -50%, so the loop is
// seamless — no gap, no jump. Animation is pure CSS (see globals.css), so it
// keeps running without JavaScript work on every frame.

const THEME: Record<string, string> = {
  brand: "bg-brand text-white",
  gold: "bg-gold-grad text-brand-900",
  dark: "bg-brand-900 text-white",
};

export default function AnnouncementBar({ announcement }: { announcement: Announcement | null }) {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);

  // Remember a dismissal for this message only. Change the text and it
  // comes back for everyone.
  const storageKey = announcement ? `zs-ann-${announcement.id}` : "";

  useEffect(() => {
    if (!announcement?.is_dismissible || !storageKey) return;
    try {
      if (window.localStorage.getItem(storageKey) === "1") setHidden(true);
    } catch {
      /* private mode — just show it */
    }
  }, [announcement?.is_dismissible, storageKey]);

  // Hide wherever the header itself is hidden: the auth pages and the
  // full-screen player are deliberately distraction-free.
  const hideHere =
    pathname?.endsWith("/listen") ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/reset-password";

  if (!announcement || hidden || hideHere) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      /* ignore */
    }
  };

  const theme = THEME[announcement.bg_color] ?? THEME.brand;

  // One unit of the message. Repeated so the strip is never empty on wide
  // screens, then the whole track is duplicated for the seamless loop.
  const unit = (
    <span className="flex shrink-0 items-center">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex shrink-0 items-center">
          <Sparkles className="mx-4 h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="whitespace-nowrap text-[13px] font-semibold tracking-wide sm:text-sm">
            {announcement.message}
          </span>
          {announcement.link_label && (
            <span className="ml-3 whitespace-nowrap rounded-full bg-white/20 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider">
              {announcement.link_label}
            </span>
          )}
        </span>
      ))}
    </span>
  );

  const strip = (
    <div className="flex w-full items-center overflow-hidden">
      <div
        className="marquee-track flex items-center"
        style={{ animationDuration: `${Math.max(8, announcement.speed_seconds)}s` }}
      >
        {unit}
        {/* duplicate — the -50% translate lands exactly on this copy */}
        <span aria-hidden="true" className="flex shrink-0 items-center">
          {unit}
        </span>
      </div>
    </div>
  );

  return (
    <div className={cn("relative z-50 w-full", theme)}>
      <div className="flex items-center">
        {announcement.link_url ? (
          <Link
            href={announcement.link_url}
            className="min-w-0 flex-1 py-2 transition hover:brightness-110"
            aria-label={announcement.message}
          >
            {strip}
          </Link>
        ) : (
          <div className="min-w-0 flex-1 py-2">{strip}</div>
        )}

        {announcement.is_dismissible && (
          <button
            onClick={dismiss}
            aria-label="Dismiss announcement"
            className="mr-2 grid h-7 w-7 shrink-0 place-items-center rounded-full transition hover:bg-black/15"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
