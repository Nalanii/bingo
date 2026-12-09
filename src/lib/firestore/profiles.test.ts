import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, docRef } = vi.hoisted(() => {
  const docRef = { get: vi.fn() };
  const db = {
    collection: vi.fn(() => ({ doc: vi.fn(() => docRef) })),
    runTransaction: vi.fn(),
  };
  return { db, docRef };
});

vi.mock("@/lib/firebase/admin", () => ({ db }));
vi.mock("@/lib/firebase/storage", () => ({ getProfilePhotoSignedUrl: vi.fn() }));

import { getProfilePhotoSignedUrl } from "@/lib/firebase/storage";
import {
  getOwnProfile,
  profileExists,
  resolveAvatarUrl,
  signInProfileUpdate,
  upsertProfile,
} from "./profiles";

const mockSign = vi.mocked(getProfilePhotoSignedUrl);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const now = new Date("2026-01-01T00:00:00Z");
const claims = {
  uid: "u1",
  email: "a@example.com",
  displayName: "Google Name",
  avatarUrl: "https://example.com/google.png",
};

describe("signInProfileUpdate", () => {
  it("writes everything plus createdAt for a new profile", () => {
    expect(signInProfileUpdate(undefined, claims, now)).toEqual({
      email: "a@example.com",
      displayName: "Google Name",
      avatarUrl: "https://example.com/google.png",
      updatedAt: now,
      createdAt: now,
    });
  });

  it("refreshes unedited fields on an existing profile without touching createdAt", () => {
    const update = signInProfileUpdate({ displayName: "Old", avatarUrl: "old" }, claims, now);
    expect(update).toEqual({
      email: "a@example.com",
      displayName: "Google Name",
      avatarUrl: "https://example.com/google.png",
      updatedAt: now,
    });
  });

  it("does not overwrite an edited name", () => {
    const update = signInProfileUpdate({ displayName: "Mine", nameEdited: true }, claims, now);
    expect(update).not.toHaveProperty("displayName");
    expect(update).toHaveProperty("avatarUrl", "https://example.com/google.png");
  });

  it("does not overwrite an edited name that was cleared", () => {
    const update = signInProfileUpdate({ displayName: null, nameEdited: true }, claims, now);
    expect(update).not.toHaveProperty("displayName");
  });

  it("does not bring back a provider avatar the user replaced or removed", () => {
    const update = signInProfileUpdate({ avatarUrl: null, avatarEdited: true }, claims, now);
    expect(update).not.toHaveProperty("avatarUrl");
    expect(update).toHaveProperty("displayName", "Google Name");
  });

  it("still refreshes email and updatedAt when both fields were edited", () => {
    const update = signInProfileUpdate({ nameEdited: true, avatarEdited: true }, claims, now);
    expect(update).toEqual({ email: "a@example.com", updatedAt: now });
  });
});

describe("profileExists", () => {
  it.each([true, false])("reports whether the profile doc exists (%s)", async (exists) => {
    docRef.get.mockResolvedValue({ exists });

    await expect(profileExists("u1")).resolves.toBe(exists);
    expect(db.collection).toHaveBeenCalledWith("profiles");
    expect(db.runTransaction).not.toHaveBeenCalled();
  });
});

describe("upsertProfile", () => {
  it("reads and writes inside one transaction", async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ nameEdited: true }) }),
      set: vi.fn(),
    };
    db.runTransaction.mockImplementation(async (fn: (t: typeof transaction) => Promise<void>) =>
      fn(transaction),
    );

    await upsertProfile(claims);

    expect(db.runTransaction).toHaveBeenCalledTimes(1);
    expect(transaction.get).toHaveBeenCalledWith(docRef);
    expect(docRef.get).not.toHaveBeenCalled();
    const [ref, update, options] = transaction.set.mock.calls[0];
    expect(ref).toBe(docRef);
    expect(update).not.toHaveProperty("displayName");
    expect(update).toHaveProperty("avatarUrl", "https://example.com/google.png");
    expect(options).toEqual({ merge: true });
  });
});

describe("resolveAvatarUrl", () => {
  it("prefers the custom upload over the provider URL", async () => {
    mockSign.mockResolvedValue("https://signed.example/me.webp");
    await expect(
      resolveAvatarUrl({
        avatarPath: "profile-photos/u1/a.webp",
        avatarUrl: "https://example.com/google.png",
      }),
    ).resolves.toBe("https://signed.example/me.webp");
    expect(mockSign).toHaveBeenCalledWith("profile-photos/u1/a.webp");
  });

  it("falls back to the provider URL", async () => {
    await expect(
      resolveAvatarUrl({ avatarPath: null, avatarUrl: "https://example.com/google.png" }),
    ).resolves.toBe("https://example.com/google.png");
    expect(mockSign).not.toHaveBeenCalled();
  });

  it("returns null when there's no picture at all", async () => {
    await expect(resolveAvatarUrl({})).resolves.toBeNull();
    await expect(resolveAvatarUrl(undefined)).resolves.toBeNull();
  });

  it("returns null (and logs) when signing the custom upload fails", async () => {
    mockSign.mockRejectedValue(new Error("signing down"));
    await expect(
      resolveAvatarUrl({
        avatarPath: "profile-photos/u1/a.webp",
        avatarUrl: "https://example.com/google.png",
      }),
    ).resolves.toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("getOwnProfile", () => {
  it("returns the stored fields with the resolved picture", async () => {
    mockSign.mockResolvedValue("https://signed.example/me.webp");
    docRef.get.mockResolvedValue({
      data: () => ({
        email: "a@example.com",
        displayName: "Ada",
        avatarPath: "profile-photos/u1/a.webp",
      }),
    });

    await expect(getOwnProfile("u1")).resolves.toEqual({
      uid: "u1",
      email: "a@example.com",
      displayName: "Ada",
      avatarUrl: "https://signed.example/me.webp",
    });
  });

  it("yields an all-empty profile for a missing doc", async () => {
    docRef.get.mockResolvedValue({ data: () => undefined });

    await expect(getOwnProfile("u2")).resolves.toEqual({
      uid: "u2",
      email: null,
      displayName: null,
      avatarUrl: null,
    });
  });
});
