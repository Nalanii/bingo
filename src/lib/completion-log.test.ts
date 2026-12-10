import { describe, expect, it } from "vitest";
import { CLOCK_SKEW_TOLERANCE_MS, LOG_FORM_FIELDS, parseLogCompletionForm } from "./completion-log";
import { MAX_NOTE_LENGTH } from "./completion-notes";
import { ALLOWED_PHOTO_TYPES_LABEL, MAX_PHOTO_SIZE_BYTES } from "./completion-photos";

const now = new Date("2026-12-03T15:00:00Z");
const pastIso = "2026-11-28T08:00:00.000Z";

function buildForm(fields: { completedAt?: string; note?: string; photo?: File }): FormData {
  const formData = new FormData();
  if (fields.completedAt !== undefined) {
    formData.append(LOG_FORM_FIELDS.completedAt, fields.completedAt);
  }
  if (fields.note !== undefined) formData.append(LOG_FORM_FIELDS.note, fields.note);
  if (fields.photo !== undefined) formData.append(LOG_FORM_FIELDS.photo, fields.photo);
  return formData;
}

describe("parseLogCompletionForm", () => {
  it("accepts a past date with no note or photo", () => {
    const result = parseLogCompletionForm(buildForm({ completedAt: pastIso }), now);
    expect(result).toEqual({
      ok: true,
      value: { completedAt: new Date(pastIso), note: null, photo: null },
    });
  });

  it("accepts the current moment", () => {
    const result = parseLogCompletionForm(buildForm({ completedAt: now.toISOString() }), now);
    expect(result.ok).toBe(true);
  });

  it("trims the note and stores an empty note as null", () => {
    const trimmed = parseLogCompletionForm(
      buildForm({ completedAt: pastIso, note: "  hi  " }),
      now,
    );
    expect(trimmed.ok && trimmed.value.note).toBe("hi");

    const blank = parseLogCompletionForm(buildForm({ completedAt: pastIso, note: "   " }), now);
    expect(blank.ok && blank.value.note).toBeNull();
  });

  it("treats an absent date field as no date", () => {
    expect(parseLogCompletionForm(buildForm({ note: "hi" }), now)).toEqual({
      ok: true,
      value: { completedAt: null, note: "hi", photo: null },
    });
  });

  it("rejects a blank or invalid date", () => {
    const error = { ok: false, error: "Enter a valid date." };
    expect(parseLogCompletionForm(buildForm({ completedAt: "" }), now)).toEqual(error);
    expect(parseLogCompletionForm(buildForm({ completedAt: "not-a-date" }), now)).toEqual(error);
  });

  it("rejects a future date", () => {
    expect(parseLogCompletionForm(buildForm({ completedAt: "2026-12-04T00:00:00Z" }), now)).toEqual(
      {
        ok: false,
        error: "Completion date can't be in the future.",
      },
    );
  });

  it("clamps a slightly-ahead device time to now", () => {
    const aheadIso = new Date(now.getTime() + 30 * 1000).toISOString();
    const result = parseLogCompletionForm(buildForm({ completedAt: aheadIso }), now);
    expect(result).toEqual({
      ok: true,
      value: { completedAt: now, note: null, photo: null },
    });
  });

  it("clamps a time exactly at the clock-skew tolerance to now", () => {
    const edgeIso = new Date(now.getTime() + CLOCK_SKEW_TOLERANCE_MS).toISOString();
    const result = parseLogCompletionForm(buildForm({ completedAt: edgeIso }), now);
    expect(result.ok && result.value.completedAt).toEqual(now);
  });

  it("rejects a time just past the clock-skew tolerance", () => {
    const pastToleranceIso = new Date(now.getTime() + CLOCK_SKEW_TOLERANCE_MS + 1).toISOString();
    expect(parseLogCompletionForm(buildForm({ completedAt: pastToleranceIso }), now)).toEqual({
      ok: false,
      error: "Completion date can't be in the future.",
    });
  });

  it("rejects a date a day ahead", () => {
    const tomorrowIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    expect(parseLogCompletionForm(buildForm({ completedAt: tomorrowIso }), now)).toEqual({
      ok: false,
      error: "Completion date can't be in the future.",
    });
  });

  it("rejects a note over the limit", () => {
    const result = parseLogCompletionForm(
      buildForm({ completedAt: pastIso, note: "a".repeat(MAX_NOTE_LENGTH + 1) }),
      now,
    );
    expect(result).toEqual({
      ok: false,
      error: `Note is too long (max ${MAX_NOTE_LENGTH} characters).`,
    });
  });

  it("measures the note limit after trimming", () => {
    const result = parseLogCompletionForm(
      buildForm({ completedAt: pastIso, note: `  ${"a".repeat(MAX_NOTE_LENGTH)}  ` }),
      now,
    );
    expect(result.ok).toBe(true);
  });

  it("treats an empty file as no photo", () => {
    const result = parseLogCompletionForm(
      buildForm({ completedAt: pastIso, photo: new File([], "") }),
      now,
    );
    expect(result.ok && result.value.photo).toBeNull();
  });

  it("returns an allowed photo", () => {
    const photo = new File(["img"], "pic.png", { type: "image/png" });
    const result = parseLogCompletionForm(buildForm({ completedAt: pastIso, photo }), now);
    expect(result.ok).toBe(true);
    expect(result.ok && result.value.photo?.name).toBe("pic.png");
  });

  it("rejects a wrong-type photo", () => {
    const photo = new File(["text"], "notes.txt", { type: "text/plain" });
    expect(parseLogCompletionForm(buildForm({ completedAt: pastIso, photo }), now)).toEqual({
      ok: false,
      error: `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.`,
    });
  });

  it("rejects an oversized photo", () => {
    const photo = new File([new Uint8Array(MAX_PHOTO_SIZE_BYTES + 1)], "big.jpg", {
      type: "image/jpeg",
    });
    expect(parseLogCompletionForm(buildForm({ completedAt: pastIso, photo }), now)).toEqual({
      ok: false,
      error: `Photo is too large (max ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)}MB).`,
    });
  });
});
