# Export image: square pages (board + one image per note)

## Why

The export is currently one tall PNG: the board on top, every note and photo
stacked underneath. With a lot of notes it gets long and hard to view or share
(especially on a phone). Every export image should be a 1080×1080 square
instead: the board first, then one square per footnote, so each stays easy to
look at.

## Goals

- Image 1 is always the board: title, board with numbered badges, footer.
  It is 1080×1080, the same as today's notes-off export.
- With notes included, each numbered footnote gets its own 1080×1080 image:
  the badge and square label as a heading, then that square's notes and photos
  as tiles sized to fill the square.
- A footnote with more entries than fit comfortably (more than 9) spills onto
  extra images, labelled e.g. "2 (cont.)". The tiles never get cramped.
- With notes off: only the board image.
- Easy to save on mobile and desktop: a Download button on each image, and a
  "Save all" button. On phones, Save all uses the share sheet with every PNG
  attached, so they can all go to Photos in one step. Where file sharing isn't
  supported (most desktops), it downloads each file:
  `<card-slug>-1.png`, `<card-slug>-2.png`, …
- Right-click / long-press save still works on each image.

## Non-goals

- No zip download, no PDF, and no carousel or slideshow viewer. The images are
  shown stacked down the page.
- No change to what counts as a note (the same rules as v2: every completion
  with a note and/or photo, oldest first).

## Approaches

1. **One route, a `?page=N` parameter (chosen).** `page=0` (the default) is
   the board, and pages 1…N are footnote pages. The export page works out the
   page list on the server and renders one `<img>` per page. Each request only
   fetches the photos it will actually draw (at most 9), and the board image
   fetches none, so every image loads faster than today's single image.
2. **A single zip of PNGs.** You can't view it in the browser, and it's
   awkward to open on a phone. Rejected.
3. **Render on the client (canvas / html-to-image).** This would throw away the
   working satori pipeline and make fonts and photo CORS harder. Rejected.

## Design

- **Pagination (pure, unit-tested in `export-footnotes.ts`).** A new
  `buildExportPages(candidates)` turns footnote candidates into a page list:
  `{ kind: "board" }` first, then one
  `{ kind: "footnote", number, squareId, label, completions, part, partCount }`
  per chunk of up to 9 completions. Footnote numbers and paging come from the
  candidates *before* photos are resolved, so the numbering is stable and no
  photo needs fetching to count pages.
- **A photo that fails to load** and has no note becomes a "Photo unavailable"
  tile instead of being dropped. That keeps page and badge numbering identical
  between the export page and the image route. This is a deliberate change
  from v2, which dropped such entries.
- **Tile layout per footnote image.** The grid adapts to how many entries are
  on the page: 1 → 1 column, 2–4 → 2, 5–9 → 3. Tiles are square photos or note
  text with a caption strip (date, plus note when there's also a photo), the
  same as today. The heading shows the badge, the label and "(cont.)" on later
  parts. The page's footer carries the Bingoal credit, like the board image.
- **Route.** `export-image/image/route.tsx` reads `?page=N` (and keeps
  `?notes=0`). An out-of-range page returns 404. The canvas is always
  1080×1080.
- **Export page.** `page.tsx` computes the page count (without photos) and
  passes it to `ExportImageViewer`. The viewer keeps the notes toggle, renders
  one square placeholder + image + Download button per page, and adds "Save
  all" at the top. Download fetches the PNG as a blob and triggers an
  `<a download>`. Save all uses `navigator.share({ files })` when
  `navigator.canShare({ files })` is true, and otherwise downloads each one in
  turn.

## Left to the builder

- Exact tile/caption sizing inside the 1080 canvas, and the button styling
  (use the existing design tokens and button components).
- Whether shared rendering pieces (badge, colors, footer) move into a small
  shared module or stay in `route.tsx`.
