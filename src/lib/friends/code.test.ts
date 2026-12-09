import { describe, expect, it } from "vitest";
import {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  formatFriendCode,
  friendInvitePath,
  generateFriendCode,
  maskedFriendCodeCaret,
  maskFriendCodeInput,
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

describe("maskFriendCodeInput", () => {
  it("uppercases lowercase input and adds the dash", () => {
    expect(maskFriendCodeInput("abcd2345")).toBe("ABCD-2345");
  });

  it("drops spaces and other punctuation", () => {
    expect(maskFriendCodeInput("abcd 2345")).toBe("ABCD-2345");
    expect(maskFriendCodeInput(" abcd2345 ")).toBe("ABCD-2345");
    expect(maskFriendCodeInput("AB.CD/23_45!")).toBe("ABCD-2345");
  });

  it("leaves an already-masked or pasted dashed code as it is", () => {
    expect(maskFriendCodeInput("ABCD-2345")).toBe("ABCD-2345");
    expect(maskFriendCodeInput("abcd-2345 ")).toBe("ABCD-2345");
  });

  it("caps input at the code length", () => {
    expect(maskFriendCodeInput("ABCD23456789")).toBe("ABCD-2345");
    expect(maskFriendCodeInput("ABCD-2345-6789")).toHaveLength(FRIEND_CODE_LENGTH + 1);
  });

  it("only adds the dash once there's a fifth character", () => {
    expect(maskFriendCodeInput("")).toBe("");
    expect(maskFriendCodeInput("ABC")).toBe("ABC");
    expect(maskFriendCodeInput("ABCD")).toBe("ABCD");
    expect(maskFriendCodeInput("ABCD-")).toBe("ABCD");
    expect(maskFriendCodeInput("ABCDE")).toBe("ABCD-E");
  });

  it("keeps ambiguous characters so validation can reject them", () => {
    expect(maskFriendCodeInput("abcdo123")).toBe("ABCD-O123");
    expect(normalizeFriendCode(maskFriendCodeInput("abcdo123"))).toBeNull();
  });

  it("produces output normalizeFriendCode accepts for a valid code", () => {
    expect(normalizeFriendCode(maskFriendCodeInput("abcd 2345"))).toBe("ABCD2345");
  });
});

describe("maskedFriendCodeCaret", () => {
  it("keeps the caret after the same code character", () => {
    // Typed "x" after "AB" in "ABCD-2345": masks to "ABXC-D234".
    expect(maskedFriendCodeCaret("ABxCD-2345", 3)).toBe(3);
    // Deleted "D" with the caret after it: "ABC-2345", caret 3.
    expect(maskedFriendCodeCaret("ABC-2345", 3)).toBe(3);
  });

  it("steps over the dash once past the first half", () => {
    expect(maskedFriendCodeCaret("abcde", 5)).toBe(6);
    expect(maskedFriendCodeCaret("ABCDX-2345", 5)).toBe(6);
  });

  it("ignores spaces and dashes before the caret", () => {
    expect(maskedFriendCodeCaret("AB CD", 3)).toBe(2);
    expect(maskedFriendCodeCaret("ABCD-2", 5)).toBe(4);
  });

  it("never points past the capped code", () => {
    expect(maskedFriendCodeCaret("ABCD23456789", 12)).toBe(FRIEND_CODE_LENGTH + 1);
  });
});

describe("friendInvitePath", () => {
  it("points at the add-friend page for the code", () => {
    expect(friendInvitePath("ABCD2345")).toBe("/dashboard/friends/add/ABCD2345");
  });
});
