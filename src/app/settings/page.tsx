import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { SignInRequiredError } from "@/lib/auth/msal";
import { safeReturnTo } from "@/lib/auth/return-to";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listMailFolders, type MailFolder } from "@/lib/graph/mail";
import { getSetting } from "@/lib/settings";
import { saveSettings } from "./actions";

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <>
      <AppHeader />
      <main className="flex flex-1 flex-col gap-4 p-4">
        <h1 className="text-lg font-semibold">Settings</h1>
        <Suspense fallback={<p className="text-muted">Loading…</p>}>
          <SettingsForm searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function SettingsForm({
  searchParams,
}: Pick<PageProps<"/settings">, "searchParams">) {
  const { returnTo, saved } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/?returnTo=/settings");

  let folders: MailFolder[];
  try {
    folders = await listMailFolders(user.id);
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      redirect("/api/auth/signin?returnTo=/settings");
    }
    throw e;
  }
  folders.sort((a, b) => a.displayName.localeCompare(b.displayName));
  const current = getSetting(db(), user.id, "doneFolderId") ?? "";

  return (
    <form action={saveSettings} className="flex flex-col gap-4">
      {typeof returnTo === "string" ? (
        <input type="hidden" name="returnTo" value={safeReturnTo(returnTo)} />
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="font-medium">“Done” folder</span>
        <span className="text-xs text-muted">
          “Read &amp; Done” marks an email as read and moves it here.
        </span>
        <select
          name="doneFolderId"
          defaultValue={current}
          className="rounded-lg border border-border bg-surface px-3 py-2"
        >
          <option value="">(not set)</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.displayName}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
        >
          Save
        </button>
        {saved ? (
          <span role="status" className="text-sm text-muted">
            Saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}
