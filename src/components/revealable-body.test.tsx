// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RevealableBody } from "./revealable-body";

it("hides the body until the user clicks Show email", () => {
  render(<RevealableBody srcDoc="<p>Sale!</p>" category="marketing" />);
  expect(screen.queryByTitle("Email body")).toBeNull();
  expect(screen.getByText(/looks like marketing/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show email" }));
  expect(screen.getByTitle("Email body").getAttribute("srcdoc")).toBe(
    "<p>Sale!</p>",
  );
});
