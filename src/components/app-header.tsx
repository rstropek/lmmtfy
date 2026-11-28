import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { countUnsubscribe } from "@/lib/unsubscribe/store";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
      <Link href="/" className="py-3 text-sm font-semibold tracking-wide">
        Email Butler
      </Link>
      <Suspense fallback={null}>
        <UserMenu />
      </Suspense>
    </header>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  const unsubscribeCount = countUnsubscribe(db(), user.id);
  return (
    <form
      action="/api/auth/signout"
      method="post"
      className="flex items-center gap-1"
    >
      <Link
        href="/unsubscribe"
        className="rounded-md px-2 py-1 text-xs text-accent hover:bg-surface"
        title="Unsubscribe list"
      >
        Unsub{unsubscribeCount > 0 ? ` (${unsubscribeCount})` : ""}
      </Link>
      <Link
        href="/settings"
        className="rounded-md px-2 py-1 text-xs text-accent hover:bg-surface"
        aria-label="Settings"
        title="Settings"
      >
        ⚙︎
      </Link>
      <span
        className="max-w-24 truncate px-1 text-xs text-muted"
        title={user.email}
      >
        {user.name}
      </span>
      <button
        type="submit"
        className="rounded-md px-2 py-1 text-xs text-accent hover:bg-surface"
      >
        Sign out
      </button>
    </form>
  );
}
