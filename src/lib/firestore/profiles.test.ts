import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", () => ({ db: {} }));
vi.mock("@/lib/firebase/storage", () => ({ getProfilePhotoSignedUrl: vi.fn() }));

import { signInProfileUpdate } from "./profiles";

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
