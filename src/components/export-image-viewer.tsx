"use client";

import { useCallback, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { exportFileName } from "@/lib/cards/export-filename";
import { cn } from "@/lib/utils";

/** Pause between programmatic downloads so browsers don't drop the later ones. */
const DOWNLOAD_GAP_MS = 200;

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Give the browser a moment to start reading the blob before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Displays the export-image PNGs on the export-image page (GitHub issues #60,
 * #66, #64). The export is a set of 1080x1080 squares: page 0 is the board and
 * each later page is one footnote (notes and photos). An "Include notes &
 * photos" toggle drops everything but the board.
 *
 * Each image is generated server-side, so it can take a moment to arrive —
 * every page reserves a square footprint (`aspect-square`) with a spinner
 * until its image loads, so nothing pops in and shifts the layout.
 *
 * Each page has a Download button, and when there are several pages a "Save
 * all" button shares them in one go (Web Share with files) or falls back to
 * downloading each in turn. Once an image loads, its bytes are fetched into a
 * blob cache (a hit on the browser's HTTP cache, since versioned image URLs are
 * immutable) so Save all can call `navigator.share` synchronously inside the
 * click — iOS Safari drops the user gesture across an `await`.
 */
export function ExportImageViewer({
  src,
  alt,
  cardName,
  pageLabels,
  version,
}: {
  src: string;
  alt: string;
  cardName: string;
  /** Labels for the notes-included page list; `pageLabels[0]` is the board. */
  pageLabels: string[];
  version: string;
}) {
  // Defaults to on so existing sharing behavior is unchanged for anyone who
  // never touches the toggle.
  const [includeNotes, setIncludeNotes] = useState(true);
  const labels = includeNotes ? pageLabels : pageLabels.slice(0, 1);
  const urls = labels.map((_, i) => `${src}?page=${i}&v=${version}${includeNotes ? "" : "&notes=0"}`);

  // Blob cache keyed by URL, plus in-flight requests so a page is fetched once.
  const blobs = useRef(new Map<string, Blob>());
  const inflight = useRef(new Map<string, Promise<Blob>>());
  const [cachedUrls, setCachedUrls] = useState<ReadonlySet<string>>(new Set());

  const getBlob = useCallback((url: string): Promise<Blob> => {
    const hit = blobs.current.get(url);
    if (hit) return Promise.resolve(hit);
    let pending = inflight.current.get(url);
    if (!pending) {
      pending = fetch(url)
        .then((r) => {
          // An error response (e.g. a JSON body) must never be cached and
          // saved as a corrupt .png.
          if (!r.ok) throw new Error(`Export image request failed (${r.status})`);
          return r.blob();
        })
        .then((blob) => {
          blobs.current.set(url, blob);
          setCachedUrls((prev) => new Set(prev).add(url));
          return blob;
        })
        .finally(() => inflight.current.delete(url));
      inflight.current.set(url, pending);
    }
    return pending;
  }, []);

  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(new Set());

  const prefetch = useCallback(
    (url: string) => {
      getBlob(url).then(
        () =>
          setFailedUrls((prev) => {
            if (!prev.has(url)) return prev;
            const next = new Set(prev);
            next.delete(url);
            return next;
          }),
        // Surfaced as a "Retry" state on the Save all button.
        () => setFailedUrls((prev) => new Set(prev).add(url)),
      );
    },
    [getBlob, setFailedUrls],
  );

  const allCached = urls.every((u) => cachedUrls.has(u));
  const anyFailed = urls.some((u) => failedUrls.has(u));

  function retryFailed() {
    const failed = urls.filter((u) => failedUrls.has(u));
    setFailedUrls((prev) => {
      const next = new Set(prev);
      failed.forEach((u) => next.delete(u));
      return next;
    });
    failed.forEach(prefetch);
  }

  const downloadOne = useCallback(
    async (url: string, index: number) => {
      triggerDownload(await getBlob(url), exportFileName(cardName, index));
    },
    [cardName, getBlob],
  );

  async function downloadAll(files: File[]) {
    for (const [i, file] of files.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, DOWNLOAD_GAP_MS));
      triggerDownload(file, file.name);
    }
  }

  // Deliberately not async: nothing may be awaited between the click and
  // navigator.share, or iOS Safari treats the call as not user-initiated.
  function saveAll() {
    const files: File[] = [];
    for (const [i, u] of urls.entries()) {
      const blob = blobs.current.get(u);
      if (!blob) return; // not ready yet; the button is disabled in that case
      files.push(new File([blob], exportFileName(cardName, i), { type: "image/png" }));
    }
    if (navigator.canShare?.({ files })) {
      navigator.share({ files, title: cardName }).catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return; // user cancelled
        void downloadAll(files);
      });
    } else {
      void downloadAll(files);
    }
  }

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-4">
      <div className="border-border bg-card flex w-full items-center justify-between gap-4 rounded-[var(--radius-lg)] border-2 px-4 py-3">
        <label htmlFor="export-include-notes" className="text-sm font-semibold">
          Include notes &amp; photos
        </label>
        <Switch id="export-include-notes" checked={includeNotes} onChange={setIncludeNotes} aria-label="Include notes & photos" />
      </div>

      {urls.length > 1 && (
        <Button
          className="w-full"
          loading={!allCached && !anyFailed}
          aria-busy={!allCached && !anyFailed}
          onClick={anyFailed ? retryFailed : saveAll}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {anyFailed ? "Retry" : "Save all"}
        </Button>
      )}

      {urls.map((url, i) => (
        <ExportImageCard
          key={i}
          src={url}
          alt={`${alt} — ${labels[i]}`}
          label={labels[i]}
          onLoaded={prefetch}
          onDownload={() => downloadOne(url, i)}
        />
      ))}
    </div>
  );
}

function ExportImageCard({
  src,
  alt,
  label,
  onLoaded,
  onDownload,
}: {
  src: string;
  alt: string;
  label: string;
  onLoaded: (src: string) => void;
  onDownload: () => Promise<void>;
}) {
  // Tracks which src has actually finished loading, rather than a plain
  // loaded boolean — `loaded` is then derived by comparing it to the
  // current `src` below. That makes a src swap (which reuses the same <img>
  // element without remounting it) automatically re-show the spinner for
  // the new, still-loading image with no separate effect needed to reset
  // anything.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const loaded = loadedSrc === src;

  const [downloadFailed, setDownloadFailed] = useState(false);
  async function handleDownload() {
    setDownloadFailed(false);
    try {
      await onDownload();
    } catch {
      setDownloadFailed(true);
    }
  }

  const markLoaded = useCallback(() => {
    setLoadedSrc(src);
    onLoaded(src);
  }, [src, onLoaded]);

  // Callback ref instead of onLoad alone: onLoad only fires for the `load`
  // event, which can happen before React attaches the listener (e.g. an
  // image resolved from the browser cache, or just very fast) — in that
  // case `load` never fires again and the spinner would spin forever even
  // though the image already finished. Checking `img.complete` as soon as
  // the ref attaches catches that case; onLoad still covers the normal
  // (slower, uncached) path, including every subsequent src swap — by then
  // the listener is already attached, so there's no race to guard against.
  const imgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete) markLoaded();
    },
    [markLoaded],
  );

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="relative w-full">
        {!loaded && (
          <div className="border-border bg-card flex aspect-square w-full items-center justify-center rounded-[var(--radius-lg)] border-2">
            <Spinner className="text-muted-foreground h-8 w-8" />
          </div>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- this is a
            generated, per-request PNG from our own route handler, not a static
            asset next/image's optimizer would help with. */}
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          onLoad={markLoaded}
          className={cn(
            // The image's own background is near-black, same as this page's —
            // without a visible border it has no edge to see against the page.
            "border-control-border w-full rounded-[var(--radius-lg)] border-2 shadow-lg transition-opacity duration-300",
            loaded ? "relative h-auto opacity-100" : "absolute inset-0 h-0 opacity-0",
          )}
        />
      </div>
      <Button variant="outline" size="sm" className="w-full" aria-label={`Download ${label}`} onClick={handleDownload}>
        <Download className="h-4 w-4" aria-hidden="true" />
        Download
      </Button>
      {downloadFailed && (
        <p role="alert" className="text-destructive text-sm">
          Couldn&apos;t download — try again
        </p>
      )}
    </div>
  );
}
