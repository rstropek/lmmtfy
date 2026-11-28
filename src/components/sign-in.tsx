export function SignIn({
  error,
  returnTo = "/",
}: {
  error?: string;
  returnTo?: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-12">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Good day.</h1>
        <p className="text-muted">
          Sign in with your Microsoft 365 account and I'll walk you through your
          inbox, one message at a time.
        </p>
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      ) : null}
      <a
        href={`/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`}
        className="rounded-lg bg-accent px-4 py-3 text-center font-medium text-accent-foreground"
      >
        Sign in with Microsoft
      </a>
    </div>
  );
}
