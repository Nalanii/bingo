// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnarchiveCardButton } from "./unarchive-card-button";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/dashboard/cards/card-1/play",
}));

describe("UnarchiveCardButton", () => {
  beforeEach(() => {
    replace.mockClear();
  });

  it("unarchives on click, with no confirmation, then reloads with the unarchived notice", async () => {
    const onUnarchive = vi.fn().mockResolvedValue({ ok: true });
    render(<UnarchiveCardButton onUnarchive={onUnarchive} />);

    fireEvent.click(screen.getByRole("button", { name: "Unarchive" }));

    expect(onUnarchive).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/dashboard/cards/card-1/play?unarchived=1", {
        scroll: false,
      }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the error and stays put when unarchiving fails", async () => {
    const onUnarchive = vi
      .fn()
      .mockResolvedValue({ ok: false, error: "Something went wrong unarchiving your card." });
    render(<UnarchiveCardButton onUnarchive={onUnarchive} />);

    fireEvent.click(screen.getByRole("button", { name: "Unarchive" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong unarchiving your card.",
    );
    expect(replace).not.toHaveBeenCalled();
  });
});
