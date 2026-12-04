import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PHOTO_SIZE_BYTES } from "@/lib/completion-photos";
import { compressPhotoToFit } from "@/lib/compress-photo";
import { photoTypeError, preparePhotoForUpload } from "./prepare-photo";

// The canvas-based compression itself is covered by compress-photo.test.ts.
vi.mock("@/lib/compress-photo", () => ({
  compressPhotoToFit: vi.fn(),
}));

const mockCompress = vi.mocked(compressPhotoToFit);

function makeImageFile(name: string, sizeBytes: number, type = "image/png"): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

describe("preparePhotoForUpload", () => {
  beforeEach(() => {
    mockCompress.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes an allowed photo within the limit through untouched", async () => {
    const file = makeImageFile("photo.jpg", MAX_PHOTO_SIZE_BYTES, "image/jpeg");

    expect(await preparePhotoForUpload(file)).toEqual({ ok: true, file });
    expect(mockCompress).not.toHaveBeenCalled();
  });

  it("rejects a file of the wrong type without compressing it", async () => {
    const file = makeImageFile("notes.txt", 1024, "text/plain");

    expect(await preparePhotoForUpload(file)).toEqual({
      ok: false,
      error: "Photo must be a JPEG, PNG, WebP, or GIF image.",
    });
    expect(photoTypeError(file)).toBe("Photo must be a JPEG, PNG, WebP, or GIF image.");
    expect(mockCompress).not.toHaveBeenCalled();
  });

  it("returns the compressed file for an oversized photo", async () => {
    const original = makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1);
    const compressed = makeImageFile("huge.jpg", 1024, "image/jpeg");
    mockCompress.mockResolvedValue(compressed);

    const result = await preparePhotoForUpload(original);

    expect(mockCompress).toHaveBeenCalledWith(original, MAX_PHOTO_SIZE_BYTES);
    expect(result).toEqual({ ok: true, file: compressed });
    if (result.ok) expect(result.file).toBe(compressed);
  });

  it("explains an oversized photo couldn't be shrunk enough", async () => {
    mockCompress.mockResolvedValue(null);

    expect(
      await preparePhotoForUpload(makeImageFile("huge.png", MAX_PHOTO_SIZE_BYTES + 1)),
    ).toEqual({
      ok: false,
      error: "Photo is too large (max 5MB) and couldn't be shrunk enough to fit.",
    });
  });

  it("explains an oversized GIF can't be shrunk", async () => {
    mockCompress.mockResolvedValue(null);

    expect(
      await preparePhotoForUpload(
        makeImageFile("party.gif", MAX_PHOTO_SIZE_BYTES + 1, "image/gif"),
      ),
    ).toEqual({
      ok: false,
      error: "GIF is too large (max 5MB). GIFs can't be shrunk automatically.",
    });
  });

  it("shows the can't-shrink message when compression throws", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCompress.mockRejectedValue(new Error("decode failed"));

    expect(
      await preparePhotoForUpload(makeImageFile("huge.jpg", MAX_PHOTO_SIZE_BYTES + 1)),
    ).toEqual({
      ok: false,
      error: "Photo is too large (max 5MB) and couldn't be shrunk enough to fit.",
    });
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("photoTypeError", () => {
  it("allows every supported image type", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"]) {
      expect(photoTypeError(makeImageFile("photo", 1, type))).toBeNull();
    }
  });
});
