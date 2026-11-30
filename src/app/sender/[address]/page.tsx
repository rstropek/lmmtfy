import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { CategoryBadge } from "@/components/categorization-view";
import { LocalTime } from "@/components/local-time";
import { SenderReviewForm } from "@/components/sender-review-form";
import { AiNotConfiguredError } from "@/lib/ai/client";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { getCategorizationById } from "@/lib/categorization/categorize";
import { readCategorization } from "@/lib/categorization/store";
import { createLimiter } from "@/lib/concurrency";
import { db } from "@/lib/db";
import { listSenderMessages, type SenderMessage } from "@/lib/graph/mail";
import { messageHref, senderHref } from "@/lib/mail/href";
import { SENDER_REVIEW_LIMIT } from "@/lib/mail/queries";

/** How far back a sender review looks. */
const REVIEW_DAYS = 183;

// Shared by all rows of all reviews in this process: keeps model and Graph
// calls for up to 100 rows from running all at once.
const categorizeLimit = createLimiter(4);

export default function SenderPage({
  params,
  searchParams,
}: PageProps<"/sender/[address]">) {
  return (
    <>
      <AppHeader />
      <main className="flex flex-1 flex-col">
        <Suspense fallback={<p className="p-4 text-muted">Loading emails…</p>}>
          <SenderReview params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function SenderReview({
  params,
  searchParams,
}: Pick<PageProps<"/sender/[address]">, "params" | "searchParams">) {
  const { address: raw } = await params;
  // Categorizing can mean up to 100 model calls, so it only runs on request
  // ("Categorize" button = `?categorize=1`); cached results always show.
  const categorize = (await searchParams).categorize === "1";
  const address = decodeURIComponent(raw).toLowerCase();
  const self = senderHref(address);
  const user = await getCurrentUser();
  if (!user) redirect(`/?returnTo=${encodeURIComponent(self)}`);

  const since = new Date(Date.now() - REVIEW_DAYS * 24 * 60 * 60 * 1000);
  let messages: SenderMessage[];
  try {
    messages = await listSenderMessages(user.id, address, since);
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      redirect(`/api/auth/signin?returnTo=${encodeURIComponent(self)}`);
    }
    throw e;
  }

  const database = db();
  const rows = messages.map((m) => ({
    message: m,
    cached: readCategorization(database, user.id, m.id),
  }));
  const uncategorized = rows.filter((r) => !r.cached).length;

  return (
    <>
      <div className="space-y-1 border-b border-border bg-surface px-4 py-3">
        <h1 className="text-lg font-semibold break-words">{address}</h1>
        <p className="text-sm text-muted">
          {messages.length === 0
            ? "No emails from this sender in your inbox"
            : `${messages.length}${messages.length === SENDER_REVIEW_LIMIT ? " (newest)" : ""} email${messages.length === 1 ? "" : "s"} in your inbox`}{" "}
          since <LocalTime iso={since.toISOString()} />.
          {uncategorized > 0 && !categorize
            ? ` ${uncategorized} not categorized yet.`
            : ""}
        </p>
      </div>
      <SenderReviewForm
        returnTo={self}
        categorizeHref={
          uncategorized > 0 && !categorize ? `${self}?categorize=1` : null
        }
      >
        <ul className="divide-y divide-border">
          {rows.map(({ message: m, cached }) => (
            <li key={m.id}>
              {cached ? (
                <Row message={m} category={cached.category} />
              ) : categorize ? (
                <Suspense fallback={<Row message={m} category={null} />}>
                  <CategorizedRow userId={user.id} message={m} />
                </Suspense>
              ) : (
                <Row message={m} category={null} idle />
              )}
            </li>
          ))}
        </ul>
      </SenderReviewForm>
    </>
  );
}

async function CategorizedRow({
  userId,
  message,
}: {
  userId: string;
  message: SenderMessage;
}) {
  const result = await categorizeLimit(() =>
    getCategorizationById(userId, message.id),
  ).catch((e) => {
    if (!(e instanceof AiNotConfiguredError)) {
      console.warn("Categorizing a sender's email failed", e);
    }
    return null;
  });
  return (
    <Row
      message={message}
      category={result?.category ?? null}
      failed={result === null}
    />
  );
}

function Row({
  message: m,
  category,
  failed = false,
  idle = false,
}: {
  message: SenderMessage;
  category: Parameters<typeof CategoryBadge>[0]["category"] | null;
  failed?: boolean;
  /** Not categorized because nobody asked for it yet. */
  idle?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-2">
      <label className="flex min-w-0 flex-1 items-center gap-3">
        <input
          type="checkbox"
          name="ids"
          value={m.id}
          data-category={category ?? undefined}
          className="size-5 shrink-0"
        />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm ${m.isRead ? "" : "font-semibold"}`}
          >
            {m.subject || "(no subject)"}
          </span>
          <span className="block text-xs text-muted">
            <LocalTime iso={m.receivedDateTime} />
          </span>
        </span>
      </label>
      {category ? (
        <CategoryBadge category={category} />
      ) : idle ? null : (
        <span className={`text-xs text-muted ${failed ? "" : "animate-pulse"}`}>
          {failed ? "not categorized" : "checking…"}
        </span>
      )}
      <Link
        href={messageHref(m.id)}
        className="shrink-0 text-sm text-accent"
        aria-label="Open email"
      >
        ›
      </Link>
    </div>
  );
}
