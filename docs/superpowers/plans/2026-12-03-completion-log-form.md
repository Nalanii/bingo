# Completion Log Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tapping + on a counter square, or tapping an incomplete check square, opens a form that logs a completion with its date, photo and note in one step. The history modal autosaves every edit, so its Save button goes away.

**Architecture:** Pure helpers handle date-input conversion and form validation in `src/lib`. A new server action, `logSquareCompletion`, takes a `FormData` (date, note, optional photo). It creates the completion, uploads the photo, and rolls the completion back if the upload fails. A new `LogCompletionDialog` client component posts to that action. `CompletionHistoryModal` switches to per-field autosave and gains an "Undo completion" button for check squares. `BingoGrid` opens the dialog instead of calling the old toggle and increment actions, which are then deleted.

**Tech Stack:** Next.js 16 App Router (Server Actions), React 19, TypeScript, Tailwind v4, Firebase Admin (Firestore + Storage), Vitest + Testing Library (jsdom), lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-03-completion-log-form-design.md`

## Global Constraints

- Logging today with no extras is exactly two taps: open the form, then **Add**.
- Date defaults to today each time the form opens; future dates are rejected (client `max` attribute and server check: "Completion date can't be in the future.").
- Note limit is `MAX_NOTE_LENGTH` (`src/lib/completion-notes.ts`), measured after trimming. An empty note is stored as no note.
- Photo rules are `isAllowedPhotoType` / `MAX_PHOTO_SIZE_BYTES` / `ALLOWED_PHOTO_TYPES_LABEL` (`src/lib/completion-photos.ts`), with the existing messages: `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.` and `Photo is too large (max ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)}MB).`
- A photo over `MAX_PHOTO_SIZE_BYTES` is shrunk in the browser with `compressPhotoToFit` from `src/lib/compress-photo.ts` (issue #72) before it is sent, using the same messages as the history modal when it can't be shrunk enough. #72 must land first.
- A failed photo upload leaves no completion doc behind.
- The square shows as done only after the server confirms (no optimistic update). Bingo and blackout celebrations behave as today.
- Dialogs follow the existing pattern: `useDialogA11y`, `useExitAnimation`, fade/pop animations, design tokens from `globals.css`, mobile-first.
- Server Actions return `{ ok: true, ... } | { ok: false; error: string }` and never throw to the client. Unknown errors become "Something went wrong. Try again."
- Conventional Commits. Each commit message ends with the plain line `Assisted by Claude.` (no Co-Authored-By trailer). Commit directly on `main`.
- Before finishing: `npm run lint && npm run typecheck && npm test && npm run build` all pass.

## Review Focus

1. **Backdated entry logged after a newer one:** the square's footer date must stay the newest date, not the date just added. Pinned in Task 5 (`keeps the newer footer date when a backdated entry is logged`).
2. **Note typed and the modal closed within the debounce window:** the note must be saved before closing; if that save fails, the modal stays open with the error and the typed text. Pinned in Task 4.
3. **Photo upload fails after the doc was created:** the doc is deleted and the form keeps the user's date, note and photo. Pinned in Task 2 (action) and Task 3 (dialog keeps input).
4. **Picking today's date logs the current time, not midnight**, so several entries logged today keep their order. Pinned in Task 1 (`dateInputValueToCompletedAt`).
5. **A cleared or partial date input in the history modal** (e.g. a user deleting the day) must not trigger a save or an error flash; it waits for a valid date. Pinned in Task 4.

---

### Task 1: Shared date-input helpers and log-form parser

**Files:**

- Create: `src/lib/date-input.ts`
- Create: `src/lib/date-input.test.ts`
- Create: `src/lib/completion-log.ts`
- Create: `src/lib/completion-log.test.ts`
- Modify: `src/components/completion-history-modal.tsx:42-61` (delete the three local helpers, import from `@/lib/date-input`)

**Interfaces:**

- Produces (`src/lib/date-input.ts`):
  - `isoToDateInputValue(iso: string): string`: moved verbatim from the modal.
  - `dateInputValueToIso(value: string): string`: moved verbatim (local midnight).
  - `isValidDateInputValue(value: string): boolean`: moved verbatim.
  - `todayDateInputValue(now?: Date): string`: `YYYY-MM-DD` for `now` (default `new Date()`), local calendar.
  - `dateInputValueToCompletedAt(value: string, now?: Date): string`: returns `now.toISOString()` when `value === todayDateInputValue(now)`, otherwise `dateInputValueToIso(value)`.
- Produces (`src/lib/completion-log.ts`):
  - `type LogCompletionInput = { completedAt: Date; note: string | null; photo: File | null }`
  - `parseLogCompletionForm(formData: FormData, now: Date): { ok: true; value: LogCompletionInput } | { ok: false; error: string }`. Reads fields `completedAt` (ISO string), `note` (string, optional), `photo` (File, optional; a File with `size === 0` counts as no photo).
  - `export const LOG_FORM_FIELDS = { completedAt: "completedAt", note: "note", photo: "photo" } as const`

- [ ] **Step 1: Write the failing tests**

`src/lib/date-input.test.ts`:

```ts
const now = new Date(2026, 11, 3, 15, 30); // Dec 3 2026, 3:30pm local
it("todayDateInputValue uses the local calendar date", () => {
  expect(todayDateInputValue(now)).toBe("2026-12-03");
});
it("dateInputValueToCompletedAt keeps the current time for today", () => {
  expect(dateInputValueToCompletedAt("2026-12-03", now)).toBe(now.toISOString());
});
it("dateInputValueToCompletedAt uses local midnight for a past day", () => {
  expect(dateInputValueToCompletedAt("2026-11-28", now)).toBe(new Date(2026, 10, 28).toISOString());
});
it("isValidDateInputValue rejects empty and partial values", () => {
  expect(isValidDateInputValue("")).toBe(false);
  expect(isValidDateInputValue("2026-12")).toBe(false);
  expect(isValidDateInputValue("2026-12-03")).toBe(true);
});
```

`src/lib/completion-log.test.ts` (build `FormData` per case; `now = new Date("2026-12-03T15:00:00Z")`):

- `accepts a past date with no note or photo` → `ok`, `note === null`, `photo === null`, `completedAt` equals the input.
- `trims the note and stores an empty note as null` → `"  hi  "` → `"hi"`; `"   "` → `null`.
- `rejects a missing or invalid date` → `{ ok: false, error: "Enter a valid date." }`.
- `rejects a future date` → `"2026-12-04T00:00:00Z"` → `"Completion date can't be in the future."`.
- `rejects a note over the limit` → `"a".repeat(MAX_NOTE_LENGTH + 1)` → `Note is too long (max ${MAX_NOTE_LENGTH} characters).`
- `treats an empty file as no photo` → `new File([], "")` → `photo === null`.
- `rejects a wrong-type or oversized photo` → the two Global Constraints messages.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/date-input.test.ts src/lib/completion-log.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement both modules and switch the modal's imports**

Move the three helpers out of `completion-history-modal.tsx` unchanged. The modal's behaviour must not change in this task.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib src/components/completion-history-modal.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/date-input.ts src/lib/date-input.test.ts src/lib/completion-log.ts src/lib/completion-log.test.ts src/components/completion-history-modal.tsx
git commit -m "feat(play): add date-input helpers and log-completion form parser" -m "Assisted by Claude."
```

---

### Task 2: Firestore helpers and the log/undo server actions

**Files:**

- Modify: `src/lib/firestore/completions.ts` (add two functions; nothing removed yet)
- Modify: `src/app/dashboard/cards/[id]/play/actions.ts` (add two actions)
- Create: `src/app/dashboard/cards/[id]/play/actions.test.ts`

**Interfaces:**

- Consumes: `parseLogCompletionForm`, `LogCompletionInput` (Task 1).
- Produces (`completions.ts`):
  - `createCompletion(cardId: string, squareId: string, data: { completedAt: Date; note: string | null }): Promise<string>`: adds the doc (omit `note` when null) and returns its id.
  - `deleteCompletion(cardId: string, completionId: string): Promise<void>`
- Produces (`actions.ts`):
  - `type LogCompletionResult = { ok: true; entry: CompletionHistoryEntry } | { ok: false; error: string }`
  - `logSquareCompletion(cardId: string, squareId: string, formData: FormData): Promise<LogCompletionResult>`
  - `type UndoCompletionResult = { ok: true } | { ok: false; error: string }`
  - `undoSquareCompletion(cardId: string, squareId: string): Promise<UndoCompletionResult>`: CHECK squares only. Deletes the square's completion(s) and any photo, same as the old toggle's delete branch.

`logSquareCompletion` order: `getOwnedSquare` → reject free space ("Free space can't be logged.") → CHECK with `getCompletionCount > 0` → "Already completed."; COUNTER with count `>= goal` → "Goal already reached." → `parseLogCompletionForm(formData, new Date())` → `createCompletion` → if photo: `completionPhotoPath` + `uploadCompletionPhoto` + `updateCompletionPhoto`. If any photo step throws: `deleteCompletion`, best-effort `deleteCompletionPhoto(path)`, return "Couldn't save the photo. Try again." → return `entry` with `photoUrl` from `getCompletionPhotoSignedUrl`.

- [ ] **Step 1: Write the failing tests**

`actions.test.ts` (`// @vitest-environment node`). `vi.mock` `@/lib/auth`, `@/lib/firestore/cards`, `@/lib/firestore/completions`, `@/lib/firebase/storage`. Default mocks: owned card with one CHECK square (`id: "sq-check"`) and one COUNTER square (`id: "sq-count"`, `goal: 3`); `getCompletionCount` → 0; `createCompletion` → `"new-id"`; `getCompletionPhotoSignedUrl` → `"https://signed"`.

- `logs a past completion with a note and returns the entry` → `createCompletion` called with `{ completedAt: <Date>, note: "Done!" }`; result `{ ok: true, entry: { id: "new-id", completedAt: <iso>, note: "Done!" } }`.
- `uploads the photo and returns its signed url` → `uploadCompletionPhoto` and `updateCompletionPhoto(cardId, "new-id", <path>)` called; `entry.photoUrl === "https://signed"`.
- `deletes the new completion when the photo upload fails` → `uploadCompletionPhoto` rejects; `deleteCompletion` called with `(cardId, "new-id")`; result `{ ok: false, error: "Couldn't save the photo. Try again." }`.
- `refuses an already-completed check square` → count 1 → `"Already completed."`; `createCompletion` not called.
- `refuses a counter at its goal` → count 3 → `"Goal already reached."`.
- `refuses a future date without writing anything` → `createCompletion` not called.
- `undo deletes a check square's completion and its photo`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run "src/app/dashboard/cards/[id]/play/actions.test.ts"`
Expected: FAIL (`logSquareCompletion` is not a function)

- [ ] **Step 3: Implement `createCompletion`, `deleteCompletion`, `logSquareCompletion`, `undoSquareCompletion`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/dashboard/cards/[id]/play/actions.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/firestore/completions.ts "src/app/dashboard/cards/[id]/play/actions.ts" "src/app/dashboard/cards/[id]/play/actions.test.ts"
git commit -m "feat(play): add server actions to log and undo a completion" -m "Assisted by Claude."
```

---

### Task 3: `LogCompletionDialog` component

**Files:**

- Create: `src/components/log-completion-dialog.tsx`
- Create: `src/components/log-completion-dialog.test.tsx`

**Interfaces:**

- Consumes: `compressPhotoToFit(file: File, maxBytes: number)` from `src/lib/compress-photo.ts` (#72): compress when the photo is picked, so the thumbnail and the upload use the same file. `logSquareCompletion`, `CompletionHistoryEntry` (Task 2); `todayDateInputValue`, `dateInputValueToCompletedAt`, `isValidDateInputValue` (Task 1); `LOG_FORM_FIELDS` (Task 1); `ConfirmDialog`; `useDialogA11y`; `useExitAnimation`.
- Produces: `LogCompletionDialog({ cardId, square, onClose, onLogged }: { cardId: string; square: Square; onClose: () => void; onLogged: (entry: CompletionHistoryEntry) => void })`

UI, matching the history modal's chrome:

- `role="dialog"`, `aria-label={`Log completion for ${square.label}`}`
- heading "Log it!" with the square label underneath
- date input labelled "Date" (`max` = today)
- "Add photo" button that opens a hidden file input; once picked, a thumbnail (`alt="Selected photo"`, object URL, revoked on change/unmount) plus a "Remove" button
- note textarea labelled "Note" (placeholder "Add a note…", autogrow like the modal, counter at 80% of the limit)
- a primary **Add** button that shows "Adding…" while pending
- errors shown inline (`role="alert"`)

On a successful **Add**, call `onLogged(entry)` then `requestClose(onClose)`. On failure, show the error and keep every field as entered. Closing (✕, Escape, backdrop) with a photo or a non-blank note opens a `ConfirmDialog` ("Discard this entry?", confirm "Discard", cancel "Keep editing", `zIndexClassName="z-[60]"`, `manageFocus={false}`); otherwise it closes immediately.

- [ ] **Step 1: Write the failing tests**

Mock `@/app/dashboard/cards/[id]/play/actions` (`logSquareCompletion: vi.fn()`).

- `defaults the date to today and logs with two taps` → date input value `todayDateInputValue()`; clicking **Add** calls `logSquareCompletion(cardId, square.id, expect.any(FormData))`; the FormData's `completedAt` is within 5s of now; `onLogged` called with the returned entry.
- `sends a past date at local midnight, the note and the photo` → change date to `"2026-11-28"`, pick a 1KB PNG, type a note; FormData has `completedAt === new Date(2026, 10, 28).toISOString()`, `note`, and `photo` as a File.
- `shrinks an oversized photo before sending it` → mock `@/lib/compress-photo` so `compressPhotoToFit` resolves a 1KB JPEG; pick a `MAX_PHOTO_SIZE_BYTES + 1` PNG, click Add → the FormData `photo` is the compressed file.
- `shows the can't-shrink message when compression fails, without calling the action` → `compressPhotoToFit` resolves `null` → shows `/couldn't be shrunk/`; `logSquareCompletion` not called.
- `keeps the user's input when logging fails` → action resolves `{ ok: false, error: "Couldn't save the photo. Try again." }`; error shown; note text, date and thumbnail still present; `onLogged` not called.
- `asks before discarding a typed note` → type a note, click ✕ → "Discard this entry?" shown; `onClose` not called yet.
- `closes immediately when nothing was entered` → ✕ → `onClose` called (use `vi.useFakeTimers` or `waitFor` for the exit animation).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/log-completion-dialog.test.tsx`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `LogCompletionDialog`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/log-completion-dialog.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/log-completion-dialog.tsx src/components/log-completion-dialog.test.tsx
git commit -m "feat(play): add log completion dialog with date, photo and note" -m "Assisted by Claude."
```

---

### Task 4: Autosaving history modal with Undo

**Files:**

- Modify: `src/components/completion-history-modal.tsx`
- Modify: `src/components/completion-history-modal.test.tsx` (replace the Save-button tests; keep the photo tests, minus their `saveButton` assertions)

**Interfaces:**

- Consumes: existing `updateSquareCompletionDate`, `updateSquareCompletionNote`, `getSquareCompletionHistory`; Task 1 date helpers.
- Produces: `CompletionHistoryModal` props gain `onUndo?: () => void`. When given (the grid passes it for CHECK squares only), an "Undo completion" button (destructive text style, bottom of the dialog) opens a `ConfirmDialog`. That dialog keeps today's wording: "Undo completion of **{label}**? This permanently deletes its completion history." with confirm label "Undo". Confirming calls `onUndo()`. The grid closes the modal and performs the undo.
- Produces: `export const NOTE_AUTOSAVE_DELAY_MS = 800` from the modal file.

Behaviour:

- **Date:** on change, if the value is valid and differs from the saved one, call `updateSquareCompletionDate` immediately. On success, refetch history, update `entries`, call `onEntriesChange`, and flash "Saved". On failure, show the date error and keep the draft. Invalid or empty values do nothing.
- **Note:** saves `NOTE_AUTOSAVE_DELAY_MS` after the last keystroke, or immediately on blur, when it differs from the saved note. On success, update that entry's `note` locally and flash "Saved". On failure, show the note error and keep the draft.
- **Saved flash:** reuse the existing `photoSaved` flash for all three kinds; rename it `rowSaved`/`flashRowSaved`.
- **Close:** if a note save is pending (debounce running) or in flight, flush it and close only once it succeeds. On failure, stay open with the error shown.
- **Photo replace keeps #72's in-browser compression** in `handlePhotoFileChange` unchanged. Start from the modal as #72 left it.
- **Removed:** the Save button, `handleSaveAll`, the Ctrl/Cmd+Enter shortcut, the discard confirm, and `dirtyEntries`.

- [ ] **Step 1: Rewrite the tests (failing)**

- `saves a date as soon as a valid one is picked` → change date → `mockUpdateDate` called once with `(cardId, square.id, "entry-1", expect.any(String))`; "Saved" shown; history refetched.
- `does nothing for a cleared date` → change to `""` → `mockUpdateDate` not called, no alert.
- `saves a note on blur` → change note, `fireEvent.blur` → `mockUpdateNote` called with `"Updated note"`; "Saved" shown.
- `saves a note after the typing pause` → fake timers; change note; advance `NOTE_AUTOSAVE_DELAY_MS` → called once.
- `saves a pending note before closing` → change note, click Close immediately → `mockUpdateNote` called, then `onClose` called.
- `stays open with the typed note when the save on close fails` → `mockUpdateNote` resolves `{ ok: false, error: "Bad note." }` → "Bad note." shown, textarea still has the text, `onClose` not called.
- `shows a date error under the date input` → keep the existing sibling assertion, triggered by autosave instead of the Save button.
- `has no Save button` → `queryByRole("button", { name: "Save" })` is null.
- `shows Undo completion only when onUndo is given, and confirms first` → with `onUndo`: click "Undo completion" → confirm "Undo" → `onUndo` called; without it: button absent.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/completion-history-modal.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement autosave, close-flush and Undo**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/completion-history-modal.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/completion-history-modal.tsx src/components/completion-history-modal.test.tsx
git commit -m "feat(play): autosave completion history edits and add undo" -m "Assisted by Claude."
```

---

### Task 5: Wire the grid to the new flow and remove the old actions

**Files:**

- Modify: `src/components/bingo-grid.tsx`
- Create: `src/components/bingo-grid.test.tsx`
- Modify: `src/app/dashboard/cards/[id]/play/actions.ts` (delete `toggleSquareCompletion`, `incrementSquareProgress`, `ToggleCompletionResult`)
- Modify: `src/lib/firestore/completions.ts` (delete `toggleCompletion`, `addCompletion` once nothing imports them)
- Modify: `README.md:36,113-115` (describe the log form: tap a square or + to log it with a date, photo and note; history edits save automatically)

**Interfaces:**

- Consumes: `LogCompletionDialog` (Task 3); `CompletionHistoryModal` with `onUndo` (Task 4); `undoSquareCompletion` (Task 2).
- Produces: `export function newerIso(current: string | undefined, candidate: string): string` in `bingo-grid.tsx`, which returns whichever ISO timestamp is later.

Grid behaviour:

- Incomplete CHECK square tap, or COUNTER **+**, sets `logSquare` and renders `LogCompletionDialog`. `onLogged(entry)`: CHECK adds the square to `completedSquareIds`; COUNTER does `counts[id] + 1`. Both set `latestCompletionDates[id] = newerIso(prev[id], entry.completedAt)`.
- Completed CHECK square tap opens `CompletionHistoryModal` with `onUndo`. `onUndo` closes the modal, marks the square pending, calls `undoSquareCompletion`, removes it from `completedSquareIds` and clears its latest date on success, and shows `error` on failure.
- Delete `squareToUncheck` and its `ConfirmDialog`, and `performToggle`. Update the check button's `aria-label` suffix from "tap to toggle" to "tap to log" or "tap to view" depending on state.
- COUNTER **−** and the history button are unchanged.

- [ ] **Step 1: Write the failing tests**

`bingo-grid.test.tsx` (jsdom). Mock the actions module and `@/components/bingo-celebration` (render null). One CHECK square and one COUNTER square (`goal: 3`) on a 2×2 grid; fill the rest with CHECK squares.

- `newerIso keeps the newer timestamp` → `newerIso("2026-12-03T10:00:00Z", "2026-11-01T00:00:00Z") === "2026-12-03T10:00:00Z"`; `newerIso(undefined, x) === x`.
- `opens the log form when an incomplete check square is tapped, without logging` → dialog "Log completion for …" shown; `logSquareCompletion` not called.
- `marks the square done after the form logs it` → `logSquareCompletion` resolves an entry; click Add → the square's button has `aria-pressed="true"`.
- `counter plus opens the form and counts up only after Add` → count text stays `0/3` until Add resolves, then `1/3`.
- `keeps the newer footer date when a backdated entry is logged` → counter starts with `initialCounts 1` and latest date `2026-12-01`; log an entry dated `2026-11-20` → the history button's accessible name still contains "December 1, 2026".
- `tapping a completed check square opens its history with Undo` → `getSquareCompletionHistory` mocked; dialog "Completion history for …" shows the "Undo completion" button.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/bingo-grid.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement the grid changes, then delete the unused actions and Firestore functions**

Use Grep for `toggleSquareCompletion|incrementSquareProgress|toggleCompletion|addCompletion\b` across `src/` to confirm nothing still imports them before deleting.

- [ ] **Step 4: Run the full check**

Run: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (separately)
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add src/components/bingo-grid.tsx src/components/bingo-grid.test.tsx "src/app/dashboard/cards/[id]/play/actions.ts" src/lib/firestore/completions.ts README.md
git commit -m "feat(play): log completions through the new form" -m "Assisted by Claude."
```
