import { Suspense } from "react";
import { AgentPanel } from "@/components/agent-panel";
import {
  CATEGORIZATION_BOX,
  CategorizationPending,
  CategorizationView,
  hidesBody,
  needsTriage,
} from "@/components/categorization-view";
import { HiddenBody } from "@/components/hidden-body";
import { InvitePanel } from "@/components/invite-panel";
import { MessageBody, MessageHeader } from "@/components/message-view";
import { RevealableBody } from "@/components/revealable-body";
import {
  TriageOptions,
  TriageOptionsPlaceholder,
} from "@/components/triage-options";
import { AiNotConfiguredError } from "@/lib/ai/client";
import { getCategorization } from "@/lib/categorization/categorize";
import type { Category } from "@/lib/categorization/prompt";
import type { Categorization } from "@/lib/categorization/store";
import { db } from "@/lib/db";
import { isMeetingRequest, type Message } from "@/lib/graph/mail";
import { buildEmailDocument } from "@/lib/mail/sandbox";
import { getSetting } from "@/lib/settings";
import { isOnUnsubscribeList } from "@/lib/unsubscribe/store";

/**
 * Categorization banner + header + body. The body waits for the categorization
 * so spam/marketing content is never shown, not even briefly.
 * Notifications get the same triage options but show their body; regular
 * emails get Trash and Read & Done only.
 */
export function TriagedMessage({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  if (isMeetingRequest(message)) {
    return (
      <>
        <MessageHeader message={message} />
        <Suspense
          fallback={
            <p role="status" className="px-4 py-3 text-sm text-muted">
              Loading calendar invitation…
            </p>
          }
        >
          <InvitePanel userId={userId} message={message} />
        </Suspense>
        <MessageBody message={message} />
      </>
    );
  }
  return (
    <Suspense
      fallback={
        <>
          <CategorizationPending />
          <MessageHeader message={message} />
          <HiddenBody>
            <span className="animate-pulse">Checking for spam/marketing…</span>
          </HiddenBody>
        </>
      }
    >
      <Categorized userId={userId} message={message} />
    </Suspense>
  );
}

async function Categorized({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  let result: Categorization;
  try {
    result = await getCategorization(userId, message);
  } catch (e) {
    if (!(e instanceof AiNotConfiguredError)) {
      console.error("Categorization failed", e);
    }
    return (
      <>
        <div
          className={`${CATEGORIZATION_BOX} border-border text-muted`}
          role="status"
        >
          {e instanceof AiNotConfiguredError
            ? "AI categorization is not configured (AZURE_OPENAI_ENDPOINT)."
            : `Categorization failed: ${e instanceof Error ? e.message : String(e)}`}
        </div>
        <MessageHeader message={message} />
        <AgentPanel userId={userId} message={message} />
        <MessageBody message={message} />
      </>
    );
  }

  const pending = needsTriage(result);
  return (
    <>
      <CategorizationView result={result} />
      <MessageHeader message={message} />
      {pending && hidesBody(result.category) ? (
        <RevealableBody
          key={message.id}
          srcDoc={buildEmailDocument(message.body)}
          category={result.category}
        />
      ) : (
        <>
          <AgentPanel userId={userId} message={message} />
          <MessageBody message={message} />
        </>
      )}
    </>
  );
}

/**
 * Triage buttons for the bottom bar (`MessageView` `actions`). Shares the
 * categorization promise with `TriagedMessage` (in-flight map / SQLite).
 */
export function TriageBar({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  return (
    <Suspense fallback={<TriageOptionsPlaceholder />}>
      <TriageBarContent key={message.id} userId={userId} message={message} />
    </Suspense>
  );
}

async function TriageBarContent({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  // A failed categorization is reported in the banner; still offer Done/Trash.
  const result = isMeetingRequest(message)
    ? null
    : await getCategorization(userId, message).catch(() => null);
  const category: Category = result?.category ?? "regular";
  const database = db();
  const sender = message.from?.emailAddress.address;
  return (
    <TriageOptions
      key={message.id}
      messageId={message.id}
      category={category}
      kept={result !== null && category !== "regular" && !needsTriage(result)}
      senderAddress={sender ?? null}
      onUnsubscribeList={
        category !== "regular" && sender
          ? isOnUnsubscribeList(database, userId, sender)
          : false
      }
      doneFolderConfigured={
        getSetting(database, userId, "doneFolderId") !== null
      }
    />
  );
}
