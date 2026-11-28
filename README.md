# Email Butler

A mobile-first PWA for working through a Microsoft 365 inbox one message at a time,
with AI help. See [PRODUCT.md](PRODUCT.md) for the product vision and
[AGENTS.md](AGENTS.md) for architecture notes.

## Setup

1. **Entra app registration** (single tenant):
   - Platform **Web**, redirect URIs `http://localhost:3000/api/auth/callback` and
     `https://<host>.<tailnet>.ts.net/api/auth/callback`.
   - A client secret.
   - Delegated Graph permissions: `User.Read`, `offline_access`, `Mail.ReadWrite`,
     `Mail.Send`, `Calendars.ReadWrite` (grant admin consent, or consent at first sign-in).
2. `cp .env.example .env` and fill in the values.
3. `npm install`
4. `npm run dev` → http://localhost:3000

## Running behind Tailscale

PWA installation and secure cookies require HTTPS. Build and start the app, then let
Tailscale terminate TLS:

```bash
npm run build
APP_BASE_URL=https://<host>.<tailnet>.ts.net npm run start   # listens on :3000
tailscale serve --bg 3000
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run check` | Typecheck + Biome + unit/component tests |
| `npm run test:e2e` | Playwright tests (Android viewport, starts its own dev server) |
| `npm run format` | Apply Biome fixes/formatting |
