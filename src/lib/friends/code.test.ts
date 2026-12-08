import { describe, expect, it } from "vitest";
import {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  formatFriendCode,
  friendInvitePath,
  generateFriendCode,
  normalizeFriendCode,
} from "./code";

describe("generateFriendCode", () => {
  it("builds a code of the right length from the picked alphabet indexes", () => {
    let i = 0;
    const code = generateFriendCode(() => i++);
    expect(code).toBe(FRIEND_CODE_ALPHABET.slice(0, FRIEND_CODE_LENGTH));
  });

  it("only ever uses unambiguous characters", () => {
    const code = generateFriendCode(() => FRIEND_CODE_ALPHABET.length - 1);
    expect(code).toHaveLength(FRIEND_CODE_LENGTH);
    expect(FRIEND_CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it("produces codes that round-trip through normalizeFriendCode", () => {
    const code = generateFriendCode((max) => Math.floor(Math.random() * max));
    expect(normalizeFriendCode(code)).toBe(code);
  });
});

describe("normalizeFriendCode", () => {
  it("accepts the displayed, dashed form in any case with stray spaces", () => {
    expect(normalizeFriendCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normalizeFriendCode("AB CD 23 45")).toBe("ABCD2345");
  });

  it("rejects the wrong length", () => {
    expect(normalizeFriendCode("ABCD234")).toBeNull();
    expect(normalizeFriendCode("ABCD23456")).toBeNull();
    expect(normalizeFriendCode("")).toBeNull();
  });

  it("rejects characters outside the alphabet", () => {
    expect(normalizeFriendCode("ABCD234O")).toBeNull();
    expect(normalizeFriendCode("ABCD2341")).toBeNull();
    expect(normalizeFriendCode("ABCD/../")).toBeNull();
  });
});

describe("formatFriendCode", () => {
  it("splits a code into two halves", () => {
    expect(formatFriendCode("ABCD2345")).toBe("ABCD-2345");
  });
});

describe("friendInvitePath", () => {
  it("points at the add-friend page for the code", () => {
    expect(friendInvitePath("ABCD2345")).toBe("/dashboard/friends/add/ABCD2345");
  });
});
