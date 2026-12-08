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
  );
  return { onClose, onEntriesChange };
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
    expect(dateInput.nextElementSibling).toBe(dateError);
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

  it("shows a remove button once a photo exists, and removes it on click", async () => {
    mockGetHistory.mockResolvedValue({
      ok: true,
      entries: [{ ...baseEntry, photoUrl: "https://storage.example/photo.png" }],
    });
    mockRemovePhoto.mockResolvedValue({ ok: true });
    renderModal();
    await getControls();

    expect(await screen.findByAltText("Photo for entry 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(mockRemovePhoto).toHaveBeenCalledWith(cardId, square.id, "entry-1"));
    await waitFor(() => expect(screen.queryByAltText("Photo for entry 1")).not.toBeInTheDocument());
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
