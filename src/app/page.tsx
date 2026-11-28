import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { SignIn } from "@/components/sign-in";
import { SignInRequiredError } from "@/lib/auth/msal";
import { safeReturnTo } from "@/lib/auth/return-to";
import { getCurrentUser } from "@/lib/auth/session";
import { getNewestMessageId } from "@/lib/graph/mail";
import { messageHref } from "@/lib/mail/href";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <AppHeader />
      <main className="flex flex-1 flex-col">
        <Suspense
          fallback={<p className="p-6 text-muted">Checking your inbox…</p>}
        >
          <HomeContent searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function HomeContent({
  searchParams,
}: Pick<PageProps<"/">, "searchParams">) {
  const { error, returnTo } = await searchParams;
  const target = safeReturnTo(typeof returnTo === "string" ? returnTo : null);
  const user = await getCurrentUser();
  if (!user) {
    return (
      <SignIn
        error={typeof error === "string" ? error : undefined}
        returnTo={target}
      />
    );
  }

  let newestId: string | null;
  try {
    newestId = await getNewestMessageId(user.id);
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      return (
        <SignIn
          error="Your Microsoft session expired. Please sign in again."
          returnTo={target}
        />
      );
    }
    throw e;
  }

  if (!newestId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-xl font-semibold">Inbox zero.</p>
        <p className="text-muted">Nothing left to process. Well done.</p>
      </div>
    );
  }
  redirect(messageHref(newestId));
}
