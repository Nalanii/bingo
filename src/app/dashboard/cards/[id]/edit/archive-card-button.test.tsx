// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ArchiveCardButton } from "./archive-card-button";

const MESSAGE = "Archive this card? It becomes view only. You can unarchive it anytime.";

function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Archive card" }));
  return screen.getByRole("alertdialog", { name: "Archive card" });
}

describe("ArchiveCardButton", () => {
  it("opens a confirm dialog with the archive copy", () => {
    render(<ArchiveCardButton onArchive={vi.fn()} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    const dialog = openDialog();

    expect(dialog).toHaveTextContent(MESSAGE);
    expect(screen.getByRole("button", { name: "Yes, archive it" })).toBeInTheDocument();
  });

  it("closes on Cancel without archiving", async () => {
    const onArchive = vi.fn();
    render(<ArchiveCardButton onArchive={onArchive} />);
    openDialog();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("archives when confirmed", async () => {
    const onArchive = vi.fn().mockResolvedValue(undefined);
    render(<ArchiveCardButton onArchive={onArchive} />);
    openDialog();

    fireEvent.click(screen.getByRole("button", { name: "Yes, archive it" }));

    await waitFor(() => expect(onArchive).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an error result as an alert", async () => {
    const onArchive = vi
      .fn()
      .mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    render(<ArchiveCardButton onArchive={onArchive} />);
    openDialog();

    fireEvent.click(screen.getByRole("button", { name: "Yes, archive it" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
    expect(screen.getByRole("button", { name: "Archive card" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });
});
