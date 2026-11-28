// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TriageOptions, type TriageOptionsProps } from "./triage-options";

vi.mock("@/app/mail/[id]/actions", () => ({
  triageAction: vi.fn(async () => ({ error: null })),
}));

const props: TriageOptionsProps = {
  messageId: "m1",
  category: "marketing",
  kept: false,
  senderAddress: "news@shop.example",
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

  it("puts the likely action leftmost", () => {
    const expected = {
      spam: ["🗑 Trash", "✓ Read & Done", "Process as regular"],
      marketing: ["🗑 Trash", "✓ Read & Done", "Process as regular"],
      notification: ["✓ Read & Done", "🗑 Trash", "Process as regular"],
      regular: ["✓ Read & Done", "🗑 Trash"],
    } as const;
    for (const [category, labels] of Object.entries(expected)) {
      const { unmount } = render(
        <TriageOptions
          {...props}
          category={category as keyof typeof expected}
        />,
      );
      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(
        labels,
      );
      unmount();
    }
  });

  it("puts optional rows above the buttons so the buttons never move", () => {
    const { container } = render(<TriageOptions {...props} />);
    const form = container.querySelector("form");
    expect(form?.lastElementChild?.querySelector("button")).toBeTruthy();
  });

  it("puts Undo where Process as regular was once kept", () => {
    render(<TriageOptions {...props} kept />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "✓ Read & Done",
      "🗑 Trash",
      "Undo",
    ]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Process as regular" }),
    ).toBeNull();
  });

  it("offers only done and trash for regular emails", () => {
    render(<TriageOptions {...props} category="regular" />);
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["✓ Read & Done", "🗑 Trash"]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  describe("sender review offer on Trash", () => {
    afterEach(() => vi.restoreAllMocks());
    const spy = (answer: boolean) => ({
      confirm: vi.spyOn(window, "confirm").mockReturnValue(answer),
      open: vi.spyOn(window, "open").mockReturnValue(null),
    });
    // jsdom does not implement form submission; we only care about the click handler.
    const clickTrash = () =>
      fireEvent.click(screen.getByRole("button", { name: "🗑 Trash" }));

    it("asks when the unsubscribe box is ticked and opens the review", () => {
      const { confirm, open } = spy(true);
      render(<TriageOptions {...props} />);
      fireEvent.click(screen.getByRole("checkbox"));
      clickTrash();
      expect(confirm).toHaveBeenCalledOnce();
      expect(open).toHaveBeenCalledWith(
        "/sender/news%40shop.example",
        "_blank",
        "noopener",
      );
    });

    it("asks when the sender is already on the list", () => {
      const { confirm } = spy(false);
      render(<TriageOptions {...props} onUnsubscribeList />);
      clickTrash();
      expect(confirm).toHaveBeenCalledOnce();
    });

    it("does not ask without the list, or for other categories", () => {
      const { confirm } = spy(true);
      render(<TriageOptions {...props} />);
      clickTrash();
      render(<TriageOptions {...props} category="spam" onUnsubscribeList />);
      fireEvent.click(screen.getAllByRole("button", { name: "🗑 Trash" })[1]);
      expect(confirm).not.toHaveBeenCalled();
    });
  });
});
