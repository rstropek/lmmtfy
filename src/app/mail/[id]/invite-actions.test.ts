import { beforeEach, describe, expect, it, vi } from "vitest";
import { rsvpAction } from "@/app/mail/[id]/invite-actions";

const { getRequest, getImmutableId, respond, mark, move, navigation } =
  vi.hoisted(() => ({
    getRequest: vi.fn(),
    getImmutableId: vi.fn(),
    respond: vi.fn(),
    mark: vi.fn(),
    move: vi.fn(),
    navigation: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: async () => ({ id: "user" }),
}));
vi.mock("@/lib/auth/msal", () => ({
  SignInRequiredError: class SignInRequiredError extends Error {},
}));
vi.mock("@/lib/agent/calendar", () => ({ forgetCalendar: vi.fn() }));
vi.mock("@/lib/agent/store", () => ({ deleteRuns: vi.fn() }));
vi.mock("@/lib/categorization/store", () => ({
  deleteCategorization: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
vi.mock("@/lib/settings", () => ({ getSetting: () => "done-folder" }));
vi.mock("@/lib/mail/warm-cache", () => ({ forgetMailbox: vi.fn() }));
vi.mock("@/lib/graph/calendar", () => ({ respondToEvent: respond }));
vi.mock("@/lib/graph/mail", async (original) => ({
  ...(await original<typeof import("@/lib/graph/mail")>()),
  getMeetingRequest: getRequest,
  getImmutableMessageId: getImmutableId,
  getNavigation: navigation,
  markAsRead: mark,
  moveMessage: move,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`Redirect to ${url}`);
  },
}));
vi.mock("server-only", () => ({}));

const revision = { id: "event", changeKey: "revision" };
const newRequest = {
  "@odata.type": "#microsoft.graph.eventMessageRequest",
  receivedDateTime: "2026-12-08T09:44:13Z",
  sentDateTime: "2026-12-08T09:44:08Z",
  event: {
    ...revision,
    responseStatus: { response: "accepted", time: "2026-12-08T08:29:35Z" },
    responseRequested: true,
  },
};

function accept() {
  const form = new FormData();
  form.set("response", "accept");
  return rsvpAction("invite-message", revision, {}, form);
}

describe("invite RSVP", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getRequest.mockResolvedValue(newRequest);
    getImmutableId.mockResolvedValue("stable-message-id");
    mark.mockResolvedValue({ parentFolderId: "inbox" });
    navigation.mockResolvedValue({ olderId: "next-message" });
  });

  it("responds to a newer request, marks it read and files it even if Outlook moves the message during RSVP", async () => {
    await expect(accept()).rejects.toThrow("Redirect to /mail/next-message");
    expect(navigation).toHaveBeenCalledWith("user", {
      id: "invite-message",
      receivedDateTime: newRequest.receivedDateTime,
    });
    expect(respond).toHaveBeenCalledExactlyOnceWith(
      "user",
      "event",
      "accept",
      "",
      true,
    );
    expect(getImmutableId).toHaveBeenCalledBefore(respond);
    expect(mark).toHaveBeenCalledExactlyOnceWith(
      "user",
      "stable-message-id",
      true,
    );
    expect(respond).toHaveBeenCalledBefore(mark);
    expect(move).toHaveBeenCalledExactlyOnceWith(
      "user",
      "stable-message-id",
      "done-folder",
      true,
    );
    expect(mark).toHaveBeenCalledBefore(move);
  });

  it("files a response already recorded for the current invitation without sending it again", async () => {
    getRequest.mockResolvedValue({
      ...newRequest,
      event: {
        ...newRequest.event,
        responseStatus: { response: "accepted", time: "2026-12-08T10:00:00Z" },
      },
    });

    await expect(accept()).rejects.toThrow("Redirect to /mail/next-message");
    expect(respond).not.toHaveBeenCalled();
    expect(move).toHaveBeenCalledOnce();
  });

  it("leaves the invite in place when Outlook rejects the RSVP", async () => {
    respond.mockRejectedValue(new Error("Graph failed"));
    await expect(accept()).resolves.toHaveProperty("error");
    expect(mark).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
  });

  it("reports a sent RSVP separately from a failed filing operation", async () => {
    move.mockRejectedValue(new Error("Graph failed"));
    await expect(accept()).resolves.toEqual({
      result: "Accepted. RSVP sent to the organizer.",
      error: "Could not file this invite. Use Read & Done to try again.",
    });
    expect(respond).toHaveBeenCalledOnce();
  });

  it.each([
    { ...newRequest, isOutOfDate: true },
    {
      ...newRequest,
      event: { ...newRequest.event, changeKey: "new-revision" },
    },
    { ...newRequest, event: { ...newRequest.event, id: "other-event" } },
  ])("rejects an outdated or changed invitation", async (request) => {
    getRequest.mockResolvedValue(request);

    await expect(accept()).resolves.toHaveProperty("error");
    expect(respond).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
  });
});
