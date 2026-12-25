import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeApi } from "../test/fakeApi";
import { renderAt } from "../test/render";

// Afterburn (ADR 0013, A2/A3): the signed-out header's buttons and the auth card's heading.

describe("the signed-out header", () => {
  it("has Sign up as the ink primary and Sign in as the ghost button", async () => {
    fakeApi({});
    renderAt("/signin");
    const account = await screen.findByRole("navigation", { name: "Account" });
    const signUp = within(account).getByRole("link", { name: "Sign up" });
    expect(signUp).toHaveClass("bg-action", "text-on-action");
    expect(signUp).not.toHaveClass("bg-action-solid");
    const signIn = within(account).getByRole("link", { name: "Sign in" });
    expect(signIn).toHaveClass("bg-transparent");
    expect(signIn).not.toHaveClass("bg-action");
  });
});

describe("the auth card", () => {
  it("shows the section heading with its eyebrow, and an ink submit button", async () => {
    fakeApi({});
    renderAt("/signin");
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "Sign in",
    });
    expect(heading).toHaveClass("font-display", "text-2xl");
    expect(screen.getByText("Welcome back")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveClass(
      "bg-action",
    );
  });
});
