# Email Butler

## Vision

Email butler is a mobile-first (portrait) PWA primarily for Android phones (not preventing the use of iOS, but not optimized for it). The idea is to work on ones inbox one message at a time with the help of AI.

A users signs in with MS Entra. The registered app must have the necessary permissions to access email and calendar.

This app will not run on the public internet. I will be used through a Tailscale VPN.

## Email Processing

The emails are processed from newest to oldest. A user can navigate to the next/prev without processing the current email.

When the butler sees an email for the first time, it does the following:

* Use a small model like Claude Haiku or GPT Luna to identify if the email is quite likely spam/marketing. If it is, offer the user options:
    * Process as a regular email (see steps below)
    * Move to trash
    * Mark as read and move to "Done" folder
    * Put on unsubscribe list (can be combined with trash/move done) - the app must maintain a list of newsletters to unsubscribe. The small model must note the sender and describe how to unsubscribe (usually noted at the end of newsletters). The app must offer a feature to export the unsubscribe list into markdown so that a user can copy it into another agent for doing the unsubscribe. After exporting, the user can choose to reset the unsubscribe list to empty.

* Get the newest 5 emails to/from the sender each trucated to 2000 characters including emails form/to the sender that were forwarded to colleagues in "own domain"
* Get calendar appointments from/with the sender in the prev/next +/- 3 months
* Get notes for the sender - the user must be able to store notes for senders in SQLite (e.g. "my mum", "my spouse")
* The butler stores these information for each email in SQLite to reduce API calls to MS Graph. The user must have the option to re-analyze, which triggers a reloading of above things.
* Based on the gathered data, the large model suggests options based on analyis prompt file (structured output):
    * Available tools: Read-only tools (whater entra supports)
    * Outputs suggested actions (can be multiple):
        * Reply (to all/to sender) with editable suggestion for reply
        * Forward with editable suggestion for message and recipients
        * Delete calendar item
        * Create/Update calendar item with editable text, from/to date/time, busy/free/tentative, invited people
    * I can update the suggestions using a prompt (e.g. "make reply more formal", "use "Du" instead of "Sie") or ask clarifying questions (e.g. "other appointments on the suggested day?"), no fancy multi-turn chat needed.
    * I can select which operation I want to do and the butler performs them. Performing them does not go through an agent, it is done by deterministic code in the butler. The idea is that the agent only has read-only access.
    
## Configuration

* "Done" folder: Id of the folder in M365 Outlook
* "Own domains": In my case "software-architects.at", "timecockpit.com"
* "Provider": Currently Anthropic
* "API Key": API key for provider
* "Small model": Currently Haiku (default effort)
* "Large model": Currently Opus 5.5 (default effort)
* "SQLite folder": Folder where SQLite is stored
* "Analysis prompt template file": File with template for email analysis, handlebar syntax
* "Entra tenant ID"
* "Entra app"

## Technical Requirements

* Next.js, latest version
* TypeScript, strict type checking
* Biome for linting and formating
* Vitest + Playwright for testing (unit, component, e2e)
* SQLite for data storage (only config and caching, all important state is in M365 anyways)
* Mastra for agents
* All deps latest stable version, only use prereleases if no suitable stable is available
* Create AGENTS.md (including typical Next.js note that appears when creating a new Next.js app), use it to note important concepts and gotchas, keep it brief, do not repeat things that can easily be found out by reading code, instruct agents to maintain AGENTS.md automatically in the future.
