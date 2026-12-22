// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UnarchivedNotice } from "./unarchived-notice";

describe("UnarchivedNotice", () => {
  it("announces the card is back in play and takes focus", () => {
    render(<UnarchivedNotice />);

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Unarchived! Back in play.");
    expect(status).toHaveFocus();
  });
});
