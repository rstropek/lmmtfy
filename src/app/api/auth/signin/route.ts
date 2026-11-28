import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { beginSignIn } from "@/lib/auth/msal";
import { safeReturnTo } from "@/lib/auth/return-to";
import { SIGNIN_STATE_COOKIE, secureCookies } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  const { url, state } = await beginSignIn(returnTo);
  (await cookies()).set(SIGNIN_STATE_COOKIE, state, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 600,
  });
  return NextResponse.redirect(url);
}
