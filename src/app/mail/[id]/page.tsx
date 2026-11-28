import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { MessageView } from "@/components/message-view";
import { TriageBar, TriagedMessage } from "@/components/triaged-message";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { GraphError } from "@/lib/graph/client";
import { messageHref } from "@/lib/mail/href";
import {
  cachedInboxStats,
  cachedMessage,
  cachedNavigation,
  preloadMessages,
} from "@/lib/mail/warm-cache";

export default function MailPage({ params }: PageProps<"/mail/[id]">) {
  return (
    <>
      <AppHeader />
      <main className="flex flex-1 flex-col">
        <Suspense fallback={<MessageSkeleton />}>
          <MessageScreen params={params} />
        </Suspense>
      </main>
    </>
  );
}

function signInUrl(returnTo: string) {
  return `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`;
}

async function MessageScreen({
  params,
}: Pick<PageProps<"/mail/[id]">, "params">) {
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);
  const self = messageHref(id);

  const user = await getCurrentUser();
  if (!user) redirect(`/?returnTo=${encodeURIComponent(self)}`);

  try {
    const message = await cachedMessage(user.id, id);
    const [{ olderId, newerId, position, upcomingIds }, stats] =
      await Promise.all([
        cachedNavigation(user.id, message),
        cachedInboxStats(user.id).catch(() => null),
      ]);
    // Runs once the response (incl. this message's categorization) is done.
    after(() => preloadMessages(user.id, upcomingIds));
    return (
      <MessageView
        actions={<TriageBar userId={user.id} message={message} />}
        nav={{
          olderHref: olderId ? messageHref(olderId) : null,
          newerHref: newerId ? messageHref(newerId) : null,
          position,
          total: stats?.totalItemCount ?? null,
        }}
      >
        <TriagedMessage userId={user.id} message={message} />
      </MessageView>
    );
  } catch (e) {
    if (e instanceof SignInRequiredError) redirect(signInUrl(self));
    if (e instanceof GraphError && e.statusCode === 404) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="font-semibold">This message no longer exists.</p>
          <a href="/" className="text-accent underline">
            Go to newest message
          </a>
        </div>
      );
    }
    throw e;
  }
}

function MessageSkeleton() {
  return (
    <div className="animate-pulse space-y-3 p-4" aria-busy="true">
      <span className="sr-only">Loading message…</span>
      <div className="h-5 w-3/4 rounded bg-border" />
      <div className="h-4 w-1/2 rounded bg-border" />
      <div className="h-64 rounded bg-border" />
    </div>
  );
}
