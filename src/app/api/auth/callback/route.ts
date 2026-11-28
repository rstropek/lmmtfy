import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { completeSignIn } from "@/lib/auth/msal";
import { createSession, SIGNIN_STATE_COOKIE } from "@/lib/auth/session";
import { env } from "@/lib/env";

function errorRedirect(message: string) {
  const url = new URL("/", env().APP_BASE_URL);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const store = await cookies();
  const expectedState = store.get(SIGNIN_STATE_COOKIE)?.value;
  store.delete({ name: SIGNIN_STATE_COOKIE, path: "/api/auth" });

  const error = params.get("error");
  if (error) {
    return errorRedirect(params.get("error_description") ?? error);
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || state !== expectedState) {
    return errorRedirect("Sign-in failed: invalid state. Please try again.");
  }

  try {
    const { user, returnTo } = await completeSignIn(code, state);
    await createSession(user.id);
    return NextResponse.redirect(new URL(returnTo, env().APP_BASE_URL));
  } catch (e) {
    console.error("Sign-in callback failed", e);
    return errorRedirect("Sign-in failed. Please try again.");
  }
}
