// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// The proxy must never load the Firebase Admin SDK: on Vercel the proxy runs
// as its own function, where Turbopack's external firebase-admin module fails
// to load and takes every route down with a 500. Importing it here throws.
vi.mock("@/lib/firebase/admin", () => {
  throw new Error("src/proxy.ts must not import the Firebase Admin SDK");
});

import { proxy } from "./proxy";

function request(path: string, sessionCookie?: string) {
  const headers = sessionCookie ? { cookie: `session=${sessionCookie}` } : undefined;
  return new NextRequest(new URL(path, "https://bingo.example"), { headers });
}

function isPassThrough(response: Response) {
  return response.headers.get("x-middleware-next") === "1";
}

describe("proxy", () => {
  it("lets public paths through without a session cookie", () => {
    expect(isPassThrough(proxy(request("/")))).toBe(true);
    expect(isPassThrough(proxy(request("/sign-in")))).toBe(true);
    expect(isPassThrough(proxy(request("/manifest.webmanifest")))).toBe(true);
  });

  it("lets dashboard paths through when a session cookie is present", () => {
    expect(isPassThrough(proxy(request("/dashboard", "some-cookie")))).toBe(true);
    expect(isPassThrough(proxy(request("/dashboard/friends", "some-cookie")))).toBe(true);
  });

  it("redirects a dashboard visit without a session cookie to sign-in", () => {
    const response = proxy(request("/dashboard"));

    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("signin")).toBe("1");
    expect(location.searchParams.has("next")).toBe(false);
  });

  it("brings the visitor back to a deeper dashboard path after sign-in", () => {
    const response = proxy(request("/dashboard/friends/add/ABC123?from=link"));

    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("signin")).toBe("1");
    expect(location.searchParams.get("next")).toBe("/dashboard/friends/add/ABC123?from=link");
  });

  it("treats an empty session cookie as signed out", () => {
    expect(proxy(request("/dashboard", "")).status).toBe(307);
  });
});
