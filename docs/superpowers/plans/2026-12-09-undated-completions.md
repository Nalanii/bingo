# Undated ("just done") completions — implementation plan

**Spec:** GitHub issue #103 (`gh issue view 103`). The issue body is the binding spec.

**Goal:** a completion can be logged with no date, shows as undated everywhere a
date would appear, and an existing completion's date can be added or removed later.

**Revised during review:** the "No date" switches below were replaced by an
optional Date field. The log dialog's date starts empty (undated by default) with a
"Today" chip, and each history row has a × to clear its date or "Today" to set it.

## Global Constraints

- `Completion.completedAt` becomes `Date | null`. When `null`, the field is left
  off the Firestore doc (or removed with `FieldValue.delete()`), like `note` and `photoPath`.
- Every new completion doc gets a `loggedAt` timestamp (set on the server at log
  time). It is the ordering key for an entry that has no `completedAt`.
- A square's completions order by `completedAt ?? loggedAt`, newest first. Ties
  break by completion `id` so the order is stable. All ordering goes through ONE
  shared pure helper module, `src/lib/completion-order.ts`. Nothing else compares
  `completedAt` directly to order completions.
- Legacy docs (always have `completedAt`, never `loggedAt`) display, sort and
  decrement exactly as before. No migration.
- When a legacy doc (no `loggedAt`) has its date removed, backfill `loggedAt` with
  its old `completedAt` in the same update, so it keeps its place in the order.
- The text for an undated entry is exactly `No date`. Export it as a constant
  `NO_DATE_LABEL` from `src/lib/format-completion-date.ts`.
- The grid's "latest completion date" for a square is the newest _dated_
  completion. If a square has no dated completion, it has no entry in
  `latestCompletionDates` (never an invented date).
- Bingo/blackout detection and counter counts must not change.
- Today's date stays the log form's default; undated is opt-in.
- `LOG_FORM_FIELDS` stays the single source of form field names.
- Mobile-first: every new control must be easy to tap at 375px (target ≥ 44px tall
  including its label) and must not overflow.
- Use the design tokens in `src/app/globals.css`; follow existing component patterns.
- Code is public: keep comments professional and short.
- Do not commit. Leave all changes in the working tree (the controller stages them).

## Task 1: Ordering helper, data model, form parsing, server and export

**Files:**

- Create `src/lib/completion-order.ts` and `src/lib/completion-order.test.ts`.
- Modify `src/lib/firestore/completions.ts`, `src/lib/completion-log.ts` (+ test),
  `src/lib/completion-history.ts`, `src/app/dashboard/cards/[id]/play/actions.ts` (+ test),
  `src/lib/cards/progress.ts` (+ test), `src/lib/cards/export-footnotes.ts` (+ test),
  `src/lib/cards/export-pages.ts` (+ test if needed),
  `src/app/dashboard/cards/[id]/export-image/image/route.tsx`,
  `src/lib/format-completion-date.ts`.

**Steps:**

1. `src/lib/completion-order.ts` — pure, no Firebase imports, usable on server and
   client. Works on anything shaped
   `{ id: string; completedAt: Date | string | null; loggedAt?: Date | string | null }`
   (Dates on the server, ISO strings in client entries). Export:
   - `completionOrderTime(c): number` — ms of `completedAt ?? loggedAt`; `0` if both are missing.
   - `compareCompletionsNewestFirst(a, b)` and `compareCompletionsOldestFirst(a, b)` —
     by order time, tie broken by `id` (consistent in both directions).
   - `latestCompletedAt(completions): string | undefined` — ISO string of the newest
     non-null `completedAt` in the list, or `undefined` if none is dated.
     Unit tests: dated only, undated only (ordered by `loggedAt`), mixed, legacy (no
     `loggedAt`), ties broken by id, Date and string inputs, `latestCompletedAt` with
     none dated.
2. `src/lib/firestore/completions.ts`:
   - `Completion` gets `completedAt: Date | null` and `loggedAt?: Date`.
   - `toCompletion` reads both safely (`completedAt` → `null` when absent).
   - `getSortedCompletionDocs` sorts with `compareCompletionsNewestFirst` on the
     mapped docs (still in memory, no composite index).
   - `createCompletion(cardId, squareId, { completedAt: Date | null; note: string | null; loggedAt: Date })`
     always writes `loggedAt`; leaves `completedAt` off when `null`.
   - `updateCompletionDate(cardId, completionId, completedAt: Date | null)`: a Date
     sets it; `null` deletes the field, and if the doc has no `loggedAt`, also sets
     `loggedAt` to the old `completedAt` in the same update (read the doc first).
   - Fix the `getCompletionsForSquare` doc comment to describe the new order.
3. `src/lib/completion-log.ts`: `LogCompletionInput.completedAt` becomes `Date | null`.
   When the `completedAt` field is **absent** from the FormData, it is `null` (no date).
   A present but blank, invalid, or future value still errors exactly as today. Update
   the doc comment. Add tests for absent → `null`; keep existing tests passing.
4. `src/lib/completion-history.ts`: `CompletionHistoryEntry.completedAt` becomes
   `string | null`, plus optional `loggedAt?: string`. `readCompletionHistory` maps both.
5. `src/app/dashboard/cards/[id]/play/actions.ts`:
   - `logSquareCompletion` uses one `now = new Date()` for both parsing and
     `loggedAt`, passes `loggedAt` to `createCompletion`, and returns
     `completedAt` (ISO or `null`) and `loggedAt` in the entry.
   - `updateSquareCompletionDate` accepts `completedAt: string | null`. `null` means
     "no date" and skips the date validation; a string is validated as today.
   - Update `actions.test.ts` for the new shapes; add tests for undated logging, for
     setting a date to `null`, and that decrement removes the first entry in the
     shared order (mixed dated/undated).
6. `src/lib/format-completion-date.ts`: add `export const NO_DATE_LABEL = "No date";`.
7. `src/lib/cards/progress.ts`: `latestCompletionDates` holds the newest _dated_
   `completedAt` per square (squares with no dated completion are omitted). Update the
   field's doc comment. Add tests (undated omitted; mixed picks newest dated).
8. `src/lib/cards/export-footnotes.ts`: sort qualifying completions with
   `compareCompletionsOldestFirst`. Add a test with mixed dated/undated entries.
9. `src/lib/cards/export-pages.ts` `computeExportVersion`: serialize
   `completedAt` as ISO or `null` (dated output must stay byte-identical so existing
   hashes don't change).
10. Export route (`.../export-image/image/route.tsx`):
    - The per-square latest date (around line 839/958) is the newest _dated_
      `completedAt` per square (use `latestCompletedAt` or the same rule). A square with
      no dated completion gets no date caption (the existing `latestCompletionDate`
      guard already omits the caption).
    - The footnote caption (around line 592) prints `NO_DATE_LABEL` for an undated
      completion instead of calling `formatDate`.
    - Nothing may print `Invalid Date` or the Unix epoch.

**Verification:** `npx vitest run` for the touched test files passes. Run
`npm run typecheck`: errors are expected ONLY in `src/components/` (bingo-grid,
completion-history-modal, completion-history-view-modal, log-completion-dialog and
their tests) because `CompletionHistoryEntry.completedAt` is now nullable; those are
Tasks 2–3. Any error outside `src/components/` must be fixed. Report the remaining
component errors in the report.

## Task 2: Log dialog "No date" option, grid, and friend view modal

**Files:** `src/components/log-completion-dialog.tsx` (+ test),
`src/components/bingo-grid.tsx` (+ test),
`src/components/completion-history-view-modal.tsx` (+ test).

**Steps:**

1. Log dialog: add a clearly labelled, tappable "No date, just done" checkbox (or
   switch) next to the Date field. Off by default. When on, the date input is
   disabled, date validation is skipped, and the form does **not** append
   `LOG_FORM_FIELDS.completedAt` at all. When off, behaviour is unchanged. The control
   fits at 375px without overflow, with a tap target ≥ 44px tall including its label.
   Toggling it counts like changing the date for the discard-confirmation logic
   (i.e. it alone is not "dirty"). Tests: on → no `completedAt` in the posted
   FormData and the date input is disabled; off → posts the date as before.
2. Grid (`bingo-grid.tsx`):
   - Every place that derives a square's latest date from entries
     (`refreshLatestCompletionDate`, `onEntriesChange`, `handleLogged`/`newerIso`) uses
     `latestCompletedAt` from `src/lib/completion-order.ts`; a square with no dated
     entry is removed from `latestCompletionDates`. Logging an undated entry never
     replaces an existing dated one.
   - The history button shows whenever the square is completed (CHECK) or has
     progress (COUNTER), not only when a date exists. With a date it renders as today.
     Without one it is icon-only at every breakpoint, with accessible name
     `Completed, no date`.
   - Tests: undated CHECK square shows an icon-only button named "Completed, no date"
     and no date text; COUNTER with mixed entries shows the newest dated one.
3. Friend view modal (`completion-history-view-modal.tsx`): sort with
   `compareCompletionsNewestFirst`; an undated entry shows `NO_DATE_LABEL` (no
   `<time>` element, or one without a bogus `dateTime`). Test it.

**Verification:** component tests pass; `npm run typecheck` errors remain only in
`completion-history-modal.tsx` / its test (Task 3).

## Task 3: History modal "No date" toggle per entry

**Files:** `src/components/completion-history-modal.tsx` (+ test).

**Steps:**

1. Replace both local sorts (`sortNewestFirst`, `entriesAscending`) with the shared
   comparators from `src/lib/completion-order.ts`.
2. Each entry row gets a "No date" checkbox/switch beside its date input.
   - Dated entry: switch on → saves `completedAt: null` via
     `updateSquareCompletionDate(cardId, square.id, entryId, null)`; the date input is
     disabled and shows empty; the row shows the `NO_DATE_LABEL` text.
   - Undated entry: switch off → saves today's date (`todayDateInputValue()` →
     `dateInputValueToIso`) through the same save path; the input shows today.
   - Saves go through the existing `saveDate` flow (sequence guard, refetch,
     local fallback, `onEntriesChange`, "saved" flash, per-row errors). Generalize
     `saveDate` to accept `string | null` rather than adding a parallel path.
   - The local-fallback branch must apply `completedAt: null` correctly and re-sort
     with the shared comparator.
   - A cleared or half-typed date input still waits for a valid date (no save, no
     error). "No date" is only ever the explicit switch.
   - Draft values for an undated entry start as `""`.
3. Fits at 375px, tap target ≥ 44px tall including label, matches the row's style.
4. Tests: undated entry renders "No date" and its switch is on; turning it off saves
   a date and calls `onEntriesChange`; turning it on for a dated entry saves `null`;
   clearing the date input does not save.

**Verification:** `npm run lint`, `npm run typecheck`, `npx vitest run` (full suite)
all pass, and `npm run build` succeeds.
