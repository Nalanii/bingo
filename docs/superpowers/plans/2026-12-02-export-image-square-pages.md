# Export Image Square Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single tall export PNG with a set of 1080×1080 images: the board first, then one image per footnote (with "(cont.)" images past 9 entries). Each image can be downloaded on its own, and "Save all" saves them together on mobile and desktop.

**Architecture:** Pure paging logic (`src/lib/cards/export-pages.ts`) turns a card and its completions into an ordered page list plus a content-version hash. The export page (`page.tsx`) and the image route (`route.tsx`) both call it, so they always agree on page count and numbering. The route renders one page per request (`?page=N&v=<hash>`) and fetches only the photos that page draws. Responses are immutable-cached against the version hash, so viewing and downloading the same image never regenerates it.

**Tech Stack:** Next.js 16 App Router, `next/og` ImageResponse (satori), sharp, React 19 client component, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-export-image-square-pages-design.md`

## Global Constraints

- Every export PNG is exactly 1080×1080.
- At most 9 entries per footnote image (`EXPORT_FOOTNOTE_PAGE_SIZE = 9`). Later parts of the same footnote show "(cont.)".
- Grid columns per footnote image: 1 entry → 1, 2–4 → 2, 5–9 → 3.
- `?notes=0` gives exactly one page (the board, with no badges).
- A photo that fails to load is never dropped: with a note it renders as a note tile, and without one as a "Photo unavailable" tile.
- File names are `<card-slug>-<n>.png`, where n starts at 1.
- Efficiency: the board page fetches no photos. A footnote page fetches only its own (≤9) photos, in parallel, at 1× rendered tile size, as JPEG. Fonts load once per server process. The cache header is `private, max-age=31536000, immutable` when a `v` param is present, and `private, no-store` otherwise.
- Mobile-first UI and design tokens from `src/app/globals.css`. Use the existing `Button`, `Switch` and `Spinner` components.
- Conventional Commits; commit messages end with `Assisted by Claude.`. Work on `main`.

## Review Focus

1. **iOS Safari "Save all".** `navigator.share` must run without an `await` on the network between the tap and the call, or Safari rejects it (it treats the call as no longer user-initiated). Blobs must already be cached when tapped. Test: _"Save all shares already-fetched files without refetching"_ (Task 3).
2. **The card changes after the page loads** (a new completion, a renamed square). The version hash must change, so stale cached PNGs are never shown on the next visit. Test: _"computeExportVersion changes when a completion note changes"_ (Task 1).
3. **An out-of-range or garbage `page` param** (`?page=99`, `?page=-1`, `?page=abc`) returns 404, not a crash or a blank image. Test: `parsePageParam` cases (Task 1).
4. **A footnote with exactly 9 / 10 / 18 / 19 entries** paginates into 1 / 2 / 2 / 3 parts with the correct part/partCount. Test: _"splits a footnote into parts of 9"_ (Task 1).
5. **The user cancels the share sheet** (AbortError). Nothing should happen: no fallback download storm, no error UI. Test: _"Save all swallows AbortError from share"_ (Task 3).

---

### Task 1: Pure export paging logic + server efficiency helpers

**Files:**

- Create: `src/lib/cards/export-pages.ts`
- Create: `src/lib/cards/export-pages.test.ts`
- Create: `src/lib/cards/export-filename.ts` (client-safe, no node imports)
- Create: `src/lib/cards/export-filename.test.ts`
- Modify: `src/lib/cards/export-footnotes.ts`: delete `buildFootnoteBlocks`, `footnoteNumberBySquareId`, `computeFootnoteTileWidth`, `computeFootnoteSectionHeight`, the `ResolvedCompletionEntry`/`ResolvedFootnoteBlockCandidate`/`FootnoteHistoryEntry`/`FootnoteBlock` types and every `FOOTNOTE_*` constant. Keep `getFootnoteBlockCandidates`, `truncateNote`, `NOTE_TRUNCATE_LENGTH` and `FootnoteBlockCandidate`. Update the file's doc comment to point at the new spec.
- Modify: `src/lib/cards/export-footnotes.test.ts`: delete the describe blocks for the removed functions.
- Modify: `src/lib/cards/bingo-mark.tsx`: make `loadCardFonts` memoize its promise at module scope (read the TTFs once per process; reset the cache if the read rejects).
- Modify: `src/lib/firebase/storage.ts`: in `getCompletionPhotoDataUri`, add `.rotate()` (respect EXIF orientation) and output `.jpeg({ quality: 82 })` as `data:image/jpeg;base64,…` instead of PNG. Update its doc comment.

**Interfaces:**

- Produces (in `export-pages.ts`):
  - `export const EXPORT_CANVAS = 1080;`
  - `export const EXPORT_FOOTNOTE_PAGE_SIZE = 9;`
  - `export type ExportPage = { kind: "board" } | { kind: "footnote"; number: number; squareId: string; label: string; completions: Completion[]; part: number; partCount: number };` (`part` is 1-based)
  - `export function boardSlots(card: Pick<Card, "gridSize" | "squares">): (Square | undefined)[]`: the position-ordered slots (moved from route.tsx).
  - `export function buildExportPages(candidates: FootnoteBlockCandidate[]): ExportPage[]`: the board page first, then for each candidate (numbered 1..N in order) its completions chunked by `EXPORT_FOOTNOTE_PAGE_SIZE`.
  - `export function planExport(card: Pick<Card, "name" | "gridSize" | "squares">, completions: Completion[], includeNotes: boolean): { pages: ExportPage[]; version: string }`: groups completions by square, calls `getFootnoteBlockCandidates` (skipped when `!includeNotes`) and `buildExportPages`, and returns `computeExportVersion`.
  - `export function footnoteNumberBySquareId(pages: ExportPage[]): Record<string, number>`
  - `export function footnoteGridColumns(count: number): 1 | 2 | 3`
  - `export function computeExportVersion(card: Pick<Card, "name" | "gridSize" | "squares">, completions: Completion[]): string`: the first 12 hex characters of sha1 (`node:crypto`) over a JSON of the card name, gridSize and squares plus completions sorted by `id` (id, squareId, completedAt ISO, note, photoPath).
  - `export function parsePageParam(raw: string | null, pageCount: number): number | null`: `null` → 0; otherwise accept only `/^\d+$/` with value `< pageCount`; else `null`.
  - `export function exportPageLabel(page: ExportPage): string`: `"Board"` or `` `Note ${number}: ${label}` `` + `" (cont.)"` when `part > 1`.
- Produces (in `export-filename.ts`): `export function exportFileName(cardName: string, pageIndex: number): string`. Lowercases, collapses runs of non-`[a-z0-9]` into `-`, trims dashes and falls back to `"bingo-card"` if empty. Returns `` `${slug}-${pageIndex + 1}.png` ``.

- [ ] **Step 1: Write failing tests** in `export-pages.test.ts` (reuse the square/completion fixture helpers from `export-footnotes.test.ts`, copying them in):
  - `"buildExportPages puts the board first and returns only it when there are no candidates"`: `buildExportPages([])` equals `[{ kind: "board" }]`.
  - `"numbers footnotes in candidate order"`: with two candidates, the pages' `number` values are `[1, 2]` and the labels match the squares.
  - `"splits a footnote into parts of 9"`: candidates with 9, 10, 18 and 19 completions → partCounts 1, 2, 2, 3. The 10-completion candidate's parts hold 9 and 1 completions with `part` 1 and 2, and both have the same `number`.
  - `"footnoteNumberBySquareId maps each square once even across parts"`.
  - `"footnoteGridColumns"`: 1→1, 2→2, 4→2, 5→3, 9→3.
  - `"planExport with includeNotes false returns only the board"`, even when completions have notes.
  - `"computeExportVersion is stable regardless of completion order"` and `"computeExportVersion changes when a completion note changes"`, plus a case for when the card name changes.
  - `parsePageParam`: `(null, 3)`→0, `("2", 3)`→2, `("3", 3)`→null, `("-1", 3)`→null, `("abc", 3)`→null, `("1.5", 3)`→null.
  - `exportPageLabel`: `"Board"`, `"Note 2: Run a 5k"`, `"Note 2: Run a 5k (cont.)"`.

  In `export-filename.test.ts`: `exportFileName("Weekend Fun!", 0)` → `"weekend-fun-1.png"`, `exportFileName("  ", 2)` → `"bingo-card-3.png"`, `exportFileName("2026 Goals / Q1", 1)` → `"2026-goals-q1-2.png"`.

- [ ] **Step 2: Run** `npx vitest run src/lib/cards`. Expected: the new tests FAIL (module not found).
- [ ] **Step 3: Implement** `export-pages.ts` and `export-filename.ts` per the Interfaces, then trim `export-footnotes.ts` and its test. Make the `loadCardFonts` and `getCompletionPhotoDataUri` changes.
- [ ] **Step 4: Run** `npx vitest run src/lib/cards`. Expected: all PASS. (`npm run typecheck` will fail in route.tsx until Task 2. That's expected; do not patch route.tsx here.)
- [ ] **Step 5: Commit** `feat(export-image): add square-page pagination logic` (stage only the files above).

---

### Task 2: Paged image route

**Files:**

- Modify: `src/app/dashboard/cards/[id]/export-image/image/route.tsx`

**Interfaces:**

- Consumes: `planExport`, `parsePageParam`, `footnoteNumberBySquareId`, `footnoteGridColumns`, `EXPORT_CANVAS`, `boardSlots`, `ExportPage` (Task 1); `truncateNote` (export-footnotes); `getCompletionPhotoDataUri(path, size)` (now JPEG); `loadCardFonts` (memoized).
- Produces: `GET /dashboard/cards/:id/export-image/image?page=N[&notes=0][&v=hash]` → a 1080×1080 PNG, or 404 for a bad page.

- [ ] **Step 1: Restructure GET.** Auth and the 401/404 stay as they are. Fetch completions, call `planExport(card, completions, includeNotes)`, and `parsePageParam(searchParams.get("page"), pages.length)`; on `null`, return `new Response("Page not found", { status: 404 })`. Start `loadCardFonts()` concurrently with the photo resolution (`Promise.all`).
- [ ] **Step 2: Board page** (`kind: "board"`). Render the existing title + board + footer exactly as today, minus `ExportFootnotes`. Badges come from `footnoteNumberBySquareId(pages)`. No photo fetches. The canvas height is always `EXPORT_CANVAS`.
- [ ] **Step 3: Footnote page** (`kind: "footnote"`). Layout inside 32px padding:
  - A header row with a `FootnoteBadge` (~44px) and the label (Fredoka, ~34px, 1-line clamp), followed by a muted "(cont.)" when `part > 1`.
  - Below it, a centered grid using `footnoteGridColumns(completions.length)` columns. The tile size is the largest square that fits the remaining area (width 1016, height left after header + footer + gaps) given the column/row count, with a caption strip under each tile. Compute it as plain numbers in JS, never from satori measurement (see the existing comments). Scale caption font sizes up with tile size, so a 1-column tile is not using 12px text.
  - The same Bingoal credit footer as the board page, factored into a shared `ExportFooter` component in this file.
  - Tile content: a photo (object-fit contain, letterboxed) if resolved; otherwise the note text if any; otherwise a muted "Photo unavailable" centered in the tile. Notes go through `truncateNote`.
  - Resolve only this page's photos, in parallel, at `Math.round(tileSize)` px (1×: the canvas is the output resolution). Log errors and fall through, as today.
- [ ] **Step 4: Headers.** Pass `headers: { "Cache-Control": v ? "private, max-age=31536000, immutable" : "private, no-store" }` to `ImageResponse`, where `v` is the `v` search param. Update the GET doc comment to describe paging and caching.
- [ ] **Step 5: Verify.** `npm run typecheck` and `npm run lint` both pass. Expected: no errors.
- [ ] **Step 6: Commit** `feat(export-image): render one 1080 square per page`.

---

### Task 3: Export page + multi-image viewer with downloads

**Files:**

- Modify: `src/app/dashboard/cards/[id]/export-image/page.tsx`
- Modify: `src/components/export-image-viewer.tsx`
- Modify: `src/components/export-image-viewer.test.tsx`

**Interfaces:**

- Consumes: `planExport`, `exportPageLabel` (Task 1, server side in page.tsx); `exportFileName` (Task 1, client side); `getCompletions` (`@/lib/firestore/completions`).
- Produces: `ExportImageViewer` props `{ src: string; alt: string; cardName: string; pageLabels: string[]; version: string }`, where `pageLabels` covers the notes-included page list (`pageLabels[0]` is `"Board"`).

- [ ] **Step 1: page.tsx.** Fetch completions, call `planExport(card, completions, true)` and pass `pageLabels = pages.map(exportPageLabel)` and `version` to the viewer. Keep the existing right-click hint and add: "Use Download to save one image, or Save all to save them all."
- [ ] **Step 2: Write failing viewer tests** (jsdom; replace the old tests and keep the spinner/load ones per image):
  - `"renders one image per page label with page-specific src"`: with `pageLabels=["Board","Note 1: A"]` and `version="abc"`, the image srcs are `/x?page=0&v=abc` and `/x?page=1&v=abc`, and the alts are `` `${alt} — Board` `` and `` `${alt} — Note 1: A` ``.
  - `"turning notes off shows only the board with notes=0"`: one image, src `/x?page=0&v=abc&notes=0`.
  - `"each image has a Download button named for its page"`: role button, name `Download Board`.
  - `"hides Save all when there is only one image"`.
  - `"Save all shares already-fetched files without refetching"`: mock `fetch` to resolve blobs and `navigator.canShare` → true, mock `navigator.share`, fire `load` on all images, await the prefetch, then click Save all. `share` is called once with `files.length === 2` and names `weekend-fun-1.png`/`weekend-fun-2.png`, and `fetch` is called exactly 2 times in total.
  - `"Save all falls back to downloading each file when canShare is false"`: spy on `HTMLAnchorElement.prototype.click`, called 2 times.
  - `"Save all swallows AbortError from share"`: `share` rejects with a `DOMException("", "AbortError")`. There is no anchor click and no thrown error.
- [ ] **Step 3: Run** `npx vitest run src/components/export-image-viewer.test.tsx`. Expected: FAIL.
- [ ] **Step 4: Implement the viewer.**
  - Keep the notes `Switch`. The page list is `includeNotes ? pageLabels : pageLabels.slice(0, 1)`.
  - Extract an `ExportImageCard` subcomponent per page. It keeps the existing per-src `loadedSrc` + callback-ref spinner logic and renders a full-width `outline` `sm` `Button` "Download" (`aria-label` `` `Download ${label}` ``, lucide `Download` icon) under the image.
  - A shared `useRef<Map<string, Blob>>` blob cache in the viewer. On each image's load, call `fetch(url).then(r => r.blob())` into the cache. The immutable cache header means this hits the HTTP cache rather than regenerating.
  - Download: get the blob from the cache (fetch if missing), create an object URL, click a temporary `<a download={exportFileName(cardName, i)}>`, then revoke the URL.
  - Save all (a `primary` button above the images, shown only when there are 2+ pages, disabled with `loading` until every page's blob is cached): build `File`s (`image/png`). If `navigator.canShare?.({ files })`, call `navigator.share({ files, title: cardName })` with no `await` before it in the click handler, and ignore an `AbortError`. Otherwise download each one in turn, ~200ms apart.
  - Update the component doc comment.
- [ ] **Step 5: Run** `npx vitest run src/components/export-image-viewer.test.tsx`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(export-image): show square pages with per-image download and save all`.

---

### Final verification (controller)

- [ ] `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` all pass.
