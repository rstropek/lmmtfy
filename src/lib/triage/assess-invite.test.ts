import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphEvent } from "@/lib/graph/calendar";
import type { MeetingEvent, Message } from "@/lib/graph/mail";
import { assessInvite } from "@/lib/triage/assess-invite";

const { calendar, parse } = vi.hoisted(() => ({
  calendar: vi.fn(),
  parse: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/graph/calendar", () => ({ listCalendarView: calendar }));
vi.mock("@/lib/ai/client", () => ({
  AiNotConfiguredError: Error,
  aiClient: () => ({ responses: { parse } }),
}));
vi.mock("@/lib/env", () => ({ env: () => ({ AI_LARGE_MODEL: "test-model" }) }));

function utc(time: string) {
  return { dateTime: `2026-12-17T${time}:00.0000000`, timeZone: "UTC" };
}

const invite: MeetingEvent = {
  id: "invite",
  changeKey: "revision",
  subject: "Dinner",
  type: "singleInstance",
  start: utc("17:00"),
  end: utc("19:00"),
  isOrganizer: false,
  isCancelled: false,
  isAllDay: false,
  showAs: "tentative",
  attendees: [],
  location: { displayName: "Vienna" },
};

const message: Message = {
  id: "message",
  subject: "Dinner",
  toRecipients: [],
  ccRecipients: [],
  receivedDateTime: "2026-12-08T09:44:13Z",
  isRead: false,
  hasAttachments: false,
  importance: "normal",
  body: { contentType: "html", content: "<p>Meet at the restaurant.</p>" },
  webLink: "https://example.test/message",
  conversationId: "thread",
};

const prior: GraphEvent = {
  ...invite,
  id: "prior",
  subject: "Workshop",
  showAs: "busy",
  responseStatus: { response: "accepted" },
  start: utc("15:00"),
  end: utc("16:40"),
  location: { displayName: "Graz" },
};

describe("invite assessment", () => {
  beforeEach(() => vi.resetAllMocks());

  it("includes the 20-minute gap and both cities in a read-only travel assessment", async () => {
    calendar.mockResolvedValue([invite, prior]);
    parse.mockResolvedValue({
      output_parsed: {
        verdict: "clearConflict",
        notes: "The workshop leaves 20 minutes to get from Graz to Vienna.",
      },
    });

    const result = await assessInvite("travel-user", message, invite);

    expect(result.verdict).toBe("clearConflict");
    expect(parse).toHaveBeenCalledOnce();
    const options = parse.mock.calls[0][0];
    expect(options).not.toHaveProperty("tools");
    const context = JSON.parse(options.input.split("\n")[1]);
    expect(context.invitation.location.displayName).toBe("Vienna");
    expect(context.appointments).toEqual([
      expect.objectContaining({
        relation: "before",
        minutes: 20,
        location: { displayName: "Graz" },
      }),
    ]);
  });

  it("reports a confirmed overlap even when AI is unavailable", async () => {
    calendar.mockResolvedValue([invite, { ...prior, end: utc("17:30") }]);

    await expect(
      assessInvite("overlap-user", message, invite),
    ).resolves.toEqual({
      verdict: "clearConflict",
      notes: expect.stringContaining("Workshop"),
    });
    expect(parse).not.toHaveBeenCalled();
  });

  it("keeps an unanswered overlap visible and ignores cancelled and declined appointments", async () => {
    calendar.mockResolvedValue([
      invite,
      {
        ...prior,
        end: utc("17:30"),
        responseStatus: { response: "notResponded" },
      },
      { ...prior, id: "cancelled", end: utc("17:30"), isCancelled: true },
      {
        ...prior,
        id: "declined",
        end: utc("17:30"),
        responseStatus: { response: "declined" },
      },
    ]);
    parse.mockResolvedValue({
      output_parsed: { verdict: "noConflict", notes: "The schedule is clear." },
    });

    await expect(
      assessInvite("tentative-user", message, invite),
    ).resolves.toEqual({
      verdict: "unsure",
      notes: expect.stringContaining("Workshop"),
    });
    const context = JSON.parse(parse.mock.calls[0][0].input.split("\n")[1]);
    expect(context.appointments).toHaveLength(1);
  });
});
