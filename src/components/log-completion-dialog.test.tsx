// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import {
  logSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { MAX_PHOTO_SIZE_BYTES } from "@/lib/completion-photos";
import { compressPhotoToFit } from "@/lib/compress-photo";
import { todayDateInputValue } from "@/lib/date-input";
import { LogCompletionDialog } from "./log-completion-dialog";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/app/dashboard/cards/[id]/play/actions", () => ({
  logSquareCompletion: vi.fn(),
}));

// jsdom has no canvas encoder, so the compression itself is covered by
// compress-photo.test.ts; here it's mocked to test the dialog's handling.
vi.mock("@/lib/compress-photo", () => ({
  compressPhotoToFit: vi.fn(),
}));

const mockLog = vi.mocked(logSquareCompletion);
const mockCompress = vi.mocked(compressPhotoToFit);

/** Builds a fake image File of the given size, for photo-picker tests. */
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

const loggedEntry: CompletionHistoryEntry = {
  id: "entry-1",
  completedAt: "2026-11-28T00:00:00.000Z",
};

function renderDialog() {
  const onClose = vi.fn();
  const onLogged = vi.fn();
  render(
    <LogCompletionDialog cardId={cardId} square={square} onClose={onClose} onLogged={onLogged} />,
    { wrapper: UnsavedChangesProvider },
  );
  return { onClose, onLogged };
}

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Picks `file` through the dialog's "Add photo" button and hidden file input. */
function pickPhoto(file: File) {
  fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
  const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(fileInput, { target: { files: [file] } });
}

/** The FormData passed to the most recent `logSquareCompletion` call. */
function sentFormData(): FormData {
  return mockLog.mock.calls[mockLog.mock.calls.length - 1][2];
}

describe("LogCompletionDialog", () => {
  let objectUrlCount = 0;

  beforeEach(() => {
    mockLog.mockReset();
    mockCompress.mockReset();
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry });
    objectUrlCount = 0;
    URL.createObjectURL = vi.fn(() => `blob:photo-${++objectUrlCount}`);
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts with an empty date and a Today chip", () => {
    renderDialog();

    expect(screen.getByLabelText("Date (optional)")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear date" })).not.toBeInTheDocument();
  });

  it("posts no completedAt when the date is left empty", async () => {
    const { onLogged } = renderDialog();

    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Did it" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(mockLog).toHaveBeenCalledTimes(1));
    expect(mockLog).toHaveBeenCalledWith(cardId, square.id, expect.any(FormData));
    const formData = sentFormData();
    expect(formData.has("completedAt")).toBe(false);
    expect(formData.get("note")).toBe("Did it");
    expect(screen.queryByText("Enter a valid date.")).not.toBeInTheDocument();
    await waitFor(() => expect(onLogged).toHaveBeenCalledWith(loggedEntry));
  });

  it("fills in today when Today is tapped and posts it", async () => {
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    expect(screen.getByLabelText("Date (optional)")).toHaveValue(todayDateInputValue());
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(mockLog).toHaveBeenCalledTimes(1));
    const completedAt = sentFormData().get("completedAt") as string;
    expect(Math.abs(new Date(completedAt).getTime() - Date.now())).toBeLessThan(5000);
  });

  it("empties the field when the clear button is tapped", async () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText("Date (optional)"), { target: { value: "2026-11-28" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));

    expect(screen.getByLabelText("Date (optional)")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(mockLog).toHaveBeenCalledTimes(1));
    expect(sentFormData().has("completedAt")).toBe(false);
  });

  it("shows an error and doesn't post when the date is half-typed", () => {
    renderDialog();

    const input = screen.getByLabelText("Date (optional)");
    Object.defineProperty(input, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid date.");
    expect(mockLog).not.toHaveBeenCalled();
  });

  it("closes without confirming when only the date was changed", async () => {
    const { onClose } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Discard this entry?")).not.toBeInTheDocument();
  });

  it("sends a past date at local midnight, the note and the photo", async () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText("Date (optional)"), { target: { value: "2026-11-28" } });
    const photo = makeImageFile("photo.png", 1024);
    pickPhoto(photo);
    expect(await screen.findByAltText("Selected photo")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Finished it!" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(mockLog).toHaveBeenCalledTimes(1));
    const formData = sentFormData();
    expect(formData.get("completedAt")).toBe(new Date(2026, 10, 28).toISOString());
    expect(formData.get("note")).toBe("Finished it!");
    expect(formData.get("photo")).toBeInstanceOf(File);
    expect(formData.get("photo")).toBe(photo);
    expect(mockCompress).not.toHaveBeenCalled();
  });

  it("shrinks an oversized photo before sending it", async () => {
    const compressed = makeImageFile("huge.jpg", 1024, "image/jpeg");
    mockCompress.mockResolvedValue(compressed);
    renderDialog();

    const original = makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1);
    pickPhoto(original);
    expect(await screen.findByAltText("Selected photo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(mockLog).toHaveBeenCalledTimes(1));
    expect(mockCompress).toHaveBeenCalledWith(original, MAX_PHOTO_SIZE_BYTES);
    expect(sentFormData().get("photo")).toBe(compressed);
  });

  it("shows the can't-shrink message when compression fails, without calling the action", async () => {
    mockCompress.mockResolvedValue(null);
    renderDialog();

    pickPhoto(makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't be shrunk/);
    expect(screen.queryByAltText("Selected photo")).not.toBeInTheDocument();
    expect(mockLog).not.toHaveBeenCalled();
  });

  it("keeps the user's input when logging fails", async () => {
    mockLog.mockResolvedValue({ ok: false, error: "Couldn't save the photo. Try again." });
    const { onLogged, onClose } = renderDialog();

    fireEvent.change(screen.getByLabelText("Date (optional)"), { target: { value: "2026-11-28" } });
    pickPhoto(makeImageFile("photo.png", 1024));
    expect(await screen.findByAltText("Selected photo")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Finished it!" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save the photo. Try again.",
    );
    expect(screen.getByLabelText("Note")).toHaveValue("Finished it!");
    expect(screen.getByLabelText("Date (optional)")).toHaveValue("2026-11-28");
    expect(screen.getByAltText("Selected photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Completion" })).toBeEnabled();
    expect(onLogged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks before discarding a typed note", () => {
    const { onClose } = renderDialog();

    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Halfway there" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.getByText("Discard this entry?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep editing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("wraps Tab from the last control (Add) to the close button", () => {
    renderDialog();

    const addButton = screen.getByRole("button", { name: "Add Completion" });
    addButton.focus();
    fireEvent.keyDown(addButton, { key: "Tab" });

    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("lets the discard confirm own Escape and Tab, then returns focus to the dialog", async () => {
    const { onClose } = renderDialog();

    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Halfway there" } });
    const focusedBeforeConfirm = document.activeElement as HTMLElement;
    expect(focusedBeforeConfirm).not.toBe(document.body);
    fireEvent.keyDown(focusedBeforeConfirm, { key: "Escape" });

    const confirm = screen.getByRole("alertdialog", { name: /discard/i });
    const keepEditing = screen.getByRole("button", { name: "Keep editing" });
    const discard = screen.getByRole("button", { name: "Discard" });
    expect(confirm).toBeInTheDocument();
    expect(keepEditing).toHaveFocus();

    discard.focus();
    fireEvent.keyDown(discard, { key: "Tab" });
    expect(keepEditing).toHaveFocus();

    fireEvent.keyDown(keepEditing, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

    expect(screen.getByLabelText("Note")).toHaveValue("Halfway there");
    expect(onClose).not.toHaveBeenCalled();
    // The confirm's cleanup effect restores focus, which can run just after it unmounts.
    await waitFor(() => expect(focusedBeforeConfirm).toHaveFocus());
  });

  it("asks before discarding a picked photo", async () => {
    const { onClose } = renderDialog();

    pickPhoto(makeImageFile("photo.png", 1024));
    expect(await screen.findByAltText("Selected photo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.getByText("Discard this entry?")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks before discarding a photo that is still being prepared", async () => {
    mockCompress.mockReturnValue(new Promise(() => {}));
    const { onClose } = renderDialog();

    pickPhoto(makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1));
    await waitFor(() => expect(mockCompress).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.getByText("Discard this entry?")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("doesn't create a thumbnail URL when a photo finishes preparing after the dialog is gone", async () => {
    let finishCompressing!: (file: File | null) => void;
    mockCompress.mockReturnValue(
      new Promise((resolve) => {
        finishCompressing = resolve;
      }),
    );
    const onClose = vi.fn();
    const { unmount } = render(
      <LogCompletionDialog cardId={cardId} square={square} onClose={onClose} onLogged={vi.fn()} />,
    );

    pickPhoto(makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1));
    await waitFor(() => expect(mockCompress).toHaveBeenCalledTimes(1));
    unmount();
    finishCompressing(makeImageFile("huge.jpg", 1024, "image/jpeg"));
    await Promise.resolve();
    await Promise.resolve();

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  describe("unsaved changes", () => {
    const typeNote = () =>
      fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Did it" } });
    const add = () => fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    it("guards an unload only once a note or photo is entered", () => {
      renderDialog();
      fireEvent.click(screen.getByRole("button", { name: "Today" }));
      expect(unloadPrevented()).toBe(false);

      typeNote();
      expect(unloadPrevented()).toBe(true);
    });

    it("stops guarding while it closes after a successful save", async () => {
      const { onLogged, onClose } = renderDialog();
      typeNote();

      add();

      await waitFor(() => expect(onLogged).toHaveBeenCalled());
      await waitFor(() => expect(unloadPrevented()).toBe(false));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      // The parent mock leaves the dialog mounted, so it must stay released.
      expect(unloadPrevented()).toBe(false);
    });

    it("keeps guarding when logging fails", async () => {
      mockLog.mockResolvedValue({ ok: false, error: "Nope." });
      renderDialog();
      typeNote();

      add();
      await screen.findByText("Nope.");

      expect(unloadPrevented()).toBe(true);
    });

    it("stops guarding once a discard is confirmed", async () => {
      const { onClose } = renderDialog();
      typeNote();

      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(unloadPrevented()).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Discard" }));

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(unloadPrevented()).toBe(false);
    });
  });

  it("closes immediately when nothing was entered", async () => {
    const { onClose } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByText("Discard this entry?")).not.toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("revokes the thumbnail's object URL when the photo is removed", async () => {
    renderDialog();

    pickPhoto(makeImageFile("photo.png", 1024));
    expect(await screen.findByAltText("Selected photo")).toHaveAttribute("src", "blob:photo-1");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(screen.queryByAltText("Selected photo")).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-1");
  });
});
