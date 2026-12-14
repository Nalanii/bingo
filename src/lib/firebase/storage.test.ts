import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { bucket, file, sharpPipeline } = vi.hoisted(() => {
  const file = {
    save: vi.fn(),
    getSignedUrl: vi.fn(),
  };
  const bucket = {
    file: vi.fn(() => file),
    getFiles: vi.fn(),
    deleteFiles: vi.fn(),
  };
  const sharpPipeline = {
    rotate: vi.fn(),
    resize: vi.fn(),
    webp: vi.fn(),
    toBuffer: vi.fn(),
  };
  return { bucket, file, sharpPipeline };
});

vi.mock("firebase-admin/storage", () => ({ getStorage: () => ({ bucket: () => bucket }) }));
vi.mock("sharp", () => ({ default: vi.fn(() => sharpPipeline) }));
vi.mock("@/lib/firebase/admin", () => ({ adminApp: {} }));

import sharp from "sharp";
import {
  completionPhotoPath,
  deleteAllCompletionPhotos,
  deleteAllProfilePhotos,
  deleteProfilePhotosExcept,
  getCompletionPhotoSignedUrl,
  getProfilePhotoSignedUrl,
  normalizeCompletionPhoto,
  normalizeProfilePhoto,
  profilePhotoPath,
  dailySignedUrlExpiry,
  uploadCompletionPhoto,
  uploadProfilePhoto,
} from "./storage";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-03-10T15:30:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sharpPipeline.rotate.mockReturnValue(sharpPipeline);
  sharpPipeline.resize.mockReturnValue(sharpPipeline);
  sharpPipeline.webp.mockReturnValue(sharpPipeline);
  file.getSignedUrl.mockResolvedValue(["https://signed.example/x"]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("profilePhotoPath", () => {
  it("nests the picture under the user with the type's extension", () => {
    expect(profilePhotoPath("user1", "image/webp")).toMatch(
      /^profile-photos\/user1\/[0-9a-z]+\.webp$/,
    );
  });

  it("returns a different path for each upload so a replacement is never served from a stale cache", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const first = profilePhotoPath("user1", "image/png");
      vi.setSystemTime(new Date("2026-01-01T00:00:01Z"));
      const second = profilePhotoPath("user1", "image/png");

      expect(second).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("completionPhotoPath", () => {
  it("nests the photo under its card and completion with the type's extension", () => {
    expect(completionPhotoPath("card1", "comp1", "image/png")).toMatch(
      /^completion-photos\/card1\/comp1-[0-9a-z]+\.png$/,
    );
  });

  it("returns a different path for each upload so a replacement is never served from a stale cache", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const first = completionPhotoPath("card1", "comp1", "image/png");
      vi.setSystemTime(new Date("2026-01-01T00:00:01Z"));
      const second = completionPhotoPath("card1", "comp1", "image/png");

      expect(second).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("normalizeProfilePhoto", () => {
  it("re-encodes to a 512px square WebP with orientation applied", async () => {
    const output = Buffer.from("webp");
    sharpPipeline.toBuffer.mockResolvedValue(output);
    const input = Buffer.from("jpeg");

    await expect(normalizeProfilePhoto(input)).resolves.toBe(output);
    expect(sharp).toHaveBeenCalledWith(input);
    expect(sharpPipeline.rotate).toHaveBeenCalled();
    expect(sharpPipeline.resize).toHaveBeenCalledWith(512, 512, { fit: "cover" });
    expect(sharpPipeline.webp).toHaveBeenCalledWith({ quality: 82 });
  });

  it("throws when the bytes aren't a readable image", async () => {
    sharpPipeline.toBuffer.mockRejectedValue(new Error("unsupported image format"));
    await expect(normalizeProfilePhoto(Buffer.from("nope"))).rejects.toThrow();
  });
});

describe("normalizeCompletionPhoto", () => {
  it("re-encodes to a WebP capped at 2048px, uncropped, with orientation applied", async () => {
    const output = Buffer.from("webp");
    sharpPipeline.toBuffer.mockResolvedValue(output);
    const input = Buffer.from("jpeg");

    await expect(normalizeCompletionPhoto(input)).resolves.toBe(output);
    expect(sharp).toHaveBeenCalledWith(input);
    expect(sharpPipeline.rotate).toHaveBeenCalled();
    expect(sharpPipeline.resize).toHaveBeenCalledWith(2048, 2048, {
      fit: "inside",
      withoutEnlargement: true,
    });
    expect(sharpPipeline.webp).toHaveBeenCalledWith({ quality: 82 });
  });

  it("throws when the bytes aren't a readable image", async () => {
    sharpPipeline.toBuffer.mockRejectedValue(new Error("unsupported image format"));
    await expect(normalizeCompletionPhoto(Buffer.from("nope"))).rejects.toThrow();
  });
});

describe("uploadProfilePhoto", () => {
  it("saves the picture as WebP with a one-day private cache header", async () => {
    const webp = Buffer.from("webp");
    await uploadProfilePhoto("profile-photos/u1/abc.webp", webp);

    expect(bucket.file).toHaveBeenCalledWith("profile-photos/u1/abc.webp");
    expect(file.save).toHaveBeenCalledWith(webp, {
      contentType: "image/webp",
      metadata: { cacheControl: "private, max-age=86400" },
    });
  });
});

describe("uploadCompletionPhoto", () => {
  it("saves the photo with its content type and a one-day private cache header", async () => {
    const webp = Buffer.from("webp");
    await uploadCompletionPhoto("completion-photos/c1/x.webp", webp, "image/webp");

    expect(bucket.file).toHaveBeenCalledWith("completion-photos/c1/x.webp");
    expect(file.save).toHaveBeenCalledWith(webp, {
      contentType: "image/webp",
      metadata: { cacheControl: "private, max-age=86400" },
    });
  });
});

describe("dailySignedUrlExpiry", () => {
  it("is the start of the UTC day plus seven days", () => {
    expect(dailySignedUrlExpiry(NOW.getTime())).toBe(Date.parse("2026-03-17T00:00:00Z"));
  });

  it("is the same all day, so the signed URL is stable", () => {
    const morning = Date.parse("2026-03-10T00:00:00Z");
    const night = Date.parse("2026-03-10T23:59:59.999Z");
    expect(dailySignedUrlExpiry(morning)).toBe(dailySignedUrlExpiry(night));
    expect(dailySignedUrlExpiry(night + 1)).toBe(dailySignedUrlExpiry(night) + DAY_MS);
  });

  it("always leaves at least six days of validity", () => {
    const night = Date.parse("2026-03-10T23:59:59.999Z");
    expect(dailySignedUrlExpiry(night) - night).toBeGreaterThan(6 * DAY_MS);
  });
});

describe("signed URLs", () => {
  it("sign profile photos with the day-stable expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    await getProfilePhotoSignedUrl("profile-photos/u1/abc.webp");

    expect(file.getSignedUrl).toHaveBeenCalledWith({
      action: "read",
      expires: Date.parse("2026-03-17T00:00:00Z"),
    });
  });

  it("sign completion photos with the day-stable expiry, the same all day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await getCompletionPhotoSignedUrl("completion-photos/c1/x.png");
    vi.setSystemTime(new Date("2026-03-10T23:00:00Z"));
    await getCompletionPhotoSignedUrl("completion-photos/c1/x.png");

    const expected = { action: "read", expires: Date.parse("2026-03-17T00:00:00Z") };
    expect(file.getSignedUrl).toHaveBeenNthCalledWith(1, expected);
    expect(file.getSignedUrl).toHaveBeenNthCalledWith(2, expected);
  });
});

describe("deleteAllProfilePhotos", () => {
  it("deletes every object under the user's folder", async () => {
    bucket.deleteFiles.mockResolvedValue(undefined);

    await deleteAllProfilePhotos("u1");

    expect(bucket.deleteFiles).toHaveBeenCalledWith({ prefix: "profile-photos/u1/" });
  });

  it("rejects when Storage fails, so account deletion can be retried", async () => {
    bucket.deleteFiles.mockRejectedValue(new Error("storage down"));
    await expect(deleteAllProfilePhotos("u1")).rejects.toThrow("storage down");
  });

  it("refuses an empty or nested uid without deleting anything", async () => {
    await expect(deleteAllProfilePhotos("")).rejects.toThrow();
    await expect(deleteAllProfilePhotos("u1/../u2")).rejects.toThrow();
    expect(bucket.deleteFiles).not.toHaveBeenCalled();
  });
});

describe("deleteAllCompletionPhotos", () => {
  it("deletes every object under the card's folder", async () => {
    bucket.deleteFiles.mockResolvedValue(undefined);

    await deleteAllCompletionPhotos("card1");

    expect(bucket.deleteFiles).toHaveBeenCalledWith({ prefix: "completion-photos/card1/" });
  });

  it("rejects when Storage fails, so the card deletion stops and can be retried", async () => {
    bucket.deleteFiles.mockRejectedValue(new Error("storage down"));
    await expect(deleteAllCompletionPhotos("card1")).rejects.toThrow("storage down");
  });

  it("refuses an empty or nested card id without deleting anything", async () => {
    await expect(deleteAllCompletionPhotos("")).rejects.toThrow();
    await expect(deleteAllCompletionPhotos("card1/../card2")).rejects.toThrow();
    expect(bucket.deleteFiles).not.toHaveBeenCalled();
  });
});

describe("deleteProfilePhotosExcept", () => {
  const OLD = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
  const RECENT = new Date(NOW.getTime() - 60 * 1000).toISOString();

  function storedFile(name: string, timeCreated: string) {
    return { name, metadata: { timeCreated }, delete: vi.fn().mockResolvedValue([]) };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it("lists only the user's own folder and deletes everything but the kept path", async () => {
    const keep = storedFile("profile-photos/u1/keep.webp", RECENT);
    const older = storedFile("profile-photos/u1/older.webp", OLD);
    const oldest = storedFile("profile-photos/u1/oldest.jpg", OLD);
    bucket.getFiles.mockResolvedValue([[keep, older, oldest]]);

    await deleteProfilePhotosExcept("u1", "profile-photos/u1/keep.webp");

    expect(bucket.getFiles).toHaveBeenCalledWith({ prefix: "profile-photos/u1/" });
    expect(keep.delete).not.toHaveBeenCalled();
    expect(older.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    expect(oldest.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
  });

  it("deletes everything when nothing is kept", async () => {
    const older = storedFile("profile-photos/u1/older.webp", OLD);
    bucket.getFiles.mockResolvedValue([[older]]);

    await deleteProfilePhotosExcept("u1", null);

    expect(older.delete).toHaveBeenCalled();
  });

  it("leaves very recent objects alone in case an upload is still in flight", async () => {
    const inFlight = storedFile("profile-photos/u1/other-tab.webp", RECENT);
    bucket.getFiles.mockResolvedValue([[inFlight]]);

    await deleteProfilePhotosExcept("u1", null);

    expect(inFlight.delete).not.toHaveBeenCalled();
  });

  it("logs a failed delete and keeps going", async () => {
    const broken = storedFile("profile-photos/u1/a.webp", OLD);
    broken.delete.mockRejectedValue(new Error("storage down"));
    const fine = storedFile("profile-photos/u1/b.webp", OLD);
    bucket.getFiles.mockResolvedValue([[broken, fine]]);

    await expect(deleteProfilePhotosExcept("u1", null)).resolves.toBeUndefined();
    expect(fine.delete).toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("never throws when listing fails", async () => {
    bucket.getFiles.mockRejectedValue(new Error("storage down"));
    await expect(deleteProfilePhotosExcept("u1", null)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("refuses an empty or nested uid without listing anything", async () => {
    await deleteProfilePhotosExcept("", null);
    await deleteProfilePhotosExcept("u1/../u2", null);
    expect(bucket.getFiles).not.toHaveBeenCalled();
  });
});
