# Email Butler

A mobile-first PWA for working through a Microsoft 365 inbox one message at a time,
with AI help. See [AGENTS.md](AGENTS.md) for repository guidance.

## Setup

Use Node.js 26 LTS. With nvm, run `nvm install` from the repository root to
install and select the version in `.nvmrc`.

1. **Entra app registration** (single tenant):
   - Platform **Web**, redirect URIs `http://localhost:24671/api/auth/callback` and
     `https://<host>.<tailnet>.ts.net/api/auth/callback`.
   - A client secret.
   - Delegated Graph permissions: `User.Read`, `offline_access`, `Mail.ReadWrite`,
     `Mail.Send`, `Calendars.ReadWrite` (grant admin consent, or consent at first sign-in).
2. `cp .env.example .env` and fill in the values.
3. `npm install`
4. `npm run dev` → http://localhost:24671

## Deploying on Linux with Tailscale

See the [deployment guide](docs/deployment.md) for initial setup, updates, and
service checks.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run deploy` | Build and activate a release on the Linux host |
| `npm run check` | Typecheck + Biome + unit/component tests |
| `npm run test:e2e` | Playwright tests (Android viewport, starts its own dev server) |
| `npm run format` | Apply Biome fixes/formatting |
