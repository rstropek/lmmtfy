import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/session";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
      <span className="py-3 text-sm font-semibold tracking-wide">
        Email Butler
      </span>
      <Suspense fallback={null}>
        <UserMenu />
      </Suspense>
    </header>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <form
      action="/api/auth/signout"
      method="post"
      className="flex items-center gap-3"
    >
      <span className="max-w-40 truncate text-xs text-muted" title={user.email}>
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
