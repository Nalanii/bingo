// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import type { CompletionHistoryEntry } from "@/app/dashboard/cards/[id]/play/actions";
import {
  getSquareCompletionHistory,
  removeSquareCompletionPhoto,
  updateSquareCompletionDate,
  updateSquareCompletionNote,
  uploadSquareCompletionPhoto,
} from "@/app/dashboard/cards/[id]/play/actions";
import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import { MAX_PHOTO_SIZE_BYTES } from "@/lib/completion-photos";
import { compressPhotoToFit } from "@/lib/compress-photo";
import { CompletionHistoryModal, NOTE_AUTOSAVE_DELAY_MS } from "./completion-history-modal";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/app/dashboard/cards/[id]/play/actions", () => ({
  getSquareCompletionHistory: vi.fn(),
  updateSquareCompletionDate: vi.fn(),
  updateSquareCompletionNote: vi.fn(),
  uploadSquareCompletionPhoto: vi.fn(),
  removeSquareCompletionPhoto: vi.fn(),
}));

// jsdom has no canvas encoder, so the compression itself is covered by
// compress-photo.test.ts; here it's mocked to test the modal's handling.
vi.mock("@/lib/compress-photo", () => ({
  compressPhotoToFit: vi.fn(),
}));

const mockGetHistory = vi.mocked(getSquareCompletionHistory);
const mockUpdateDate = vi.mocked(updateSquareCompletionDate);
const mockUpdateNote = vi.mocked(updateSquareCompletionNote);
const mockUploadPhoto = vi.mocked(uploadSquareCompletionPhoto);
const mockRemovePhoto = vi.mocked(removeSquareCompletionPhoto);
const mockCompress = vi.mocked(compressPhotoToFit);

/** Builds a fake image File of the given size, for upload-control tests. */
function makeImageFile(name: string, sizeBytes: number, type = "image/png"): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

const cardId = "card-1";
const square: Square = {
  id: "square-1",
  position: 0,
  label: "Read a book",
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
};

const initialNote = "Original note";
const baseEntry: CompletionHistoryEntry = {
  id: "entry-1",
  completedAt: "2026-08-01T12:00:00.000Z",
  note: initialNote,
};

function renderModal(props: Partial<Parameters<typeof CompletionHistoryModal>[0]> = {}) {
  const onClose = props.onClose ?? vi.fn();
  const onEntriesChange = props.onEntriesChange ?? vi.fn();
  render(
    <CompletionHistoryModal
      cardId={cardId}
      square={square}
      {...props}
      onClose={onClose}
      onEntriesChange={onEntriesChange}
    />,
    { wrapper: UnsavedChangesProvider },
  );
  return { onClose, onEntriesChange };
}

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Waits for the loaded row's controls, since they only exist after the initial fetch resolves. */
async function getControls() {
  const dateInput = await screen.findByLabelText("Completion date, entry 1 of 1");
  const noteTextarea = screen.getByLabelText("Note, entry 1 of 1");
  return { dateInput, noteTextarea };
}

/** Waits long enough for any save, refetch or exit animation (a real 150ms timeout) to have run. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 250));
}

describe("CompletionHistoryModal", () => {
  beforeEach(() => {
    mockGetHistory.mockReset();
    mockUpdateDate.mockReset();
    mockUpdateNote.mockReset();
    mockUploadPhoto.mockReset();
    mockRemovePhoto.mockReset();
    mockCompress.mockReset();
    mockGetHistory.mockResolvedValue({ ok: true, entries: [baseEntry] });
    mockUpdateDate.mockResolvedValue({ ok: true });
    mockUpdateNote.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("saves a date as soon as a valid one is picked", async () => {
    const { onEntriesChange } = renderModal();
    const { dateInput } = await getControls();

    fireEvent.change(dateInput, { target: { value: "2026-08-05" } });

    await waitFor(() => expect(mockUpdateDate).toHaveBeenCalledTimes(1));
    expect(mockUpdateDate).toHaveBeenCalledWith(cardId, square.id, "entry-1", expect.any(String));
    expect(mockUpdateNote).not.toHaveBeenCalled();
    await waitFor(() => expect(mockGetHistory).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(onEntriesChange).toHaveBeenLastCalledWith([baseEntry]);
  });

  it("does nothing for a cleared date", async () => {
    renderModal();
    const { dateInput } = await getControls();

    fireEvent.change(dateInput, { target: { value: "" } });
    await settle();

    expect(mockUpdateDate).not.toHaveBeenCalled();
    expect(mockGetHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // A cleared input is not the same as removing the date.
    expect(screen.getByRole("button", { name: "Clear date, entry 1 of 1" })).toBeInTheDocument();
  });

  describe("optional date", () => {
    const undatedEntry: CompletionHistoryEntry = {
      id: "entry-1",
      completedAt: null,
      loggedAt: "2026-08-01T12:00:00.000Z",
    };
    const clearName = "Clear date, entry 1 of 1";
    const todayName = "Set date to today, entry 1 of 1";

    it("shows 'No date' and a Today chip for an undated entry, with the input enabled", async () => {
      mockGetHistory.mockResolvedValue({ ok: true, entries: [undatedEntry] });
      renderModal();
      const { dateInput } = await getControls();

      expect(screen.getByText("No date")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: todayName })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: clearName })).not.toBeInTheDocument();
      expect(dateInput).toHaveValue("");
      expect(dateInput).toBeEnabled();
    });

    it("shows a clear button, and no 'No date' text, for a dated entry", async () => {
      renderModal();
      const { dateInput } = await getControls();

      expect(screen.getByRole("button", { name: clearName })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: todayName })).not.toBeInTheDocument();
      expect(screen.queryByText("No date")).not.toBeInTheDocument();
      expect(dateInput).toHaveValue("2026-08-01");
    });

    it("saves today's date when Today is tapped", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 7, 20, 15, 30));
      const datedEntry = { ...undatedEntry, completedAt: new Date(2026, 7, 20).toISOString() };
      mockGetHistory
        .mockResolvedValueOnce({ ok: true, entries: [undatedEntry] })
        .mockResolvedValueOnce({ ok: true, entries: [datedEntry] });
      const { onEntriesChange } = renderModal();
      const { dateInput } = await getControls();

      fireEvent.click(screen.getByRole("button", { name: todayName }));

      expect(dateInput).toHaveValue("2026-08-20");
      expect(screen.getByRole("button", { name: clearName })).toBeInTheDocument();
      await waitFor(() => expect(onEntriesChange).toHaveBeenLastCalledWith([datedEntry]));
      expect(mockUpdateDate).toHaveBeenCalledTimes(1);
      expect(mockUpdateDate).toHaveBeenCalledWith(
        cardId,
        square.id,
        "entry-1",
        new Date(2026, 7, 20).toISOString(),
      );
      expect(await screen.findByText("Saved")).toBeInTheDocument();
    });

    it("saves null when the clear button is tapped on a dated entry", async () => {
      const removed = { ...baseEntry, completedAt: null, loggedAt: "2026-08-01T12:00:00.000Z" };
      mockGetHistory
        .mockResolvedValueOnce({ ok: true, entries: [baseEntry] })
        .mockResolvedValueOnce({ ok: true, entries: [removed] });
      const { onEntriesChange } = renderModal();
      const { dateInput } = await getControls();

      fireEvent.click(screen.getByRole("button", { name: clearName }));

      expect(dateInput).toHaveValue("");
      expect(screen.getByRole("button", { name: todayName })).toBeInTheDocument();
      await waitFor(() => expect(onEntriesChange).toHaveBeenLastCalledWith([removed]));
      expect(mockUpdateDate).toHaveBeenCalledTimes(1);
      expect(mockUpdateDate).toHaveBeenCalledWith(cardId, square.id, "entry-1", null);
      expect(await screen.findByText("Saved")).toBeInTheDocument();
    });

    it("restores the date and the clear button when clearing fails", async () => {
      mockUpdateDate.mockResolvedValue({ ok: false, error: "Bad date." });
      const { onEntriesChange } = renderModal();
      const { dateInput } = await getControls();
      vi.mocked(onEntriesChange).mockClear();

      fireEvent.click(screen.getByRole("button", { name: clearName }));

      expect(await screen.findByText("Bad date.")).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: clearName })).toBeInTheDocument(),
      );
      expect(screen.queryByRole("button", { name: todayName })).not.toBeInTheDocument();
      expect(dateInput).toHaveValue("2026-08-01");
      expect(onEntriesChange).not.toHaveBeenCalled();
      expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    });

    it("restores the Today chip when saving today's date throws", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      mockGetHistory.mockResolvedValue({ ok: true, entries: [undatedEntry] });
      mockUpdateDate.mockRejectedValue(new Error("network"));
      renderModal();
      const { dateInput } = await getControls();

      fireEvent.click(screen.getByRole("button", { name: todayName }));

      expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: todayName })).toBeInTheDocument(),
      );
      expect(dateInput).toHaveValue("");
    });

    it("saves a typed date on an undated entry and swaps the chip for the clear button", async () => {
      mockGetHistory.mockResolvedValue({ ok: true, entries: [undatedEntry] });
      renderModal();
      const { dateInput } = await getControls();

      fireEvent.change(dateInput, { target: { value: "2026-08-05" } });

      expect(screen.getByRole("button", { name: clearName })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: todayName })).not.toBeInTheDocument();
      expect(screen.queryByText("No date")).not.toBeInTheDocument();
      await waitFor(() => expect(mockUpdateDate).toHaveBeenCalledTimes(1));
      expect(mockUpdateDate).toHaveBeenCalledWith(
        cardId,
        square.id,
        "entry-1",
        new Date(2026, 7, 5).toISOString(),
      );
    });

    it("does not save when the input is cleared by hand", async () => {
      renderModal();
      const { dateInput } = await getControls();

      fireEvent.change(dateInput, { target: { value: "" } });
      await settle();

      expect(mockUpdateDate).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("re-sorts locally by logged time when the refetch fails after removing a date", async () => {
      // Backdated: completed Aug 1 but logged Aug 20, so without its date it
      // becomes the newest entry.
      const backdated: CompletionHistoryEntry = {
        id: "entry-a",
        completedAt: "2026-08-01T12:00:00.000Z",
        loggedAt: "2026-08-20T12:00:00.000Z",
      };
      const middle: CompletionHistoryEntry = {
        id: "entry-b",
        completedAt: "2026-08-10T12:00:00.000Z",
        loggedAt: "2026-08-10T12:00:00.000Z",
      };
      mockGetHistory
        .mockResolvedValueOnce({ ok: true, entries: [middle, backdated] })
        .mockResolvedValueOnce({ ok: false, error: "Something went wrong. Try again." });
      const { onEntriesChange } = renderModal();
      await screen.findByLabelText("Completion date, entry 1 of 2");

      fireEvent.click(screen.getByRole("button", { name: "Clear date, entry 1 of 2" }));

      await waitFor(() =>
        expect(onEntriesChange).toHaveBeenLastCalledWith([
          { ...backdated, completedAt: null },
          middle,
        ]),
      );
      // Display order is oldest first, so the undated entry is now last.
      expect(
        screen.getByRole("button", { name: "Set date to today, entry 2 of 2" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Clear date, entry 1 of 2" })).toBeInTheDocument();
    });

    it("keeps a legacy entry's place when the refetch fails after removing its date", async () => {
      const older: CompletionHistoryEntry = {
        id: "entry-a",
        completedAt: "2026-08-01T12:00:00.000Z",
      };
      const newer: CompletionHistoryEntry = {
        id: "entry-b",
        completedAt: "2026-08-10T12:00:00.000Z",
      };
      mockGetHistory
        .mockResolvedValueOnce({ ok: true, entries: [newer, older] })
        .mockResolvedValueOnce({ ok: false, error: "Something went wrong. Try again." });
      const { onEntriesChange } = renderModal();
      await screen.findByLabelText("Completion date, entry 1 of 2");

      fireEvent.click(screen.getByRole("button", { name: "Clear date, entry 1 of 2" }));

      await waitFor(() =>
        expect(onEntriesChange).toHaveBeenLastCalledWith([
          newer,
          { ...older, completedAt: null, loggedAt: older.completedAt },
        ]),
      );
    });
  });

  it("uses the log dialog's note placeholder", async () => {
    renderModal();
    const { noteTextarea } = await getControls();

    expect(noteTextarea).toHaveAttribute("placeholder", "How did it go?");
  });

  it("shows Replace photo and Remove photo together only when the entry has a photo", async () => {
    mockGetHistory.mockResolvedValue({
      ok: true,
      entries: [
        { ...baseEntry, photoUrl: "https://storage.example/photo.png" },
        { ...baseEntry, id: "entry-2" },
      ],
    });
    renderModal();

    const replace = await screen.findByRole("button", { name: "Replace photo" });
    const remove = screen.getByRole("button", { name: "Remove photo" });
    expect(screen.getAllByRole("button", { name: "Remove photo" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Add photo" })).toBeInTheDocument();
    expect(remove.parentElement).toBe(replace.parentElement);
    expect(screen.getAllByRole("button", { name: "Replace photo" })).toHaveLength(1);
  });

  it("saves a note on blur", async () => {
    renderModal();
    const { noteTextarea } = await getControls();

    fireEvent.change(noteTextarea, { target: { value: "Updated note" } });
    fireEvent.blur(noteTextarea);

    await waitFor(() => expect(mockUpdateNote).toHaveBeenCalledTimes(1));
    expect(mockUpdateNote).toHaveBeenCalledWith(cardId, square.id, "entry-1", "Updated note");
    expect(mockUpdateDate).not.toHaveBeenCalled();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("does not save a note on blur when it is unchanged", async () => {
    renderModal();
    const { noteTextarea } = await getControls();

    fireEvent.blur(noteTextarea);
    await settle();

    expect(mockUpdateNote).not.toHaveBeenCalled();
  });

  it("saves a note after the typing pause", async () => {
    renderModal();
    const { noteTextarea } = await getControls();
    vi.useFakeTimers();

    fireEvent.change(noteTextarea, { target: { value: "Updated" } });
    fireEvent.change(noteTextarea, { target: { value: "Updated note" } });
    await act(async () => {
      vi.advanceTimersByTime(NOTE_AUTOSAVE_DELAY_MS - 1);
    });
    expect(mockUpdateNote).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(mockUpdateNote).toHaveBeenCalledTimes(1);
    expect(mockUpdateNote).toHaveBeenCalledWith(cardId, square.id, "entry-1", "Updated note");
  });

  it("saves a pending note before closing", async () => {
    const { onClose } = renderModal();
    const { noteTextarea } = await getControls();

    fireEvent.change(noteTextarea, { target: { value: "Updated note" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockUpdateNote).toHaveBeenCalledTimes(1);
    expect(mockUpdateNote).toHaveBeenCalledWith(cardId, square.id, "entry-1", "Updated note");
    expect(mockUpdateNote.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(onClose).mock.invocationCallOrder[0],
    );
  });

  it("closes right away when no note save is pending", async () => {
    const { onClose } = renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockUpdateNote).not.toHaveBeenCalled();
  });

  it("stays open with the typed note when the save on close fails", async () => {
    mockUpdateNote.mockResolvedValue({ ok: false, error: "Bad note." });
    const { onClose } = renderModal();
    const { noteTextarea } = await getControls();

    fireEvent.change(noteTextarea, { target: { value: "Updated note" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(await screen.findByText("Bad note.")).toBeInTheDocument();
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(noteTextarea).toHaveValue("Updated note");
    expect(
      screen.getByRole("dialog", { name: `Completion history for ${square.label}` }),
    ).toBeInTheDocument();
  });

  describe("unsaved changes", () => {
    const typeNote = (noteTextarea: HTMLElement, value: string) =>
      fireEvent.change(noteTextarea, { target: { value } });

    it("does not guard an unload when no note was edited", async () => {
      renderModal();
      await getControls();

      expect(unloadPrevented()).toBe(false);
    });

    it("guards from the first keystroke until the note is saved", async () => {
      let finishSave: () => void = () => {};
      mockUpdateNote.mockReturnValue(
        new Promise((resolve) => (finishSave = () => resolve({ ok: true }))),
      );
      renderModal();
      const { noteTextarea } = await getControls();

      typeNote(noteTextarea, "Updated note");
      // Still inside the typing pause.
      expect(mockUpdateNote).not.toHaveBeenCalled();
      expect(unloadPrevented()).toBe(true);

      fireEvent.blur(noteTextarea);
      await waitFor(() => expect(mockUpdateNote).toHaveBeenCalled());
      expect(unloadPrevented()).toBe(true);

      await act(async () => finishSave());
      expect(unloadPrevented()).toBe(false);
    });

    it("ignores surrounding whitespace", async () => {
      renderModal();
      const { noteTextarea } = await getControls();

      typeNote(noteTextarea, `  ${initialNote}\n`);

      expect(unloadPrevented()).toBe(false);
    });

    it("keeps guarding when a note save fails", async () => {
      mockUpdateNote.mockResolvedValue({ ok: false, error: "Bad note." });
      renderModal();
      const { noteTextarea } = await getControls();

      typeNote(noteTextarea, "Updated note");
      fireEvent.blur(noteTextarea);
      await screen.findByText("Bad note.");

      expect(unloadPrevented()).toBe(true);
    });
  });

  it("shows a date error under the date input, not the note textarea", async () => {
    mockUpdateDate.mockResolvedValue({
      ok: false,
      error: "Completion date can't be in the future.",
    });
    renderModal();
    const { dateInput, noteTextarea } = await getControls();

    fireEvent.change(dateInput, { target: { value: "2026-08-05" } });

    await waitFor(() => expect(mockUpdateDate).toHaveBeenCalledTimes(1));
    const dateError = await screen.findByText("Completion date can't be in the future.");
    // Each field's error renders directly under that field, so the date
    // error must be the date input's sibling, not something near the note.
    expect(dateInput.parentElement?.nextElementSibling).toBe(dateError);
    expect(noteTextarea.nextElementSibling?.textContent ?? "").not.toContain(
      "Completion date can't be in the future.",
    );
    // The failed save keeps the picked date and skips the refetch.
    expect(dateInput).toHaveValue("2026-08-05");
    expect(mockGetHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("keeps both a date error and a note error visible when both saves fail for the same entry", async () => {
    mockUpdateDate.mockResolvedValue({ ok: false, error: "Bad date." });
    mockUpdateNote.mockResolvedValue({ ok: false, error: "Bad note." });
    renderModal();
    const { dateInput, noteTextarea } = await getControls();

    fireEvent.change(dateInput, { target: { value: "2026-08-05" } });
    fireEvent.change(noteTextarea, { target: { value: "Updated note" } });
    fireEvent.blur(noteTextarea);

    expect(await screen.findByText("Bad date.")).toBeInTheDocument();
    expect(await screen.findByText("Bad note.")).toBeInTheDocument();
    expect(noteTextarea).toHaveValue("Updated note");
  });

  it("has no Save button", async () => {
    renderModal();
    await getControls();

    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("shows Undo completion only when onUndo is given", async () => {
    renderModal();
    await getControls();

    expect(screen.queryByRole("button", { name: "Undo completion" })).not.toBeInTheDocument();
  });

  it("asks before undoing, then calls onUndo", async () => {
    const onUndo = vi.fn();
    renderModal({ onUndo });
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));

    const confirm = screen.getByRole("alertdialog", {
      name: `Undo completion of ${square.label}?`,
    });
    expect(confirm).toHaveTextContent(
      `Undo completion of ${square.label}? This permanently deletes its completion history.`,
    );
    expect(onUndo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => expect(onUndo).toHaveBeenCalledTimes(1));
  });

  it("does not undo when the confirmation is cancelled", async () => {
    const onUndo = vi.fn();
    renderModal({ onUndo });
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("wraps Tab from the last control to the close button", async () => {
    renderModal({ onUndo: vi.fn() });
    await getControls();

    const undoButton = screen.getByRole("button", { name: "Undo completion" });
    undoButton.focus();
    fireEvent.keyDown(undoButton, { key: "Tab" });

    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("closes only the undo confirmation on Escape, leaving the modal open", async () => {
    const onUndo = vi.fn();
    const { onClose } = renderModal({ onUndo });
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("closes only the undo confirmation on a backdrop click, leaving the modal open", async () => {
    const onUndo = vi.fn();
    const { onClose } = renderModal({ onUndo });
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    const overlay = screen.getByRole("alertdialog").parentElement as HTMLElement;
    fireEvent.click(overlay);
    await settle();

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
  });

  describe("photo lightbox", () => {
    async function openLightbox() {
      mockGetHistory.mockResolvedValue({
        ok: true,
        entries: [{ ...baseEntry, photoUrl: "https://storage.example/photo.png" }],
      });
      const { onClose } = renderModal();
      await getControls();
      fireEvent.click(screen.getByRole("button", { name: /View photo/ }));
      expect(screen.getByRole("dialog", { name: "Completion photo" })).toBeInTheDocument();
      return { onClose };
    }

    it("closes only the lightbox on Escape", async () => {
      const { onClose } = await openLightbox();

      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });

      expect(screen.queryByRole("dialog", { name: "Completion photo" })).not.toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("closes only the lightbox on a backdrop click", async () => {
      const { onClose } = await openLightbox();

      const overlay = screen.getByRole("dialog", { name: "Completion photo" })
        .parentElement as HTMLElement;
      fireEvent.click(overlay);
      await settle();

      expect(screen.queryByRole("dialog", { name: "Completion photo" })).not.toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  it("hides the character counter for a short note and shows it once the note nears the length limit", async () => {
    renderModal();
    const { noteTextarea } = await getControls();

    expect(screen.queryByText(`${initialNote.length}/${MAX_NOTE_LENGTH}`)).not.toBeInTheDocument();

    const longNote = "a".repeat(Math.ceil(MAX_NOTE_LENGTH * 0.8));
    fireEvent.change(noteTextarea, { target: { value: longNote } });

    expect(screen.getByText(`${longNote.length}/${MAX_NOTE_LENGTH}`)).toBeInTheDocument();
  });

  it("uploads a photo and shows its thumbnail on success", async () => {
    mockUploadPhoto.mockResolvedValue({ ok: true, photoUrl: "https://storage.example/photo.png" });
    renderModal();
    await getControls();

    const addButton = screen.getByRole("button", { name: "Add photo" });
    fireEvent.click(addButton);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeImageFile("photo.png", 1024);
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(mockUploadPhoto).toHaveBeenCalledTimes(1));
    expect(mockUploadPhoto).toHaveBeenCalledWith(
      cardId,
      square.id,
      "entry-1",
      expect.any(FormData),
    );
    expect(await screen.findByAltText("Photo for entry 1")).toBeInTheDocument();
  });

  it("shows a transient Saved confirmation after a photo upload", async () => {
    mockUploadPhoto.mockResolvedValue({ ok: true, photoUrl: "https://storage.example/photo.png" });
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeImageFile("photo.png", 1024)] } });

    await waitFor(() => expect(mockUploadPhoto).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    // A photo change alone shouldn't save the date or note.
    expect(mockUpdateDate).not.toHaveBeenCalled();
    expect(mockUpdateNote).not.toHaveBeenCalled();
  });

  it("uploads a photo within the limit as-is, without compressing it", async () => {
    mockUploadPhoto.mockResolvedValue({ ok: true, photoUrl: "https://storage.example/photo.png" });
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeImageFile("photo.jpg", MAX_PHOTO_SIZE_BYTES, "image/jpeg");
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(mockUploadPhoto).toHaveBeenCalledTimes(1));
    expect(mockCompress).not.toHaveBeenCalled();
    const formData = mockUploadPhoto.mock.calls[0][3];
    expect(formData.get("photo")).toBe(file);
  });

  it("compresses an oversized photo in the browser and uploads the smaller file", async () => {
    const compressed = makeImageFile("huge.jpg", 1024, "image/jpeg");
    mockCompress.mockResolvedValue(compressed);
    mockUploadPhoto.mockResolvedValue({ ok: true, photoUrl: "https://storage.example/photo.jpg" });
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeImageFile("huge.jpg", MAX_PHOTO_SIZE_BYTES + 1, "image/jpeg");
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(mockUploadPhoto).toHaveBeenCalledTimes(1));
    expect(mockCompress).toHaveBeenCalledWith(file, MAX_PHOTO_SIZE_BYTES);
    const formData = mockUploadPhoto.mock.calls[0][3];
    expect(formData.get("photo")).toBe(compressed);
    expect(await screen.findByAltText("Photo for entry 1")).toBeInTheDocument();
    expect(screen.queryByText(/too large/)).not.toBeInTheDocument();
  });

  it("keeps the spinner up while an oversized photo is being compressed", async () => {
    let finishCompressing!: (file: File | null) => void;
    mockCompress.mockReturnValue(
      new Promise((resolve) => {
        finishCompressing = resolve;
      }),
    );
    renderModal();
    await getControls();

    const addButton = screen.getByRole("button", { name: "Add photo" });
    fireEvent.click(addButton);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeImageFile("huge.jpg", MAX_PHOTO_SIZE_BYTES + 1, "image/jpeg")] },
    });

    await waitFor(() => expect(addButton).toBeDisabled());
    finishCompressing(null);
    await waitFor(() => expect(addButton).toBeEnabled());
  });

  it("shows a too-large error and clears the spinner when an oversized photo can't be shrunk enough", async () => {
    mockCompress.mockResolvedValue(null);
    renderModal();
    await getControls();

    const addButton = screen.getByRole("button", { name: "Add photo" });
    fireEvent.click(addButton);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1);
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByText(/too large.*couldn't be shrunk/)).toBeInTheDocument();
    expect(mockUploadPhoto).not.toHaveBeenCalled();
    expect(addButton).toBeEnabled();
  });

  it("shows a too-large error when compressing an oversized photo throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockCompress.mockRejectedValue(new Error("decode failed"));
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeImageFile("huge.jpg", MAX_PHOTO_SIZE_BYTES + 1, "image/jpeg")] },
    });

    expect(await screen.findByText(/too large/)).toBeInTheDocument();
    expect(mockUploadPhoto).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Add photo" })).toBeEnabled();
  });

  it("explains that an oversized GIF can't be shrunk", async () => {
    mockCompress.mockResolvedValue(null);
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeImageFile("party.gif", MAX_PHOTO_SIZE_BYTES + 1, "image/gif")] },
    });

    expect(await screen.findByText(/GIF is too large/)).toBeInTheDocument();
    expect(mockUploadPhoto).not.toHaveBeenCalled();
  });

  it("rejects a non-image file before calling the upload action", async () => {
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeImageFile("notes.txt", 1024, "text/plain");
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByText(/must be a/)).toBeInTheDocument();
    expect(mockUploadPhoto).not.toHaveBeenCalled();
  });

  describe("removing a photo", () => {
    const photoEntry: CompletionHistoryEntry = {
      ...baseEntry,
      photoUrl: "https://storage.example/photo.png",
    };

    async function openRemoveConfirm(entry: CompletionHistoryEntry = photoEntry) {
      mockGetHistory.mockResolvedValue({ ok: true, entries: [entry] });
      mockRemovePhoto.mockResolvedValue({ ok: true });
      renderModal();
      await getControls();
      expect(await screen.findByAltText("Photo for entry 1")).toBeInTheDocument();
      const removeButton = screen.getByRole("button", { name: "Remove photo" });
      // fireEvent.click doesn't move focus like a real tap does, so do it explicitly.
      removeButton.focus();
      fireEvent.click(removeButton);
      return { removeButton };
    }

    it("asks first, naming the square and the entry date, without removing yet", async () => {
      await openRemoveConfirm();

      const confirm = screen.getByRole("alertdialog", { name: "Remove photo?" });
      expect(confirm).toHaveTextContent(
        `Remove the photo from your ${square.label} entry (August 1, 2026)? This can't be undone.`,
      );
      expect(mockRemovePhoto).not.toHaveBeenCalled();
      expect(screen.getByAltText("Photo for entry 1")).toBeInTheDocument();
    });

    it("says the entry is undated when it has no date", async () => {
      await openRemoveConfirm({ ...photoEntry, completedAt: null });

      expect(screen.getByRole("alertdialog", { name: "Remove photo?" })).toHaveTextContent(
        `Remove the photo from your undated ${square.label} entry? This can't be undone.`,
      );
    });

    it("keeps the photo and returns focus to Remove when cancelled", async () => {
      const { removeButton } = await openRemoveConfirm();

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

      expect(mockRemovePhoto).not.toHaveBeenCalled();
      expect(screen.getByAltText("Photo for entry 1")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await waitFor(() => expect(removeButton).toHaveFocus());
    });

    it("keeps the photo and returns focus to Remove on Escape", async () => {
      const { removeButton } = await openRemoveConfirm();

      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

      expect(mockRemovePhoto).not.toHaveBeenCalled();
      expect(screen.getByAltText("Photo for entry 1")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await waitFor(() => expect(removeButton).toHaveFocus());
    });

    it("returns focus to Remove when the removal fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { removeButton } = await openRemoveConfirm();
      mockRemovePhoto.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: "Nope" }), 50)),
      );

      fireEvent.click(screen.getByRole("button", { name: "Remove" }));

      expect(await screen.findByText("Nope")).toBeInTheDocument();
      await waitFor(() => expect(removeButton).toHaveFocus());
      expect(screen.getByAltText("Photo for entry 1")).toBeInTheDocument();
    });

    it("removes the photo once confirmed, keeping focus inside the modal", async () => {
      await openRemoveConfirm();
      // Resolve after a delay so the removal lands in its own commit, as a real round trip does.
      mockRemovePhoto.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 50)),
      );

      fireEvent.click(screen.getByRole("button", { name: "Remove" }));

      await waitFor(() => expect(mockRemovePhoto).toHaveBeenCalledTimes(1));
      expect(mockRemovePhoto).toHaveBeenCalledWith(cardId, square.id, "entry-1");
      await waitFor(() =>
        expect(screen.queryByAltText("Photo for entry 1")).not.toBeInTheDocument(),
      );
      expect(await screen.findByText("Saved")).toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
      expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
    });
  });

  it("shows an error message when the upload action fails", async () => {
    mockUploadPhoto.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    renderModal();
    await getControls();

    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeImageFile("photo.png", 1024)] } });

    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
  });
});
