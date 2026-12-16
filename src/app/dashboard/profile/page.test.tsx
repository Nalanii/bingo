// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sectionProps } = vi.hoisted(() => ({ sectionProps: [] as Record<string, unknown>[] }));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
// The real modules initialize the Firebase Admin SDK on import, so stub them.
vi.mock("@/lib/auth", () => ({ getUser: vi.fn() }));
vi.mock("@/lib/firestore/account", () => ({ getAccountDeletionSummary: vi.fn() }));
vi.mock("@/lib/firestore/profiles", () => ({ getOwnProfile: vi.fn() }));
vi.mock("./profile-form", () => ({ ProfileForm: () => null }));
vi.mock("./delete-account-section", () => ({
  DeleteAccountSection: (props: Record<string, unknown>) => {
    sectionProps.push(props);
    return null;
  },
}));

import { getUser } from "@/lib/auth";
import { getAccountDeletionSummary } from "@/lib/firestore/account";
import { getOwnProfile } from "@/lib/firestore/profiles";
import ProfilePage from "./page";

const NOW_MS = Date.UTC(2026, 11, 9, 12, 0, 0);
const AUTH_TIME = NOW_MS / 1000 - 30;

async function renderPage() {
  render(await ProfilePage());
  return sectionProps.at(-1);
}

describe("ProfilePage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW_MS);
    sectionProps.length = 0;
    vi.mocked(getUser).mockResolvedValue({
      uid: "u1",
      email: "a@example.com",
      authTime: AUTH_TIME,
    });
    vi.mocked(getOwnProfile).mockResolvedValue({
      displayName: "Ada",
      avatarUrl: null,
      email: "a@example.com",
    } as Awaited<ReturnType<typeof getOwnProfile>>);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("passes the deletion counts, sign-in time and server clock to the delete section", async () => {
    vi.mocked(getAccountDeletionSummary).mockResolvedValue({ cardCount: 3, friendCount: 2 });

    expect(await renderPage()).toEqual({
      cardCount: 3,
      friendCount: 2,
      signedInAt: AUTH_TIME,
      serverNow: NOW_MS,
    });
  });

  it("still renders, with unknown counts, when the count query fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("count failed");
    vi.mocked(getAccountDeletionSummary).mockRejectedValue(failure);

    expect(await renderPage()).toEqual({
      cardCount: null,
      friendCount: null,
      signedInAt: AUTH_TIME,
      serverNow: NOW_MS,
    });
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
    consoleError.mockRestore();
  });
});
