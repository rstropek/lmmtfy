import "server-only";
import { AiNotConfiguredError } from "@/lib/ai/client";
import { TtlCache } from "@/lib/cache/ttl-cache";
import { getCategorization } from "@/lib/categorization/categorize";
import {
  getInboxStats,
  getMessage,
  getNavigation,
  isMeetingRequest,
  type Message,
  type Navigation,
} from "@/lib/graph/mail";

/**
 * Short-lived per-process cache of what a message page needs from Graph, so
 * the next few messages can be loaded in the background (`preloadMessages`)
 * and switching to them skips the Graph round trips. With Partial Prefetching,
 * the default link prefetch warms the App Shell and leaves this data unfetched.
 * Moves invalidate the navigation of the whole mailbox (`forgetMailbox`).
 */
type Stats = Awaited<ReturnType<typeof getInboxStats>>;

const globalForCache = globalThis as unknown as {
  emailButlerWarmCache?: {
    messages: TtlCache<Message>;
    navigation: TtlCache<Navigation>;
    stats: TtlCache<Stats>;
  };
};
globalForCache.emailButlerWarmCache ??= {
  messages: new TtlCache(5 * 60_000),
  // Short: new mail changes "newer" and the position.
  navigation: new TtlCache(2 * 60_000),
  stats: new TtlCache(60_000, 50),
};
const caches = globalForCache.emailButlerWarmCache;

const key = (userId: string, id: string) => `${userId}\n${id}`;

export function cachedMessage(userId: string, id: string): Promise<Message> {
  return caches.messages.get(key(userId, id), () => getMessage(userId, id));
}

export function cachedNavigation(
  userId: string,
  message: Message,
): Promise<Navigation> {
  return caches.navigation.get(key(userId, message.id), () =>
    getNavigation(userId, message),
  );
}

export function cachedInboxStats(userId: string): Promise<Stats> {
  return caches.stats.get(userId, () => getInboxStats(userId));
}

/** After a message was moved or changed: its neighbors' navigation is stale. */
export function forgetMailbox(userId: string, changedMessageId: string): void {
  const prefix = `${userId}\n`;
  caches.navigation.deleteWhere((k) => k.startsWith(prefix));
  caches.stats.delete(userId);
  caches.messages.delete(key(userId, changedMessageId));
}

/**
 * Loads message, navigation and categorization of upcoming messages. Meant
 * for `after()`; never throws.
 */
export async function preloadMessages(
  userId: string,
  messageIds: readonly string[],
): Promise<void> {
  const results = await Promise.allSettled(
    messageIds.map(async (id) => {
      const message = await cachedMessage(userId, id);
      await Promise.all([
        cachedNavigation(userId, message),
        isMeetingRequest(message)
          ? null
          : getCategorization(userId, message).catch((e) => {
              if (!(e instanceof AiNotConfiguredError)) throw e;
            }),
      ]);
    }),
  );
  for (const r of results) {
    if (r.status === "rejected") {
      console.warn("Preloading a message failed", r.reason);
    }
  }
}
