<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Email Butler

- Use `nvm use` to select the pinned Node version. Run `npm run check` before finishing and `npm run test:e2e` for route or UI changes.
- Give the email agent read-only Graph tools. Run Graph writes in deterministic server code triggered by the user.
- Render untrusted email bodies through `buildEmailDocument()` in the sandboxed iframe.

## Guides

- [Deployment](docs/deployment.md) covers systemd, Tailscale Serve, configuration, and redeploys.
- [Email agent](docs/email-agent.md) covers live runs, model history, and proposal execution.
- [Inbox triage](docs/inbox-triage.md) covers triage flow, previews, and bulk review decisions.

## Maintaining this file

Keep this file brief. Include only repository-wide guidance that is hard to infer from code, tests, or configuration. Put file-specific rationale in source comments. Link only to maintained guides that explain task-specific decisions the code cannot explain on its own.
