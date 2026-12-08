// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Timeline } from "@/lib/agent/events";
import { AgentView } from "./agent-view";

const execute = vi.fn();
vi.mock("@/app/mail/[id]/agent-actions", () => ({
  executeProposalAction: (input: unknown) => execute(input),
  saveSenderNoteAction: vi.fn(),
}));

const timeline: Timeline = {
  runId: "r1",
  status: "done",
  error: null,
  items: [
    { kind: "text", id: "t1", text: "I'll check your calendar." },
    {
      kind: "tool",
      id: "c1",
      name: "get_free_busy",
      args: '{"from":"2026-12-04","to":"2026-12-05"}',
      status: "done",
      result: "No busy times between 2026-12-04T00:00 and 2026-12-05T00:00.",
    },
  ],
  proposal: {
    summary: "Anna asks about lunch on Friday; you are free.",
    timeZone: "Europe/Vienna",
    knownAddresses: ["anna@example.org", "me@example.com"],
    events: { e1: '2026-12-01 19:00 – 21:00 [busy]; "Dinner"' },
    operations: [
      {
        kind: "reply",
        title: "Accept",
        reason: "You are free.",
        preselect: true,
        text: "Hi Anna,\ngerne!\nRainer",
        mode: "send",
      },
      {
        kind: "forward",
        title: "Tell Bob",
        reason: "He organizes lunches.",
        preselect: false,
        to: ["bob@elsewhere.test"],
        cc: [],
        text: "FYI",
        mode: "send",
      },
      {
        kind: "deleteEvent",
        title: "Cancel dinner",
        reason: "Replaced by lunch.",
        preselect: true,
        eventRef: "e1",
        comment: null,
      },
    ],
  },
};

describe("AgentView", () => {
  it("offers to start before any run", () => {
    render(
      <AgentView
        messageId="m1"
        senderAddress="anna@example.org"
        senderNote={null}
        stored={null}
      />,
    );
    expect(screen.getByRole("button", { name: "✨ Process" })).toBeDefined();
    expect(screen.queryByText(/Execute/)).toBeNull();
  });

  it("starts on Enter with a multi-line instruction (Shift+Enter = newline)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 500 }));
    render(
      <AgentView
        messageId="m1"
        senderAddress={null}
        senderNote={null}
        stored={null}
      />,
    );
    const field = screen.getByLabelText("Instruction for the agent");
    expect(field.tagName).toBe("TEXTAREA");
    await userEvent.type(field, "decline{Shift>}{Enter}{/Shift}politely");
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.type(field, "{Enter}");
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.instruction).toBe("decline\npolitely");
    fetchMock.mockRestore();
  });

  it("shows a stored proposal with preselected, editable operations", async () => {
    execute.mockResolvedValue({ error: "x", results: [] });
    render(
      <AgentView
        messageId="m1"
        senderAddress="anna@example.org"
        senderNote="my sister"
        stored={{ runId: "r1", timeline, executed: [2], instruction: null }}
      />,
    );
    expect(
      screen.getByText("Anna asks about lunch on Friday; you are free."),
    ).toBeDefined();
    // The research is collapsed behind the result.
    expect(
      screen.getByText(/How the agent got there \(1 lookups\)/),
    ).toBeDefined();
    // Executed operations are done; the forward to a stranger is flagged.
    expect(screen.getByText(/Cancel dinner ✓/)).toBeDefined();
    expect(
      screen.getByText(
        /Not seen in this email or your history: bob@elsewhere.test/,
      ),
    ).toBeDefined();

    const text = screen.getByDisplayValue(/gerne!/);
    await userEvent.clear(text);
    await userEvent.type(text, "Ja!");
    await userEvent.click(
      screen.getByRole("button", { name: "Execute 1 & Read & Done" }),
    );
    expect(execute).toHaveBeenCalledWith({
      messageId: "m1",
      runId: "r1",
      disposition: "done",
      operations: [
        {
          index: 0,
          op: expect.objectContaining({ kind: "reply", text: "Ja!" }),
        },
      ],
    });
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("button", { name: "↻ Again" })).toBeDefined();
  });
});
