// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
// The real module initializes the Firebase Admin SDK on import, so stub it.
vi.mock("@/lib/auth", () => ({ getUser: vi.fn() }));
vi.mock("@/components/sign-in-options", () => ({ SignInOptions: () => null }));
vi.mock("@/components/mini-bingo-preview", () => ({ MiniBingoPreview: () => null }));
vi.mock("@/components/sign-out-on-mount", () => ({
  SignOutOnMount: () => <span data-testid="sign-out-on-mount" />,
}));

import { getUser } from "@/lib/auth";
import Home from "./page";

async function renderHome(deleted?: string | string[]) {
  render(await Home({ searchParams: Promise.resolve(deleted === undefined ? {} : { deleted }) }));
}

const GOODBYE = /Your account has been deleted/;

describe("Home", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("says goodbye and signs the client SDK out after an account deletion", async () => {
    vi.mocked(getUser).mockResolvedValue(null);

    await renderHome("1");

    expect(screen.getByRole("status")).toHaveTextContent(GOODBYE);
    expect(screen.getByTestId("sign-out-on-mount")).toBeInTheDocument();
  });

  it("does neither for an ordinary visit", async () => {
    vi.mocked(getUser).mockResolvedValue(null);

    await renderHome();

    expect(screen.queryByText(GOODBYE)).not.toBeInTheDocument();
    expect(screen.queryByTestId("sign-out-on-mount")).not.toBeInTheDocument();
  });

  it("does neither for a signed-in user, even with ?deleted=1", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: "u1", email: "a@example.com", authTime: 0 });

    await renderHome("1");

    expect(screen.queryByText(GOODBYE)).not.toBeInTheDocument();
    expect(screen.queryByTestId("sign-out-on-mount")).not.toBeInTheDocument();
  });

  it("ignores a repeated deleted param", async () => {
    vi.mocked(getUser).mockResolvedValue(null);

    await renderHome(["1", "1"]);

    expect(screen.queryByTestId("sign-out-on-mount")).not.toBeInTheDocument();
  });
});
