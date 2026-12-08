import { expect, test } from "@playwright/test";

test("signed-out users see the sign-in screen", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Sign in with Microsoft" }),
  ).toBeVisible();
});

test("deep links to a message keep the target through sign-in", async ({
  page,
}) => {
  await page.goto("/mail/some-id");
  const signIn = page.getByRole("link", { name: "Sign in with Microsoft" });
  await expect(signIn).toBeVisible();
  await expect(signIn).toHaveAttribute(
    "href",
    `/api/auth/signin?returnTo=${encodeURIComponent("/mail/some-id")}`,
  );
});

test("sign-in redirects to Entra with PKCE", async ({ request }) => {
  const response = await request.get("/api/auth/signin", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const location = new URL(response.headers().location ?? "");
  expect(location.hostname).toBe("login.microsoftonline.com");
  expect(location.searchParams.get("code_challenge_method")).toBe("S256");
  expect(location.searchParams.get("redirect_uri")).toBe(
    new URL("/api/auth/callback", response.url()).toString(),
  );
  expect(response.headers()["set-cookie"]).toContain("eb_signin_state=");
});

test("callback rejects a mismatched state", async ({ page }) => {
  await page.goto("/api/auth/callback?code=x&state=forged");
  await expect(page.getByText("Sign-in failed: invalid state")).toBeVisible();
});

test("serves an installable web app manifest", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toContain(
    "512x512",
  );
});

test("agent endpoints require a session", async ({ request }) => {
  const start = await request.post("/api/agent/runs", {
    data: { messageId: "x", instruction: null, timeZone: "UTC" },
  });
  expect(start.status()).toBe(401);
  const steer = await request.post("/api/agent/runs/x", {
    data: { type: "cancel" },
  });
  expect(steer.status()).toBe(401);
});
