// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportImageViewer } from "./export-image-viewer";

const ALT = "Weekend Fun! bingo card";

function renderViewer(pageLabels = ["Board"]) {
  return render(
    <ExportImageViewer src="/x" alt={ALT} cardName="Weekend Fun!" pageLabels={pageLabels} version="abc" />,
  );
}

function setNavigator(props: { canShare?: unknown; share?: unknown }) {
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  }
}

describe("ExportImageViewer", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ blob: async () => new Blob(["png"], { type: "image/png" }) }));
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it("Download saves one page through a temporary anchor", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderViewer(["Board", "Note 1: A"]);

    fireEvent.load(screen.getAllByRole("img")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Download Note 1: A" }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  });
});
