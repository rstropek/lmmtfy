// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MessageNav } from "./message-nav";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

describe("MessageNav", () => {
  beforeEach(() => push.mockReset());

  it("shows position and links", () => {
    render(
      <MessageNav
        newerHref="/mail/n"
        olderHref="/mail/o"
        position={2}
        total={10}
      />,
    );
    expect(screen.getByText("3 of 10")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Older" }).getAttribute("href"),
    ).toBe("/mail/o");
    expect(
      screen.getByRole("link", { name: "Newer" }).getAttribute("href"),
    ).toBe("/mail/n");
    expect(
      screen.getByRole("link", { name: "Latest" }).getAttribute("href"),
    ).toBe("/");
  });

  it("disables navigation at the newest message", () => {
    render(
      <MessageNav
        newerHref={null}
        olderHref="/mail/o"
        position={0}
        total={1}
      />,
    );
    expect(screen.queryByRole("link", { name: "Newer" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Latest" })).toBeNull();
  });

  it("navigates with arrow keys", () => {
    render(
      <MessageNav
        newerHref="/mail/n"
        olderHref="/mail/o"
        position={1}
        total={3}
      />,
    );
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "Home" });
    expect(push.mock.calls).toEqual([["/mail/o"], ["/mail/n"], ["/"]]);
  });

  it("navigates to the older message on swipe left", () => {
    render(
      <MessageNav
        newerHref="/mail/n"
        olderHref="/mail/o"
        position={1}
        total={3}
      />,
    );
    fireEvent.touchStart(window, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(window, {
      changedTouches: [{ clientX: 100, clientY: 110 }],
    });
    expect(push).toHaveBeenCalledWith("/mail/o");
  });

  it("ignores mostly vertical swipes", () => {
    render(
      <MessageNav
        newerHref="/mail/n"
        olderHref="/mail/o"
        position={1}
        total={3}
      />,
    );
    fireEvent.touchStart(window, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchEnd(window, {
      changedTouches: [{ clientX: 180, clientY: 400 }],
    });
    expect(push).not.toHaveBeenCalled();
  });
});
