// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/card-sharing", () => ({ acceptCardInvite: vi.fn() }));
vi.mock("@/lib/firestore/card-invites", () => ({ deleteCardInvite: vi.fn() }));

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { deleteCardInvite } from "@/lib/firestore/card-invites";
import { acceptCardInvite as acceptInvite } from "@/lib/firestore/card-sharing";
import { acceptCardInvite, declineCardInvite } from "./invite-actions";

const ME = "user-1";
const signedOut = { ok: false, error: "You need to sign in to do that." };
const gone = { ok: false, error: "This invitation is no longer available." };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: ME } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  // The real redirect works by throwing.
  vi.mocked(redirect).mockImplementation((url: string) => {
    throw new Error(`redirect:${url}`);
  });
});

describe("acceptCardInvite", () => {
  it.each([
    [false, "/dashboard/cards/new-card/play"],
    [true, "/dashboard/cards/new-card/draft"],
  ])("opens the new copy (draft: %s)", async (isDraft, url) => {
    vi.mocked(acceptInvite).mockResolvedValue({ status: "created", cardId: "new-card", isDraft });

    await expect(acceptCardInvite("c1")).rejects.toThrow(`redirect:${url}`);
    expect(acceptInvite).toHaveBeenCalledWith(ME, "c1");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("returns to the dashboard with a notice when the card is unavailable", async () => {
    vi.mocked(acceptInvite).mockResolvedValue({ status: "unavailable" });

    await expect(acceptCardInvite("c1")).rejects.toThrow("redirect:/dashboard?inviteGone=1");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("says so when there is no invitation", async () => {
    vi.mocked(acceptInvite).mockResolvedValue({ status: "no-invite" });

    await expect(acceptCardInvite("c1")).resolves.toEqual(gone);
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("requires sign-in", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);

    await expect(acceptCardInvite("c1")).resolves.toEqual(signedOut);
    expect(acceptInvite).not.toHaveBeenCalled();
  });

  it.each(["", "a/b", 7])("refuses the card id %j", async (cardId) => {
    await expect(acceptCardInvite(cardId as string)).resolves.toEqual(gone);
    expect(acceptInvite).not.toHaveBeenCalled();
  });

  it("reports a thrown error", async () => {
    vi.mocked(acceptInvite).mockRejectedValue(new Error("down"));

    await expect(acceptCardInvite("c1")).resolves.toEqual({
      ok: false,
      error: "Something went wrong adding this card. Try again.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("declineCardInvite", () => {
  it("removes the signed-in user's own invitation and refreshes the dashboard", async () => {
    await expect(declineCardInvite("c1")).resolves.toEqual({ ok: true });
    expect(deleteCardInvite).toHaveBeenCalledWith(ME, "c1");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("requires sign-in", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);

    await expect(declineCardInvite("c1")).resolves.toEqual(signedOut);
    expect(deleteCardInvite).not.toHaveBeenCalled();
  });

  it.each(["", "a/b", 7])("refuses the card id %j", async (cardId) => {
    await expect(declineCardInvite(cardId as string)).resolves.toEqual(gone);
    expect(deleteCardInvite).not.toHaveBeenCalled();
  });

  it("reports a thrown error", async () => {
    vi.mocked(deleteCardInvite).mockRejectedValue(new Error("down"));

    await expect(declineCardInvite("c1")).resolves.toEqual({
      ok: false,
      error: "Something went wrong declining the invitation. Try again.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});
