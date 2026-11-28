// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CategorizationView, hidesBody } from "./categorization-view";

describe("CategorizationView", () => {
  it("shows category, confidence, reason and unsubscribe hint", () => {
    render(
      <CategorizationView
        result={{
          category: "marketing",
          confidence: 0.874,
          reason: "Promotional newsletter.",
          unsubscribe: "https://x.example/u",
          model: "m",
          createdAt: 0,
          keptAt: null,
        }}
      />,
    );
    const banner = screen.getByRole("region", {
      name: "Butler categorization",
    });
    expect(banner.dataset.category).toBe("marketing");
    expect(banner.textContent).toContain("Marketing");
    expect(banner.textContent).toContain("87% sure");
    expect(screen.getByText("Promotional newsletter.")).toBeTruthy();
    expect(
      screen.getByText(/Unsubscribe: https:\/\/x\.example\/u/),
    ).toBeTruthy();
  });

  it("labels notifications as nothing to do", () => {
    render(
      <CategorizationView
        result={{
          category: "notification",
          confidence: 0.9,
          reason: "Sign-in from a new device.",
          unsubscribe: null,
          model: "m",
          createdAt: 0,
          keptAt: null,
        }}
      />,
    );
    const banner = screen.getByRole("region", {
      name: "Butler categorization",
    });
    expect(banner.dataset.category).toBe("notification");
    expect(banner.textContent).toContain("Notification");
    expect(banner.textContent).toContain("nothing to do after reading");
  });
});

describe("hidesBody", () => {
  it("hides spam and marketing but not notifications", () => {
    expect(hidesBody("spam")).toBe(true);
    expect(hidesBody("marketing")).toBe(true);
    expect(hidesBody("notification")).toBe(false);
    expect(hidesBody("regular")).toBe(false);
  });
});
