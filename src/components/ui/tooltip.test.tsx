// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tooltip } from "./tooltip";

describe("Tooltip", () => {
  it("hides the bubble from screen readers so a labelled trigger is announced once", () => {
    render(
      <Tooltip label="Has a free space">
        <span role="img" tabIndex={0} aria-label="Has a free space">
          <span aria-hidden="true">⭐</span>
        </span>
      </Tooltip>,
    );

    const bubble = screen.getByText("Has a free space");
    expect(bubble).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("tooltip")).toBeNull();
    // The trigger keeps its own accessible name.
    expect(screen.getByRole("img", { name: "Has a free space" })).toBeInTheDocument();
  });

  it("renders only the children when there is no label", () => {
    const { container } = render(
      <Tooltip>
        <span>Trigger</span>
      </Tooltip>,
    );

    expect(container.innerHTML).toBe("<span>Trigger</span>");
  });
});
