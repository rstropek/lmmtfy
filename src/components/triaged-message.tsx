import { Suspense } from "react";
import {
  CATEGORIZATION_BOX,
  CategorizationPending,
  CategorizationView,
  hidesBody,
  needsTriage,
} from "@/components/categorization-view";
import { HiddenBody } from "@/components/hidden-body";
import { MessageBody, MessageHeader } from "@/components/message-view";
import { RevealableBody } from "@/components/revealable-body";
import { TriageOptions } from "@/components/triage-options";
import { AiNotConfiguredError } from "@/lib/ai/client";
import { getCategorization } from "@/lib/categorization/categorize";
import type { Categorization } from "@/lib/categorization/store";
import { db } from "@/lib/db";
import type { Message } from "@/lib/graph/mail";
import { buildEmailDocument } from "@/lib/mail/sandbox";
import { getSetting } from "@/lib/settings";
import { isOnUnsubscribeList } from "@/lib/unsubscribe/store";

/**
 * Categorization banner + header + body. The body waits for the categorization
 * so spam/marketing content is never shown, not even briefly.
 * Notifications get the same triage options but show their body.
 */
export function TriagedMessage({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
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
        <MessageBody message={message} />
      </>
    );
  }

  if (result.category === "regular") {
    return (
      <>
        <CategorizationView result={result} />
        <MessageHeader message={message} />
        <MessageBody message={message} />
      </>
    );
  }

  const database = db();
  const sender = message.from?.emailAddress.address;
  const pending = needsTriage(result);
  return (
    <>
      <CategorizationView result={result}>
        <TriageOptions
          messageId={message.id}
          category={result.category}
          kept={!pending}
          hasSender={Boolean(sender)}
          onUnsubscribeList={
            sender ? isOnUnsubscribeList(database, userId, sender) : false
          }
          doneFolderConfigured={
            getSetting(database, userId, "doneFolderId") !== null
          }
        />
      </CategorizationView>
      <MessageHeader message={message} />
      {pending && hidesBody(result.category) ? (
        <RevealableBody
          key={message.id}
          srcDoc={buildEmailDocument(message.body)}
          category={result.category}
        />
      ) : (
        <MessageBody message={message} />
      )}
    </>
  );
}
