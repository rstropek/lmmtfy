// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TriageOptions, type TriageOptionsProps } from "./triage-options";

vi.mock("@/app/mail/[id]/actions", () => ({
  triageAction: vi.fn(async () => ({ error: null })),
}));

const props: TriageOptionsProps = {
  messageId: "m1",
  category: "marketing",
  kept: false,
  hasSender: true,
  onUnsubscribeList: false,
  doneFolderConfigured: true,
};

describe("TriageOptions", () => {
  it("offers trash, done, process as regular and the unsubscribe checkbox", () => {
    render(<TriageOptions {...props} />);
    expect(screen.getByRole("button", { name: "🗑 Trash" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "✓ Read & Done" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Process as regular" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /Add sender to unsubscribe list/ }),
    ).toBeTruthy();
  });

  it("links to settings while no Done folder is configured", () => {
    render(<TriageOptions {...props} doneFolderConfigured={false} />);
    expect(screen.queryByRole("button", { name: "✓ Read & Done" })).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Set up Done folder" })
        .getAttribute("href"),
    ).toBe(`/settings?returnTo=${encodeURIComponent("/mail/m1")}`);
  });

  it("replaces the checkbox when the sender is already listed", () => {
    render(<TriageOptions {...props} onUnsubscribeList />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/Sender is on your/)).toBeTruthy();
  });

  it("warns about unsubscribing from spam", () => {
    render(<TriageOptions {...props} category="spam" />);
    expect(screen.getByText(/can confirm your address/)).toBeTruthy();
  });

  it("puts Read & Done first for notifications", () => {
    render(<TriageOptions {...props} category="notification" />);
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels.slice(0, 2)).toEqual(["✓ Read & Done", "🗑 Trash"]);
    expect(screen.queryByText(/can confirm your address/)).toBeNull();
  });

  it("only offers undo once kept as a regular email", () => {
    render(<TriageOptions {...props} kept />);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "🗑 Trash" })).toBeNull();
  });
});
