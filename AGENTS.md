<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Email Butler — agent notes

Specs: `docs/specs/YYYY-MM-DD-<topic>.md` (newer specs win; the original plan `PRODUCT.md` is only in git history, `git show 86198a5:PRODUCT.md`). Keep this file short; record concepts and gotchas that
are not obvious from the code. **Update it whenever you learn or change something
that a future agent would otherwise trip over.**

## Workflow

- `npm run check` (typecheck + Biome + Vitest) must pass before you finish; run `npm run test:e2e` when touching routes/UI.
- Use the `ctx7` CLI or `node_modules/next/dist/docs/` for library docs; don't rely on memory.
- Biome formats code only; it is configured to skip `*.md` so it never rewrites the specs.

## Concepts

- **Auth**: Entra confidential client (Web platform + client secret) via `@azure/msal-node`, auth code + PKCE. Auth.js was skipped because v5 is still beta.
  - Redirect URI is `${APP_BASE_URL}/api/auth/callback`; it must be registered in Entra for every host (localhost, Tailscale).
  - Per-user MSAL token cache is serialized into `users.token_cache`; `acquireGraphToken()` deserializes, refreshes silently, writes back if changed.
  - Session = random cookie `eb_session`; only its sha256 is stored in `sessions`.
  - `SignInRequiredError` means the user must sign in interactively again → redirect to `/api/auth/signin?returnTo=…`.
- **Read-only AI, deterministic actions**: agents (Mastra, not yet added) may only get read-only Graph tools. Every mutating Graph call (send, move, delete, calendar writes) lives in plain server code triggered by the user.
- **LLM access**: Azure OpenAI v1 endpoint (`AZURE_OPENAI_ENDPOINT`) through the `openai` SDK with an Entra token from `DefaultAzureCredential` as `apiKey` (`src/lib/ai/client.ts`). No API keys: `az login` locally, managed identity when deployed; the identity needs "Cognitive Services OpenAI User". Model names are deployment names (`AI_SMALL_MODEL`).
- **Categorization** (spam/marketing/notification/regular, `src/lib/categorization/`): small model with structured output (zod schema → `responses.parse`), cached per (user, Graph message id) in `message_categorizations`. Rendered as an async server component in its own `<Suspense>` so the message shows before the model answers. The prompt gets selected bulk/antispam headers (fetched only on cache miss) and a plain-text head+tail excerpt of the body (`src/lib/mail/text.ts`). Graph message ids change when a message is moved, so the cache only holds while it stays in the inbox. 
- **Preloading** (`src/lib/mail/warm-cache.ts`): after a message page responds, `after()` loads message, navigation and categorization of the next 3 older messages into an in-memory TTL cache (`globalThis`, per process), which the page reads through `cached*()`. `<Link>` prefetching would not help: it is production-only and with `partialPrefetching` only fetches the App Shell. Anything that moves/changes a message must call `forgetMailbox()` (neighbors' navigation goes stale); new mail shows up in navigation after ≤ 2 min.
- **Triage of spam/marketing/notification**: notification (not in the original plan, user request) = automated, informational mail with nothing to do after reading (confirmations, sign-in alerts, quarantine reports); actionable automated mail stays regular. All three get the same options; the banner label/color says which it is. Regular emails (and kept ones) get only Trash and Read & Done, also when categorization fails. The buttons live in a sticky bar above the bottom nav (`TriageBar`, `MessageView` `actions`) with optional rows *above* them, so they never move between emails (rapid processing). The likely action is leftmost so the pointer stays put: Trash for spam/marketing, Read & Done otherwise (also for kept spam/marketing). The body waits for the categorization (same `<Suspense>`) and stays hidden for spam/marketing (not notifications) until "Show email" (client-only toggle, no state change) or "Process as regular" (persisted as `kept_at`). Trash / Read & Done / keep plus "add to unsubscribe list" run in `triage()` (`src/lib/triage/`), a deterministic Server Action; after a move it redirects to the next older message. Done folder = per-user setting (`user_settings`, `/settings`); the picker walks `childFolders` because Done folders are often below the inbox. The unsubscribe list (`/unsubscribe`) exports Markdown; reset deletes only entries with `added_at <=` the export time.
- **Sender review** (`/sender/[address]`): Trash on marketing whose sender is (or is being put) on the unsubscribe list asks (`window.confirm`) and opens it in a new tab — `window.open` must run inside the click handler or popup blockers stop it. Lists ≤ 100 inbox emails of the last 6 months; each row categorizes in its own `<Suspense>` through a shared `createLimiter(4)`. Selection is plain DOM checkboxes (`name="ids"`, `data-category`) inside a client form, because the rows are streamed server components. Bulk trash = `trashMessages()` (`src/lib/triage/bulk.ts`), 404 = already gone.
- **Analysis of regular emails** (`src/lib/analysis/`, v1 prototype, to be replaced by the agent in `docs/specs/2026-11-29-email-processing-agent.md`): starts only on "✨ Analyze". `gatherContext()` collects deterministically (no agent/tools yet): 5 newest emails with the sender via `$search="participants:…"` (all folders, text bodies via `Prefer: outlook.body-content-type="text"`), events with the sender ±3 months and 14-day agenda from `calendarView` (Graph can't filter events by attendee and `$search` on events is unsupported, so the whole window is paged and cached 30 min per user+tz; `forgetCalendar()` after own changes), and the user's sender notes. One structured-output call to `AI_LARGE_MODEL`; context + result stored in `message_analyses` (refine = one follow-up turn on the stored context). The browser's time zone comes with the Analyze form; events are created in it. Suggestions are executed by `executeSuggestion()` with plain Graph calls (`reply`/`createReply` with `comment` HTML, `forward`, `POST/DELETE /me/events`); delete only accepts event ids from the stored context.
- **Graph**: official `@microsoft/microsoft-graph-client` (v3, stable; the Kiota-based `@microsoft/msgraph-sdk` is still preview). Pure query builders in `src/lib/mail/queries.ts` return `GraphQuery` objects (unit-tested) that `request()` in `src/lib/graph/client.ts` applies with the fluent API. The client wraps errors thrown by our auth provider into its own `GraphError` (code = error name), so `withGraph()` maps them back to `SignInRequiredError`.
- **Navigation** is keyset-based on `receivedDateTime` (not `$skip`), so moving messages out of the inbox doesn't shift positions. Graph requires `$orderby` properties to appear in `$filter` first. Graph *returns* `receivedDateTime` truncated to seconds but *filters* on full precision (`gt <own value>` matches the message itself), so navigation works on whole seconds with id as tie-breaker (`pickNeighbor` in `src/lib/mail/queries.ts`).
- **Email rendering**: bodies are untrusted. Render only via `buildEmailDocument()` in a sandboxed iframe (no `allow-scripts`/`allow-same-origin`); its CSP blocks scripts and remote content (tracking pixels). HTML is first run through `sanitizeEmailHtml()` (sanitize-html allow-list): a `target="_self"` link would otherwise navigate the frame to a remote page *without* our CSP, so every link is forced to `_blank noopener noreferrer`, and `<base>`/`<meta>`/`<link>`/forms/embeds are dropped. App-wide security headers (frame-ancestors, no-referrer, nosniff) are in `next.config.ts`; the srcdoc frame inherits that CSP. Touch events inside the iframe don't reach the parent, so swipe works only outside it.
- **SQLite**: `node:sqlite` (built into Node ≥ 24, no native deps). Schema changes = append to `src/lib/migrations.ts` (tracked via `PRAGMA user_version`); never edit existing entries. The connection lives on `globalThis` (survives hot reloads); `db()` re-runs `migrate` once per module load so new migrations apply without a dev-server restart.
- **Config**: secrets and bootstrap settings in `.env` (see `.env.example`). User settings (Done folder, own domains, models, prompt template) are planned to live in SQLite.

## Gotchas

- `cacheComponents` is on: anything reading `cookies()`, `params` or `searchParams` must render inside `<Suspense>`. Cookies can only be *set* in Route Handlers / Server Functions, so sign-in/out are Route Handlers.
- With `partialPrefetching`, routes reading `cookies()` get a per-session App Shell that is *prerendered with cookies*, so `await cookies()` does not end prerendering; `Date.now()`/`Math.random()` after it still error. Call `await connection()` first (see `getCurrentUser`).
- `PageProps` / `LayoutProps` are global types generated by `next typegen` (run by `npm run typecheck`).
- TypeScript 7 (native) is used; `next build` type-checks through the `tsc` CLI, not the TS JS API.
- Never put `secure` cookies on plain-http hosts: `secureCookies()` derives it from `APP_BASE_URL`.
- The OAuth callback uses `response_mode=query` (GET) on purpose: the `SameSite=Lax` state cookie is not sent on a cross-site `form_post`.
