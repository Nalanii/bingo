// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportImageViewer } from "./export-image-viewer";

const ALT = "Weekend Fun! bingo card";

function renderViewer(pageLabels = ["Board"]) {
  return render(
    <ExportImageViewer
      src="/x"
      alt={ALT}
      cardName="Weekend Fun!"
      pageLabels={pageLabels}
      version="abc"
    />,
  );
}

function setNavigator(props: { canShare?: unknown; share?: unknown }) {
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  }
}

function setPointer(coarse: boolean) {
  Object.defineProperty(window, "matchMedia", {
    value: (query: string) => ({ matches: coarse && query === "(pointer: coarse)", media: query }),
    configurable: true,
    writable: true,
  });
}

describe("ExportImageViewer", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setPointer(true);
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(["png"], { type: "image/png" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setNavigator({ canShare: undefined, share: undefined });
  });

  it("shows a spinner and a hidden image before the image loads", () => {
    renderViewer();

    expect(screen.getByRole("img", { name: `${ALT} — Board` })).toHaveClass("opacity-0");
    // The Spinner component hides itself from assistive tech (aria-hidden),
    // so it's not queryable by role — its presence is asserted via the
    // placeholder container that wraps it instead.
    expect(document.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("reveals the image and hides the spinner once the image loads", async () => {
    renderViewer();

    fireEvent.load(screen.getByRole("img", { name: `${ALT} — Board` }));

    expect(screen.getByRole("img", { name: `${ALT} — Board` })).toHaveClass("opacity-100");
    expect(document.querySelector(".animate-spin")).not.toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("renders one image per page label with page-specific src", () => {
    renderViewer(["Board", "Note 1: A"]);

    const board = screen.getByRole("img", { name: `${ALT} — Board` });
    const note = screen.getByRole("img", { name: `${ALT} — Note 1: A` });
    expect(board).toHaveAttribute("src", "/x?page=0&v=abc");
    expect(note).toHaveAttribute("src", "/x?page=1&v=abc");
  });

  it("turning notes off shows only the board with notes=0", () => {
    renderViewer(["Board", "Note 1: A"]);

    fireEvent.click(screen.getByRole("switch", { name: "Include notes & photos" }));

    const images = screen.getAllByRole("img");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "/x?page=0&v=abc&notes=0");
  });

  it("each image has a Download button named for its page", () => {
    renderViewer(["Board", "Note 1: A"]);

    expect(screen.getByRole("button", { name: "Download Board" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download Note 1: A" })).toBeInTheDocument();
  });

  it("hides Save all when there is only one image", () => {
    renderViewer(["Board"]);

    expect(screen.queryByRole("button", { name: /save all/i })).not.toBeInTheDocument();
  });

  async function loadAllAndWaitReady() {
    for (const img of screen.getAllByRole("img")) fireEvent.load(img);
    await waitFor(() => expect(screen.getByRole("button", { name: /save all/i })).toBeEnabled());
  }

  it("Save all shares already-fetched files without refetching", async () => {
    const share = vi.fn(async () => undefined);
    setNavigator({ canShare: () => true, share });
    renderViewer(["Board", "Note 1: A"]);

    await loadAllAndWaitReady();
    fireEvent.click(screen.getByRole("button", { name: /save all/i }));

    expect(share).toHaveBeenCalledTimes(1);
    const arg = (share.mock.calls[0] as unknown as [{ files: File[] }])[0];
    expect(arg.files.map((f) => f.name)).toEqual(["weekend-fun-1.png", "weekend-fun-2.png"]);
    expect(arg.files.every((f) => f.type === "image/png")).toBe(true);
    // No title: extra share fields can hide "Save Images" in the iOS share sheet.
    expect(Object.keys(arg)).toEqual(["files"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Save all downloads instead of sharing on a fine-pointer (desktop) device", async () => {
    const share = vi.fn(async () => undefined);
    setNavigator({ canShare: () => true, share });
    setPointer(false);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    await loadAllAndWaitReady();
    fireEvent.click(screen.getByRole("button", { name: /save all/i }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
    expect(share).not.toHaveBeenCalled();
  });

  it("shows an inline error and switches Save all to Retry when an image fails to load", async () => {
    renderViewer(["Board", "Note 1: A"]);

    fireEvent.error(screen.getAllByRole("img")[1]);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load — retry");
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("the per-image Retry reloads that image with a cache-busting src and clears the error", async () => {
    renderViewer(["Board", "Note 1: A"]);
    const note = screen.getAllByRole("img")[1];

    fireEvent.error(note);
    fireEvent.click(await screen.findByRole("button", { name: "Retry Note 1: A" }));

    expect(screen.getByRole("img", { name: `${ALT} — Note 1: A` })).toHaveAttribute(
      "src",
      "/x?page=1&v=abc&r=1",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Save all falls back to downloading each file when canShare is false", async () => {
    setNavigator({ canShare: () => false, share: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    await loadAllAndWaitReady();
    fireEvent.click(screen.getByRole("button", { name: /save all/i }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  });

  it("Save all swallows AbortError from share", async () => {
    const share = vi.fn(async () => {
      throw new DOMException("", "AbortError");
    });
    setNavigator({ canShare: () => true, share });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    await loadAllAndWaitReady();
    fireEvent.click(screen.getByRole("button", { name: /save all/i }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 300));
    expect(click).not.toHaveBeenCalled();
  });

  it("Save all falls back to downloads when share fails with a non-Abort error", async () => {
    const share = vi.fn(async () => {
      throw new Error("boom");
    });
    setNavigator({ canShare: () => true, share });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    await loadAllAndWaitReady();
    fireEvent.click(screen.getByRole("button", { name: /save all/i }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  });

  const errorResponse = {
    ok: false,
    status: 500,
    blob: async () => new Blob(["{}"], { type: "application/json" }),
  };

  it("does not cache or share a failed response, and offers Retry that refetches only the failed page", async () => {
    const share = vi.fn(async () => undefined);
    setNavigator({ canShare: () => true, share });
    fetchMock.mockImplementationOnce(async () => errorResponse);
    renderViewer(["Board", "Note 1: A"]);

    for (const img of screen.getAllByRole("img")) fireEvent.load(img);
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry).toBeEnabled();
    expect(share).not.toHaveBeenCalled();

    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save all" })).toBeEnabled());
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole("button", { name: "Save all" }));
    const arg = (share.mock.calls[0] as unknown as [{ files: File[] }])[0];
    expect(arg.files.every((f) => f.type === "image/png")).toBe(true);
  });

  it("marks Save all busy while pages are still being prepared", () => {
    renderViewer(["Board", "Note 1: A"]);

    expect(screen.getByRole("button", { name: /save all/i })).toHaveAttribute("aria-busy", "true");
  });

  it("shows an inline error when Download fails and clears it on the next attempt", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fetchMock.mockImplementationOnce(async () => errorResponse);
    renderViewer(["Board"]);

    fireEvent.click(screen.getByRole("button", { name: "Download Board" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't download — try again");
    expect(click).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Download Board" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Download saves one page through a temporary anchor", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    fireEvent.load(screen.getAllByRole("img")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Download Note 1: A" }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  });
});
