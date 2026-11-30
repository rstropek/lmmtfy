import "server-only";
import { TtlCache } from "@/lib/cache/ttl-cache";
import { type GraphEvent, listCalendarView } from "@/lib/graph/calendar";

const CACHED_DAYS = 91;
const DAY = 24 * 60 * 60 * 1000;

// ±3 months of calendar takes several seconds (paged; Graph can't filter by
// attendee), so it is shared by all runs of a user for a while.
const globalForCalendar = globalThis as unknown as {
  emailButlerCalendar?: TtlCache<GraphEvent[]>;
};
globalForCalendar.emailButlerCalendar ??= new TtlCache(30 * 60_000, 20);
const calendarCache = globalForCalendar.emailButlerCalendar;

/** After own changes to the calendar. */
export function forgetCalendar(userId: string): void {
  calendarCache.deleteWhere((k) => k.startsWith(`${userId}\n`));
}

/**
 * Events overlapping [start, end) with times in `timeZone`. Windows inside
 * ±3 months around now come from the cache, others are loaded directly.
 */
export async function eventsBetween(
  userId: string,
  timeZone: string,
  start: Date,
  end: Date,
  now = Date.now(),
): Promise<GraphEvent[]> {
  const cachedFrom = now - CACHED_DAYS * DAY;
  const cachedTo = now + CACHED_DAYS * DAY;
  if (start.getTime() >= cachedFrom && end.getTime() <= cachedTo) {
    const all = await calendarCache.get(`${userId}\n${timeZone}`, () =>
      listCalendarView(
        userId,
        new Date(cachedFrom),
        new Date(cachedTo),
        timeZone,
      ),
    );
    return all;
  }
  return listCalendarView(userId, start, end, timeZone);
}
