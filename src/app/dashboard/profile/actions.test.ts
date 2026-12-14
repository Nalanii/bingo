// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/profiles", () => ({
  clearAvatar: vi.fn(),
  setCustomAvatarPath: vi.fn(),
  setDisplayName: vi.fn(),
}));
vi.mock("@/lib/firebase/storage", () => ({
  PROFILE_PHOTO_CONTENT_TYPE: "image/webp",
  deleteProfilePhoto: vi.fn(),
  deleteProfilePhotosExcept: vi.fn(),
  getProfilePhotoSignedUrl: vi.fn(),
  normalizeProfilePhoto: vi.fn(),
  profilePhotoPath: vi.fn(),
  uploadProfilePhoto: vi.fn(),
}));

import { getUserCheckingRevocation } from "@/lib/auth";
import { MAX_PHOTO_SIZE_BYTES } from "@/lib/completion-photos";
import { clearAvatar, setCustomAvatarPath, setDisplayName } from "@/lib/firestore/profiles";
import {
  deleteProfilePhoto,
  deleteProfilePhotosExcept,
  getProfilePhotoSignedUrl,
  normalizeProfilePhoto,
  profilePhotoPath,
  uploadProfilePhoto as saveProfilePhotoFile,
} from "@/lib/firebase/storage";
import { MAX_DISPLAY_NAME_LENGTH } from "@/lib/profile";
import { removeProfilePhoto, updateDisplayName, uploadProfilePhoto } from "./actions";

const ME = "user-1";
const NEW_PATH = `profile-photos/${ME}/new.webp`;
const WEBP = Buffer.from("re-encoded");
const OLD_PATH = `profile-photos/${ME}/old.png`;

function photoForm(file: File | null): FormData {
  const formData = new FormData();
  if (file) formData.set("photo", file);
  return formData;
}

const jpeg = () => new File(["pixels"], "me.jpg", { type: "image/jpeg" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: ME } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(profilePhotoPath).mockReturnValue(NEW_PATH);
  vi.mocked(normalizeProfilePhoto).mockResolvedValue(WEBP);
  vi.mocked(getProfilePhotoSignedUrl).mockResolvedValue("https://signed.example/new.webp");
  vi.mocked(setCustomAvatarPath).mockResolvedValue(null);
  vi.mocked(clearAvatar).mockResolvedValue(null);
});

describe("signed-out callers", () => {
  beforeEach(() => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);
  });

  it("are refused by updateDisplayName", async () => {
    const result = await updateDisplayName("Sam");
    expect(result).toEqual({ ok: false, error: "You need to sign in to do that." });
    expect(setDisplayName).not.toHaveBeenCalled();
  });

  it("are refused by uploadProfilePhoto", async () => {
    const result = await uploadProfilePhoto(photoForm(jpeg()));
    expect(result).toEqual({ ok: false, error: "You need to sign in to do that." });
    expect(saveProfilePhotoFile).not.toHaveBeenCalled();
  });

  it("are refused by removeProfilePhoto", async () => {
    const result = await removeProfilePhoto();
    expect(result).toEqual({ ok: false, error: "You need to sign in to do that." });
    expect(clearAvatar).not.toHaveBeenCalled();
  });
});

describe("updateDisplayName", () => {
  it("saves the trimmed name", async () => {
    await expect(updateDisplayName("  Sam  ")).resolves.toEqual({ ok: true, displayName: "Sam" });
    expect(setDisplayName).toHaveBeenCalledWith(ME, "Sam");
  });

  it("saves an empty name as null", async () => {
    await expect(updateDisplayName("   ")).resolves.toEqual({ ok: true, displayName: null });
    expect(setDisplayName).toHaveBeenCalledWith(ME, null);
  });

  it("rejects a too-long name without writing", async () => {
    const result = await updateDisplayName("x".repeat(MAX_DISPLAY_NAME_LENGTH + 1));
    expect(result.ok).toBe(false);
    expect(setDisplayName).not.toHaveBeenCalled();
  });

  it("returns a friendly error when the write fails", async () => {
    vi.mocked(setDisplayName).mockRejectedValue(new Error("boom"));
    await expect(updateDisplayName("Sam")).resolves.toEqual({
      ok: false,
      error: "Something went wrong. Try again.",
    });
  });
});

describe("uploadProfilePhoto", () => {
  it("rejects a missing photo", async () => {
    const result = await uploadProfilePhoto(photoForm(null));
    expect(result.ok).toBe(false);
    expect(saveProfilePhotoFile).not.toHaveBeenCalled();
  });

  it("rejects a disallowed file type without uploading", async () => {
    const result = await uploadProfilePhoto(
      photoForm(new File(["x"], "me.svg", { type: "image/svg+xml" })),
    );
    expect(result.ok).toBe(false);
    expect(saveProfilePhotoFile).not.toHaveBeenCalled();
    expect(setCustomAvatarPath).not.toHaveBeenCalled();
  });

  it("rejects an oversized file without uploading", async () => {
    const big = new File([new Uint8Array(MAX_PHOTO_SIZE_BYTES + 1)], "big.jpg", {
      type: "image/jpeg",
    });
    const result = await uploadProfilePhoto(photoForm(big));
    expect(result.ok).toBe(false);
    expect(saveProfilePhotoFile).not.toHaveBeenCalled();
  });

  it("re-encodes, uploads to the caller's own WebP path, and deletes the previous file", async () => {
    vi.mocked(setCustomAvatarPath).mockResolvedValue(OLD_PATH);

    await expect(uploadProfilePhoto(photoForm(jpeg()))).resolves.toEqual({
      ok: true,
      avatarUrl: "https://signed.example/new.webp",
    });
    expect(normalizeProfilePhoto).toHaveBeenCalledWith(expect.any(Buffer));
    expect(profilePhotoPath).toHaveBeenCalledWith(ME, "image/webp");
    expect(saveProfilePhotoFile).toHaveBeenCalledWith(NEW_PATH, WEBP);
    expect(setCustomAvatarPath).toHaveBeenCalledWith(ME, NEW_PATH);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(OLD_PATH);
  });

  it("sweeps the caller's other stored pictures, keeping the new one", async () => {
    await uploadProfilePhoto(photoForm(jpeg()));
    expect(deleteProfilePhotosExcept).toHaveBeenCalledWith(ME, NEW_PATH);
  });

  it("deletes no single file when there was no previous custom picture", async () => {
    await uploadProfilePhoto(photoForm(jpeg()));
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it("rejects an unreadable image without uploading", async () => {
    vi.mocked(normalizeProfilePhoto).mockRejectedValue(new Error("unsupported image format"));

    await expect(uploadProfilePhoto(photoForm(jpeg()))).resolves.toEqual({
      ok: false,
      error: "We couldn't read that photo. Try a different one.",
    });
    expect(saveProfilePhotoFile).not.toHaveBeenCalled();
    expect(setCustomAvatarPath).not.toHaveBeenCalled();
  });

  it("still succeeds when deleting the previous file fails", async () => {
    vi.mocked(setCustomAvatarPath).mockResolvedValue(OLD_PATH);
    vi.mocked(deleteProfilePhoto).mockRejectedValue(new Error("gone"));
    const result = await uploadProfilePhoto(photoForm(jpeg()));
    expect(result.ok).toBe(true);
  });

  it("removes the just-uploaded file when the Firestore write fails", async () => {
    vi.mocked(setCustomAvatarPath).mockRejectedValue(new Error("firestore down"));

    await expect(uploadProfilePhoto(photoForm(jpeg()))).resolves.toEqual({
      ok: false,
      error: "Something went wrong. Try again.",
    });
    expect(deleteProfilePhoto).toHaveBeenCalledWith(NEW_PATH);
    expect(deleteProfilePhotosExcept).not.toHaveBeenCalled();
  });

  it("still reports the error when orphan cleanup also fails", async () => {
    vi.mocked(setCustomAvatarPath).mockRejectedValue(new Error("firestore down"));
    vi.mocked(deleteProfilePhoto).mockRejectedValue(new Error("storage down"));

    const result = await uploadProfilePhoto(photoForm(jpeg()));
    expect(result).toEqual({ ok: false, error: "Something went wrong. Try again." });
  });
});

describe("removeProfilePhoto", () => {
  it("clears the avatar and deletes the previous custom file", async () => {
    vi.mocked(clearAvatar).mockResolvedValue(OLD_PATH);

    await expect(removeProfilePhoto()).resolves.toEqual({ ok: true });
    expect(clearAvatar).toHaveBeenCalledWith(ME);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(OLD_PATH);
  });

  it("sweeps every stored picture of the caller's", async () => {
    await expect(removeProfilePhoto()).resolves.toEqual({ ok: true });
    expect(deleteProfilePhotosExcept).toHaveBeenCalledWith(ME, null);
  });

  it("deletes no single file when there was no custom file", async () => {
    await expect(removeProfilePhoto()).resolves.toEqual({ ok: true });
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it("still succeeds when deleting the previous file fails", async () => {
    vi.mocked(clearAvatar).mockResolvedValue(OLD_PATH);
    vi.mocked(deleteProfilePhoto).mockRejectedValue(new Error("gone"));
    await expect(removeProfilePhoto()).resolves.toEqual({ ok: true });
  });

  it("returns a friendly error when clearing fails", async () => {
    vi.mocked(clearAvatar).mockRejectedValue(new Error("boom"));
    await expect(removeProfilePhoto()).resolves.toEqual({
      ok: false,
      error: "Something went wrong. Try again.",
    });
    expect(deleteProfilePhotosExcept).not.toHaveBeenCalled();
  });
});
