// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteDraftButton } from "./delete-draft-button";

function openDialog() {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Delete Reading list" }));
  });
}

/** Clicks a dialog button and lets the exit animation (and the transition) finish. */
async function clickDialogButton(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await vi.advanceTimersByTimeAsync(150);
  });
}

describe("DeleteDraftButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens a confirmation dialog when Delete is clicked", () => {
    render(<DeleteDraftButton draftName="Reading list" onDelete={vi.fn()} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    openDialog();

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText("Delete this draft for good? This can't be undone.")).toBeVisible();
  });

  it("closes without deleting when cancelled", async () => {
    const onDelete = vi.fn();
    render(<DeleteDraftButton draftName="Reading list" onDelete={onDelete} />);
    openDialog();

    await clickDialogButton("Cancel");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("deletes the draft when confirmed", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<DeleteDraftButton draftName="Reading list" onDelete={onDelete} />);
    openDialog();

    await clickDialogButton("Delete draft");

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the error when deleting fails", async () => {
    const onDelete = vi.fn().mockResolvedValue({ ok: false, error: "Couldn't delete that draft." });
    render(<DeleteDraftButton draftName="Reading list" onDelete={onDelete} />);
    openDialog();

    await clickDialogButton("Delete draft");

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't delete that draft.");
  });
});
