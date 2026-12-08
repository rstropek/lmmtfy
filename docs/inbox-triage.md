# Inbox triage

## Keep consecutive decisions fast

The action bar is designed for processing several emails in a row. A user
should be able to leave the pointer over the most likely action as they move
through the inbox. Keep the primary row steady while categories load or fail
and while optional controls appear. A classifier failure should still leave
the inbox usable for manual triage.

## Separate a preview from a triage choice

The header can appear while the classifier decides whether to show the body.
This keeps spam and marketing content from flashing before it can be hidden.
**Show email** is a quick inspection of the current view. **Process as
regular** records a choice that should still apply after a reload.

## Leave bulk work under user control

Sender review opens separately so the main triage flow can continue. Cached
categories and manual selection make the review usable immediately. Keep bulk
categorization opt-in because a single review can make many model calls.

The unsubscribe export is a handoff for later. Tie reset to the export the
user saw so an older tab cannot clear senders added or refreshed from another
tab after that export.
