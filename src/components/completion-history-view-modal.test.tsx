// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import type {
  CompletionHistoryEntry,
  CompletionHistoryResult,
} from "@/app/dashboard/cards/[id]/play/actions";
import { CompletionHistoryViewModal } from "./completion-history-view-modal";

const square: Square = {
  id: "square-1",
  position: 0,
  label: "Read a book",
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
};

const older: CompletionHistoryEntry = {
  id: "e1",
  completedAt: "2026-06-10T12:00:00.000Z",
  note: "First go\nsecond line",
  photoUrl: "https://example.com/older.jpg",
};
const newer: CompletionHistoryEntry = {
  id: "e2",
  completedAt: "2026-08-01T12:00:00.000Z",
};

function renderModal(result: CompletionHistoryResult | Promise<CompletionHistoryResult>) {
  const onClose = vi.fn();
  const loadHistory = vi.fn(() => Promise.resolve(result));
  render(
    <CompletionHistoryViewModal square={square} loadHistory={loadHistory} onClose={onClose} />,
  );
  return { onClose, loadHistory };
}

describe("CompletionHistoryViewModal", () => {
  it("shows a loading state first", async () => {
    renderModal({ ok: true, entries: [] });
    expect(screen.getByText("Loading…")).toBeTruthy();
    await screen.findByText("No completions logged yet.");
  });

  it("lists entries newest first with dates, notes and photos", async () => {
    // Deliberately passed oldest first to prove the defensive sort.
    renderModal({ ok: true, entries: [older, newer] });
    await screen.findByText("August 1, 2026");

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("August 1, 2026")).toBeTruthy();
    expect(within(items[1]).getByText("June 10, 2026")).toBeTruthy();
    expect(within(items[1]).getByText(/First go/)).toBeTruthy();
    expect(
      within(items[1]).getByText("June 10, 2026").closest("time")?.getAttribute("datetime"),
    ).toBe(older.completedAt);
    expect(screen.getByRole("button", { name: "View photo, entry 2 of 2" })).toBeTruthy();
    expect(screen.getByAltText("Photo for entry 2")).toBeTruthy();
  });

  it("shows 'No date' for an undated entry and orders it by when it was logged", async () => {
    const undated: CompletionHistoryEntry = {
      id: "e3",
      completedAt: null,
      loggedAt: "2026-07-01T12:00:00.000Z",
      note: "Done, no date",
    };
    renderModal({ ok: true, entries: [older, undated, newer] });
    await screen.findByText("No date");

    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("August 1, 2026")).toBeTruthy();
    expect(within(items[1]).getByText("No date")).toBeTruthy();
    expect(within(items[1]).getByText("Done, no date")).toBeTruthy();
    expect(within(items[2]).getByText("June 10, 2026")).toBeTruthy();
    expect(items[1].querySelector("time")).toBeNull();
  });

  it("shows only the date for an entry with no note or photo", async () => {
    renderModal({ ok: true, entries: [newer] });
    await screen.findByText("August 1, 2026");
    const item = screen.getByRole("listitem");
    expect(within(item).queryByRole("button")).toBeNull();
    expect(within(item).queryByRole("img")).toBeNull();
    expect(item.textContent).toBe("August 1, 2026");
  });

  it("shows a friendly empty state", async () => {
    renderModal({ ok: true, entries: [] });
    expect(await screen.findByText("No completions logged yet.")).toBeTruthy();
  });

  it("shows the error when loading fails", async () => {
    renderModal({ ok: false, error: "Card not found." });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Card not found.");
  });

  it("shows a generic error when loading throws", async () => {
    const loadHistory = vi.fn(() => Promise.reject(new Error("boom")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <CompletionHistoryViewModal square={square} loadHistory={loadHistory} onClose={vi.fn()} />,
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Something went wrong. Try again.");
  });

  it("shows initialEntries at once without loading or calling loadHistory", () => {
    const loadHistory = vi.fn(() =>
      Promise.resolve<CompletionHistoryResult>({ ok: true, entries: [] }),
    );
    render(
      <CompletionHistoryViewModal
        square={square}
        loadHistory={loadHistory}
        onClose={vi.fn()}
        initialEntries={[older, newer]}
      />,
    );
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.getByText("August 1, 2026")).toBeTruthy();
    expect(screen.getByText("June 10, 2026")).toBeTruthy();
    expect(loadHistory).not.toHaveBeenCalled();
  });

  it("reports a successful load through onLoaded", async () => {
    const onLoaded = vi.fn();
    render(
      <CompletionHistoryViewModal
        square={square}
        loadHistory={() => Promise.resolve({ ok: true, entries: [older, newer] })}
        onClose={vi.fn()}
        onLoaded={onLoaded}
      />,
    );
    await screen.findByText("August 1, 2026");
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledWith([newer, older]);
  });

  it("does not call onLoaded when loading fails or throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onLoaded = vi.fn();
    const { unmount } = render(
      <CompletionHistoryViewModal
        square={square}
        loadHistory={() => Promise.resolve({ ok: false, error: "Card not found." })}
        onClose={vi.fn()}
        onLoaded={onLoaded}
      />,
    );
    await screen.findByRole("alert");
    unmount();
    render(
      <CompletionHistoryViewModal
        square={square}
        loadHistory={() => Promise.reject(new Error("boom"))}
        onClose={vi.fn()}
        onLoaded={onLoaded}
      />,
    );
    await screen.findByRole("alert");
    expect(onLoaded).not.toHaveBeenCalled();
  });

  it("opens the photo in a lightbox and closes it again", async () => {
    renderModal({ ok: true, entries: [older] });
    fireEvent.click(await screen.findByRole("button", { name: "View photo, entry 1 of 1" }));
    expect(screen.getByRole("dialog", { name: "Completion photo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close photo" }));
    expect(screen.queryByRole("dialog", { name: "Completion photo" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Completion history for Read a book" })).toBeTruthy();
  });

  it("closes on Escape after the exit animation", async () => {
    const { onClose } = renderModal({ ok: true, entries: [newer] });
    await screen.findByText("August 1, 2026");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes from the close button", async () => {
    const { onClose } = renderModal({ ok: true, entries: [newer] });
    await screen.findByText("August 1, 2026");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes when the overlay is clicked", async () => {
    const { onClose } = renderModal({ ok: true, entries: [newer] });
    await screen.findByText("August 1, 2026");
    fireEvent.click(screen.getByRole("dialog").parentElement!);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("offers no editing controls", async () => {
    renderModal({ ok: true, entries: [older, newer] });
    await screen.findByText("August 1, 2026");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector("input")).toBeNull();
    expect(document.querySelector("textarea")).toBeNull();
    expect(screen.queryByText(/Add photo|Replace photo/)).toBeNull();
    expect(screen.queryByText(/Remove/)).toBeNull();
    expect(screen.queryByText(/Undo/)).toBeNull();
  });
});
