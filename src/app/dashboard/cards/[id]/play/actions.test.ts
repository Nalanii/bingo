// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getUser: vi.fn(), getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({
  getCard: vi.fn(),
  getDraft: vi.fn(),
  unarchiveCard: vi.fn(),
}));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn() }));
vi.mock("@/lib/firestore/completions", () => ({
  completionCountsTag: (cardId: string) => `completion-counts:${cardId}`,
  createCompletion: vi.fn(),
  deleteCompletion: vi.fn(),
  getCompletionCount: vi.fn(),
  getCompletionsForSquare: vi.fn(),
  getSortedCompletionDocs: vi.fn(),
  removeLatestCompletion: vi.fn(),
  updateCompletionDate: vi.fn(),
  updateCompletionNote: vi.fn(),
  updateCompletionPhoto: vi.fn(),
}));
vi.mock("@/lib/firebase/storage", () => ({
  COMPLETION_PHOTO_CONTENT_TYPE: "image/webp",
  completionPhotoPath: vi.fn(),
  deleteCompletionPhoto: vi.fn(),
  getCompletionPhotoSignedUrl: vi.fn(),
  normalizeCompletionPhoto: vi.fn(),
  uploadCompletionPhoto: vi.fn(),
}));

import { revalidatePath, revalidateTag } from "next/cache";
import { getUser, getUserCheckingRevocation } from "@/lib/auth";
import { getCard, unarchiveCard as unarchiveCardDoc, type Card } from "@/lib/firestore/cards";
import {
  createCompletion,
  deleteCompletion,
  getCompletionCount,
  getCompletionsForSquare,
  getSortedCompletionDocs,
  removeLatestCompletion,
  updateCompletionDate,
  updateCompletionNote,
  updateCompletionPhoto,
} from "@/lib/firestore/completions";
import {
  completionPhotoPath,
  deleteCompletionPhoto,
  getCompletionPhotoSignedUrl,
  normalizeCompletionPhoto,
  uploadCompletionPhoto,
} from "@/lib/firebase/storage";
import {
  decrementSquareProgress,
  getSquareCompletionHistory,
  logSquareCompletion,
  removeSquareCompletionPhoto,
  unarchiveCard,
  undoSquareCompletion,
  updateSquareCompletionDate,
  updateSquareCompletionNote,
  uploadSquareCompletionPhoto,
} from "./actions";

const CARD_ID = "card-1";
const COUNTS_TAG = "completion-counts:card-1";
const PHOTO_PATH = "completion-photos/card-1/new-id-abc.webp";
const WEBP = Buffer.from("normalized-webp");
const UNREADABLE_PHOTO_ERROR = "We couldn't read that photo. Try a different one.";

const card: Card = {
  id: CARD_ID,
  ownerId: "user-1",
  status: "ACTIVE",
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  archivedAt: null,
  squares: [
    { id: "sq-check", position: 0, label: "Run a 5k", kind: "CHECK", goal: 1, isFreeSpace: false },
    {
      id: "sq-count",
      position: 1,
      label: "Read 3 books",
      kind: "COUNTER",
      goal: 3,
      isFreeSpace: false,
    },
    { id: "sq-free", position: 4, label: "Free", kind: "CHECK", goal: 1, isFreeSpace: true },
  ],
};

function logForm(fields: { completedAt: string; note?: string; photo?: File }): FormData {
  const formData = new FormData();
  formData.set("completedAt", fields.completedAt);
  if (fields.note !== undefined) formData.set("note", fields.note);
  if (fields.photo) formData.set("photo", fields.photo);
  return formData;
}

const PAST = "2026-11-28T08:00:00.000Z";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: "user-1" } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(getCard).mockResolvedValue(card);
  vi.mocked(getCompletionCount).mockResolvedValue(0);
  vi.mocked(createCompletion).mockResolvedValue("new-id");
  vi.mocked(completionPhotoPath).mockReturnValue(PHOTO_PATH);
  vi.mocked(getCompletionPhotoSignedUrl).mockResolvedValue("https://signed");
  vi.mocked(normalizeCompletionPhoto).mockResolvedValue(WEBP);
});

describe("logSquareCompletion", () => {
  it("logs a past completion with a note and returns the entry", async () => {
    const result = await logSquareCompletion(
      CARD_ID,
      "sq-check",
      logForm({ completedAt: PAST, note: "  Done!  " }),
    );

    expect(createCompletion).toHaveBeenCalledWith(CARD_ID, "sq-check", {
      completedAt: new Date(PAST),
      note: "Done!",
      loggedAt: expect.any(Date),
    });
    expect(result).toEqual({
      ok: true,
      entry: { id: "new-id", completedAt: PAST, loggedAt: expect.any(String), note: "Done!" },
    });
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith(COUNTS_TAG, { expire: 1 });
  });

  it("logs an undated completion when the date field is absent", async () => {
    const formData = new FormData();
    formData.set("note", "Sometime last year");

    const result = await logSquareCompletion(CARD_ID, "sq-check", formData);

    expect(createCompletion).toHaveBeenCalledWith(CARD_ID, "sq-check", {
      completedAt: null,
      note: "Sometime last year",
      loggedAt: expect.any(Date),
    });
    expect(result).toEqual({
      ok: true,
      entry: {
        id: "new-id",
        completedAt: null,
        loggedAt: expect.any(String),
        note: "Sometime last year",
      },
    });
  });

  it("uses the same timestamp for loggedAt in the stored doc and the returned entry", async () => {
    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST }));

    const stored = vi.mocked(createCompletion).mock.calls[0][2].loggedAt;
    expect(result.ok && result.entry.loggedAt).toBe(stored.toISOString());
  });

  it("re-encodes the photo, stores it as WebP, and returns its signed url", async () => {
    const photo = new File([new Uint8Array([1, 2, 3])], "run.jpg", { type: "image/jpeg" });

    const result = await logSquareCompletion(
      CARD_ID,
      "sq-count",
      logForm({ completedAt: PAST, photo }),
    );

    expect(normalizeCompletionPhoto).toHaveBeenCalledWith(Buffer.from([1, 2, 3]));
    expect(completionPhotoPath).toHaveBeenCalledWith(CARD_ID, "new-id", "image/webp");
    expect(uploadCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH, WEBP, "image/webp");
    expect(updateCompletionPhoto).toHaveBeenCalledWith(CARD_ID, "new-id", PHOTO_PATH);
    expect(getCompletionPhotoSignedUrl).toHaveBeenCalledWith(PHOTO_PATH);
    expect(result).toEqual({
      ok: true,
      entry: {
        id: "new-id",
        completedAt: PAST,
        loggedAt: expect.any(String),
        photoUrl: "https://signed",
      },
    });
  });

  it("rejects an unreadable photo without creating a completion or uploading", async () => {
    vi.mocked(normalizeCompletionPhoto).mockRejectedValue(new Error("unsupported image format"));
    const photo = new File([new Uint8Array([1, 2, 3])], "run.jpg", { type: "image/jpeg" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await logSquareCompletion(
      CARD_ID,
      "sq-check",
      logForm({ completedAt: PAST, photo }),
    );

    expect(result).toEqual({ ok: false, error: UNREADABLE_PHOTO_ERROR });
    expect(createCompletion).not.toHaveBeenCalled();
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
    expect(updateCompletionPhoto).not.toHaveBeenCalled();
  });

  it("deletes the new completion when the photo upload fails", async () => {
    vi.mocked(uploadCompletionPhoto).mockRejectedValue(new Error("storage down"));
    const photo = new File([new Uint8Array([1, 2, 3])], "run.jpg", { type: "image/jpeg" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await logSquareCompletion(
      CARD_ID,
      "sq-check",
      logForm({ completedAt: PAST, photo }),
    );

    expect(deleteCompletion).toHaveBeenCalledWith(CARD_ID, "new-id");
    expect(deleteCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH);
    expect(updateCompletionPhoto).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Couldn't save the photo. Try again." });
    // Once for the create, once for the rollback's delete.
    expect(revalidateTag).toHaveBeenCalledTimes(2);
    expect(revalidateTag).toHaveBeenLastCalledWith(COUNTS_TAG, { expire: 1 });
    expect(vi.mocked(revalidateTag).mock.invocationCallOrder[1]).toBeGreaterThan(
      vi.mocked(deleteCompletion).mock.invocationCallOrder[0],
    );
  });

  it("still reports the photo error when the photo cleanup fails too", async () => {
    vi.mocked(updateCompletionPhoto).mockRejectedValue(new Error("firestore down"));
    vi.mocked(deleteCompletionPhoto).mockRejectedValue(new Error("storage down"));
    const photo = new File([new Uint8Array([1, 2, 3])], "run.jpg", { type: "image/jpeg" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await logSquareCompletion(
      CARD_ID,
      "sq-check",
      logForm({ completedAt: PAST, photo }),
    );

    expect(deleteCompletion).toHaveBeenCalledWith(CARD_ID, "new-id");
    expect(result).toEqual({ ok: false, error: "Couldn't save the photo. Try again." });
  });

  it("refuses an already-completed check square", async () => {
    vi.mocked(getCompletionCount).mockResolvedValue(1);

    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Already completed." });
    expect(createCompletion).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("refuses a counter at its goal", async () => {
    vi.mocked(getCompletionCount).mockResolvedValue(3);

    const result = await logSquareCompletion(CARD_ID, "sq-count", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Goal already reached." });
    expect(createCompletion).not.toHaveBeenCalled();
  });

  it("refuses the free space", async () => {
    const result = await logSquareCompletion(CARD_ID, "sq-free", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Free space can't be logged." });
    expect(createCompletion).not.toHaveBeenCalled();
  });

  it("refuses a future date without writing anything", async () => {
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: future }));

    expect(result).toEqual({ ok: false, error: "Completion date can't be in the future." });
    expect(createCompletion).not.toHaveBeenCalled();
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
  });

  it("refuses a card the user doesn't own", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, ownerId: "someone-else" });

    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Card not found." });
    expect(createCompletion).not.toHaveBeenCalled();
  });

  it("refuses a draft card without writing anything", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, status: "DRAFT" });

    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Card not found." });
    expect(createCompletion).not.toHaveBeenCalled();
  });

  it("returns a generic error instead of throwing when the write fails", async () => {
    vi.mocked(createCompletion).mockRejectedValue(new Error("firestore down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST }));

    expect(result).toEqual({ ok: false, error: "Something went wrong. Try again." });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("updateSquareCompletionDate", () => {
  beforeEach(() => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST) },
    ]);
  });

  it("sets a valid date", async () => {
    const result = await updateSquareCompletionDate(CARD_ID, "sq-check", "comp-1", PAST);

    expect(updateCompletionDate).toHaveBeenCalledWith(CARD_ID, "comp-1", new Date(PAST));
    expect(result).toEqual({ ok: true });
    // A date edit doesn't change any count.
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("clears the date when given null, skipping date validation", async () => {
    const result = await updateSquareCompletionDate(CARD_ID, "sq-check", "comp-1", null);

    expect(updateCompletionDate).toHaveBeenCalledWith(CARD_ID, "comp-1", null);
    expect(result).toEqual({ ok: true });
  });

  it("still rejects an invalid date string", async () => {
    const result = await updateSquareCompletionDate(CARD_ID, "sq-check", "comp-1", "nope");

    expect(result).toEqual({ ok: false, error: "Enter a valid date." });
    expect(updateCompletionDate).not.toHaveBeenCalled();
  });

  it("returns not found for an unknown completion", async () => {
    const result = await updateSquareCompletionDate(CARD_ID, "sq-check", "missing", null);

    expect(result).toEqual({ ok: false, error: "Completion not found." });
    expect(updateCompletionDate).not.toHaveBeenCalled();
  });
});

describe("updateSquareCompletionNote", () => {
  it("updates the note without invalidating the counts", async () => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST) },
    ]);

    const result = await updateSquareCompletionNote(CARD_ID, "sq-check", "comp-1", "  Nice  ");

    expect(updateCompletionNote).toHaveBeenCalledWith(CARD_ID, "comp-1", "Nice");
    expect(result).toEqual({ ok: true });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("removeSquareCompletionPhoto", () => {
  it("removes the photo without invalidating the counts", async () => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST), photoPath: PHOTO_PATH },
    ]);

    const result = await removeSquareCompletionPhoto(CARD_ID, "sq-check", "comp-1");

    expect(deleteCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH);
    expect(updateCompletionPhoto).toHaveBeenCalledWith(CARD_ID, "comp-1", null);
    expect(result).toEqual({ ok: true });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("decrementSquareProgress", () => {
  it("removes the first doc of the sorted list", async () => {
    const sorted = [
      { data: () => ({ photoPath: PHOTO_PATH }) },
      { data: () => ({}) },
    ] as unknown as Awaited<ReturnType<typeof getSortedCompletionDocs>>;
    vi.mocked(getSortedCompletionDocs).mockResolvedValue(sorted);
    vi.mocked(removeLatestCompletion).mockResolvedValue(1);

    const result = await decrementSquareProgress(CARD_ID, "sq-count");

    expect(removeLatestCompletion).toHaveBeenCalledWith(sorted);
    expect(deleteCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH);
    expect(result).toEqual({ ok: true, count: 1 });
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith(COUNTS_TAG, { expire: 1 });
  });

  it("still invalidates the counts when the photo cleanup fails after the delete", async () => {
    vi.mocked(getSortedCompletionDocs).mockResolvedValue([
      { data: () => ({ photoPath: PHOTO_PATH }) },
    ] as unknown as Awaited<ReturnType<typeof getSortedCompletionDocs>>);
    vi.mocked(removeLatestCompletion).mockResolvedValue(0);
    vi.mocked(deleteCompletionPhoto).mockRejectedValue(new Error("storage down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await decrementSquareProgress(CARD_ID, "sq-count");

    expect(result).toEqual({ ok: false, error: "Something went wrong. Try again." });
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith(COUNTS_TAG, { expire: 1 });
  });

  it("doesn't invalidate when there's nothing to remove", async () => {
    vi.mocked(getSortedCompletionDocs).mockResolvedValue([]);

    const result = await decrementSquareProgress(CARD_ID, "sq-count");

    expect(result).toEqual({ ok: false, error: "No progress to remove yet." });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("undoSquareCompletion", () => {
  it("deletes a check square's completion and its photo", async () => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST), photoPath: PHOTO_PATH },
    ]);

    const result = await undoSquareCompletion(CARD_ID, "sq-check");

    expect(deleteCompletion).toHaveBeenCalledWith(CARD_ID, "comp-1");
    expect(deleteCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH);
    expect(result).toEqual({ ok: true });
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith(COUNTS_TAG, { expire: 1 });
  });

  it("still invalidates the counts when the photo cleanup fails after the delete", async () => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST), photoPath: PHOTO_PATH },
    ]);
    vi.mocked(deleteCompletionPhoto).mockRejectedValue(new Error("storage down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await undoSquareCompletion(CARD_ID, "sq-check");

    expect(result).toEqual({ ok: false, error: "Something went wrong. Try again." });
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith(COUNTS_TAG, { expire: 1 });
  });

  it("refuses a counter square", async () => {
    const result = await undoSquareCompletion(CARD_ID, "sq-count");

    expect(result).toEqual({ ok: false, error: "Only check squares can be undone this way." });
    expect(deleteCompletion).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("returns a generic error instead of throwing when the delete fails", async () => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST) },
    ]);
    vi.mocked(deleteCompletion).mockRejectedValue(new Error("firestore down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await undoSquareCompletion(CARD_ID, "sq-check");

    expect(result).toEqual({ ok: false, error: "Something went wrong. Try again." });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("uploadSquareCompletionPhoto", () => {
  const OLD_PATH = "completion-photos/card-1/comp-1-old.jpg";

  function photoForm(photo: File): FormData {
    const formData = new FormData();
    formData.set("photo", photo);
    return formData;
  }

  beforeEach(() => {
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-count", completedAt: new Date(PAST), photoPath: OLD_PATH },
    ]);
  });

  it("re-encodes the photo, stores it as WebP, and replaces the old one", async () => {
    const photo = new File([new Uint8Array([4, 5, 6])], "book.png", { type: "image/png" });

    const result = await uploadSquareCompletionPhoto(
      CARD_ID,
      "sq-count",
      "comp-1",
      photoForm(photo),
    );

    expect(normalizeCompletionPhoto).toHaveBeenCalledWith(Buffer.from([4, 5, 6]));
    expect(completionPhotoPath).toHaveBeenCalledWith(CARD_ID, "comp-1", "image/webp");
    expect(uploadCompletionPhoto).toHaveBeenCalledWith(PHOTO_PATH, WEBP, "image/webp");
    expect(updateCompletionPhoto).toHaveBeenCalledWith(CARD_ID, "comp-1", PHOTO_PATH);
    expect(deleteCompletionPhoto).toHaveBeenCalledWith(OLD_PATH);
    expect(result).toEqual({ ok: true, photoUrl: "https://signed" });
    // A photo edit doesn't change any count.
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("rejects an unreadable photo without uploading or touching the old one", async () => {
    vi.mocked(normalizeCompletionPhoto).mockRejectedValue(new Error("unsupported image format"));
    const photo = new File([new Uint8Array([4, 5, 6])], "book.png", { type: "image/png" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await uploadSquareCompletionPhoto(
      CARD_ID,
      "sq-count",
      "comp-1",
      photoForm(photo),
    );

    expect(result).toEqual({ ok: false, error: UNREADABLE_PHOTO_ERROR });
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
    expect(updateCompletionPhoto).not.toHaveBeenCalled();
    expect(deleteCompletionPhoto).not.toHaveBeenCalled();
  });

  it("refuses a disallowed type before reading the photo", async () => {
    const photo = new File([new Uint8Array([4, 5, 6])], "book.bmp", { type: "image/bmp" });

    const result = await uploadSquareCompletionPhoto(
      CARD_ID,
      "sq-count",
      "comp-1",
      photoForm(photo),
    );

    expect(result).toEqual({ ok: false, error: "Photo must be a JPEG, PNG, WebP, or GIF image." });
    expect(normalizeCompletionPhoto).not.toHaveBeenCalled();
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
  });
});

describe("on an archived card", () => {
  const archivedCard: Card = { ...card, archivedAt: new Date("2026-12-01T00:00:00.000Z") };
  const archived = { ok: false, error: "This card is archived." };
  const photo = new File([new Uint8Array([1, 2, 3])], "run.jpg", { type: "image/jpeg" });

  function photoForm(): FormData {
    const formData = new FormData();
    formData.set("photo", photo);
    return formData;
  }

  beforeEach(() => {
    vi.mocked(getCard).mockResolvedValue(archivedCard);
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      { id: "comp-1", squareId: "sq-check", completedAt: new Date(PAST), photoPath: PHOTO_PATH },
    ]);
    vi.mocked(getSortedCompletionDocs).mockResolvedValue([
      { data: () => ({ photoPath: PHOTO_PATH }) },
    ] as unknown as Awaited<ReturnType<typeof getSortedCompletionDocs>>);
  });

  afterEach(() => {
    // None of the refused writes may touch completions or photos.
    expect(createCompletion).not.toHaveBeenCalled();
    expect(deleteCompletion).not.toHaveBeenCalled();
    expect(removeLatestCompletion).not.toHaveBeenCalled();
    expect(updateCompletionDate).not.toHaveBeenCalled();
    expect(updateCompletionNote).not.toHaveBeenCalled();
    expect(updateCompletionPhoto).not.toHaveBeenCalled();
    expect(uploadCompletionPhoto).not.toHaveBeenCalled();
    expect(deleteCompletionPhoto).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each([
    [
      "logSquareCompletion",
      () => logSquareCompletion(CARD_ID, "sq-check", logForm({ completedAt: PAST, photo })),
    ],
    ["undoSquareCompletion", () => undoSquareCompletion(CARD_ID, "sq-check")],
    ["decrementSquareProgress", () => decrementSquareProgress(CARD_ID, "sq-count")],
    [
      "updateSquareCompletionDate",
      () => updateSquareCompletionDate(CARD_ID, "sq-check", "comp-1", PAST),
    ],
    [
      "updateSquareCompletionNote",
      () => updateSquareCompletionNote(CARD_ID, "sq-check", "comp-1", "Nice"),
    ],
    [
      "uploadSquareCompletionPhoto",
      () => uploadSquareCompletionPhoto(CARD_ID, "sq-check", "comp-1", photoForm()),
    ],
    [
      "removeSquareCompletionPhoto",
      () => removeSquareCompletionPhoto(CARD_ID, "sq-check", "comp-1"),
    ],
  ])("%s refuses the write", async (_name, action) => {
    await expect(action()).resolves.toEqual(archived);
  });

  it("still returns the completion history", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: "user-1" } as Awaited<ReturnType<typeof getUser>>);

    const result = await getSquareCompletionHistory(CARD_ID, "sq-check");

    expect(result).toEqual({
      ok: true,
      entries: [{ id: "comp-1", completedAt: PAST, photoUrl: "https://signed" }],
    });
    // The read skips the revocation round trip.
    expect(getUserCheckingRevocation).not.toHaveBeenCalled();
  });
});

describe("unarchiveCard", () => {
  const archivedCard: Card = { ...card, archivedAt: new Date("2026-12-01T00:00:00.000Z") };

  beforeEach(() => {
    vi.mocked(getCard).mockResolvedValue(archivedCard);
  });

  it("unarchives the card and refreshes its play view", async () => {
    const result = await unarchiveCard(CARD_ID);

    expect(unarchiveCardDoc).toHaveBeenCalledWith(CARD_ID, "user-1");
    expect(revalidatePath).toHaveBeenCalledWith(`/dashboard/cards/${CARD_ID}/play`);
    expect(result).toEqual({ ok: true });
  });

  it("refuses another user's card", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...archivedCard, ownerId: "someone-else" });

    const result = await unarchiveCard(CARD_ID);

    expect(result).toEqual({ ok: false, error: "Card not found." });
    expect(unarchiveCardDoc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns a friendly error when the write fails", async () => {
    vi.mocked(unarchiveCardDoc).mockRejectedValue(new Error("firestore down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await unarchiveCard(CARD_ID);

    expect(result).toEqual({
      ok: false,
      error: "Something went wrong unarchiving your card. Try again.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
