// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArchivedSection } from "./archived-section";

describe("ArchivedSection", () => {
  it("names the section with the archived count", () => {
    render(
      <ArchivedSection count={3}>
        <p>Old card</p>
      </ArchivedSection>,
    );

    expect(screen.getByRole("region", { name: "Archived (3)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Archived (3)" })).toBeInTheDocument();
  });

  it("is closed by default, with the heading in the summary", () => {
    const { container } = render(
      <ArchivedSection count={1}>
        <p>Old card</p>
      </ArchivedSection>,
    );

    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(details?.querySelector("summary")).toHaveTextContent("Archived (1)");
  });

  it("renders its children inside the details", () => {
    const { container } = render(
      <ArchivedSection count={1}>
        <p>Old card</p>
      </ArchivedSection>,
    );

    expect(container.querySelector("details")).toContainElement(screen.getByText("Old card"));
  });
});
