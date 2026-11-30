// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AnalysisView, type AnalysisViewProps } from "./analysis-view";

vi.mock("@/app/mail/[id]/analysis-actions", () => ({
  analyzeAction: vi.fn(),
  refineAction: vi.fn(),
  executeAction: vi.fn(),
  saveSenderNoteAction: vi.fn(),
}));

const analysis: NonNullable<AnalysisViewProps["analysis"]> = {
  result: {
    summary: "Anna asks about lunch on Friday.",
    answer: null,
    suggestions: [
      {
        kind: "reply",
        title: "Accept",
        reason: "You are free.",
        text: "Hi Anna,\ngerne!\nRainer",
        forwardTo: null,
        event: null,
        eventId: null,
      },
      {
        kind: "createEvent",
        title: "Block lunch",
        reason: "Keep the slot.",
        text: null,
        forwardTo: null,
        event: {
          subject: "Lunch with Anna",
          start: "2026-12-04T12:00",
          end: "2026-12-04T13:00",
          showAs: "busy",
          attendees: [],
          body: "",
        },
        eventId: null,
      },
    ],
  },
  executed: [1],
  model: "gpt-x",
  createdAt: 1,
  context: {
    senderEmails: [],
    senderEvents: [],
    agenda: [],
    problems: [],
    timeZone: "Europe/Vienna",
  },
};

describe("AnalysisView", () => {
  it("only offers the Analyze button before an analysis exists", () => {
    render(
      <AnalysisView
        messageId="m1"
        senderAddress="anna@example.com"
        senderNote={null}
        analysis={null}
      />,
    );
    expect(screen.getByRole("button", { name: "✨ Analyze" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("shows editable suggestions and marks executed ones", () => {
    render(
      <AnalysisView
        messageId="m1"
        senderAddress="anna@example.com"
        senderNote="my sister"
        analysis={analysis}
      />,
    );
    expect(screen.getByText("Anna asks about lunch on Friday.")).toBeTruthy();
    expect(
      (screen.getByDisplayValue(/gerne!/) as HTMLTextAreaElement).name,
    ).toBe("text");
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
    // The event suggestion was carried out: no button, fields locked.
    expect(screen.queryByRole("button", { name: "Create event" })).toBeNull();
    expect(
      (screen.getByDisplayValue("Lunch with Anna") as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByRole("button", { name: /Re-analyze/ })).toBeTruthy();
    expect(
      screen.getByText(/Notes about anna@example.com: my sister/),
    ).toBeTruthy();
  });
});
