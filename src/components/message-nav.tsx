"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export type MessageNavProps = {
  newerHref: string | null;
  olderHref: string | null;
  position: number | null;
  total: number | null;
};

const SWIPE_MIN_PX = 60;
/** The home page redirects to the newest inbox message. */
const LATEST_HREF = "/";

/**
 * Bottom navigation bar. Also supports ←/→ (and k/j), Home (latest) and horizontal swipes
 * outside the email iframe (touches inside the sandboxed iframe don't bubble).
 * Swipe left = older (next message to process), swipe right = newer.
 */
export function MessageNav({
  newerHref,
  olderHref,
  position,
  total,
}: MessageNavProps) {
  const router = useRouter();
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const go = (href: string | null) => {
      if (href) router.push(href);
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      if (e.key === "ArrowRight" || e.key === "j") go(olderHref);
      if (e.key === "ArrowLeft" || e.key === "k") go(newerHref);
      if (e.key === "Home") go(newerHref ? LATEST_HREF : null);
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const start = touchStart.current;
      const t = e.changedTouches[0];
      touchStart.current = null;
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 2)
        return;
      go(dx < 0 ? olderHref : newerHref);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [router, newerHref, olderHref]);

  const label =
    position !== null && total !== null
      ? `${position + 1} of ${total}`
      : position !== null
        ? `#${position + 1}`
        : "";

  return (
    <nav
      aria-label="Message navigation"
      className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-border bg-background/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur"
    >
      <div className="flex gap-2">
        <NavButton
          href={newerHref ? LATEST_HREF : null}
          label="Latest"
          rel="first"
          className="px-3"
        >
          « Latest
        </NavButton>
        <NavButton href={newerHref} label="Newer" rel="prev">
          ‹ Newer
        </NavButton>
      </div>
      <span className="text-xs text-muted tabular-nums" aria-live="polite">
        {label}
      </span>
      <NavButton href={olderHref} label="Older" rel="next">
        Older ›
      </NavButton>
    </nav>
  );
}

function NavButton({
  href,
  label,
  rel,
  className: extra = "min-w-24 px-4",
  children,
}: {
  href: string | null;
  label: string;
  rel: string;
  className?: string;
  children: React.ReactNode;
}) {
  const className = `${extra} rounded-lg py-3 text-center text-sm font-medium`;
  if (!href) {
    return (
      <span
        aria-disabled="true"
        className={`${className} text-muted opacity-40`}
      >
        {children}
      </span>
    );
  }
  return (
    <Link
      href={href}
      rel={rel}
      aria-label={label}
      className={`${className} bg-surface text-accent shadow-sm`}
    >
      {children}
    </Link>
  );
}
