# Custom Free Space Implementation Plan

Spec: GitHub issue #124 ("[Card builder] add a custom free space option whose text the user writes and checks off like any square").

**Goal:** an opt-in "Custom free space" on cards with "Free space in the center" on. The center square gets user-written text and is a normal CHECK square (starts not done, checked off like any other, counts toward progress, bingo lines and blackout) instead of the auto-done "Free space".

## Global Constraints

- Work directly on `main` in the existing checkout. **Do not commit** — leave all changes uncommitted in the working tree; the user tests before anything is committed.
- `CardSettings` gains `customFreeSpaceLabel: string | null` — `null` means a standard free space (or no free space at all).
- `Square` (in `src/lib/firestore/cards.ts`) gains an optional `isCustomFreeSpace?: boolean`. The custom center square is stored as `{ id: "free-space", position: freeSpacePosition(gridSize), label: <trimmed text>, kind: "CHECK", goal: 1, isFreeSpace: false, isCustomFreeSpace: true }`.
- The card keeps `hasFreeSpace: true`, so `squareCount` and `assignPositions` still reserve the center slot: the user's regular squares never include the center and the random shuffle never moves it.
- Existing cards (no `isCustomFreeSpace` anywhere, no custom field) must behave exactly as before: missing field = standard free space.
- Custom label limit is 128 characters, the same as square labels (`LABEL_MAX_LENGTH`). Trimmed text must be non-empty.
- Every existing branch that keys on `isFreeSpace` (auto-done, excluded from progress, can't be logged) must keep treating the custom center as a normal square — that comes for free from `isFreeSpace: false`; don't special-case it in progress code.
- Mobile-first; use design tokens from `src/app/globals.css` and components from `src/components/ui`. Keep copy playful and short.
- Before reporting done, run `npm run lint`, `npm run format:check` (fix with `npm run format`), `npm run typecheck`, `npm test`.

## Task 1: Data model, server actions, edit-page wiring, and tests

Files: `src/app/dashboard/cards/_builder/types.ts`, `src/app/dashboard/cards/_builder/square-entry-step.tsx`, `src/lib/firestore/cards.ts`, `src/app/dashboard/cards/new/actions.ts`, `src/app/dashboard/cards/[id]/edit/actions.ts`, `src/app/dashboard/cards/[id]/edit/page.tsx`, `src/app/dashboard/cards/_builder/card-builder.tsx`, `src/app/dashboard/cards/_builder/card-settings-step.tsx` (pass-through only), plus new/updated tests.

1. `types.ts`:
   - Add `customFreeSpaceLabel: string | null` to `CardSettings` with a doc comment (null = standard free space).
   - Move `LABEL_MAX_LENGTH = 128` here as an export; `square-entry-step.tsx` imports it instead of declaring its own. (Server actions must not import from a `"use client"` file.)
   - Add `validateCustomFreeSpaceLabel(label: unknown): string | null` returning an error message or null: must be a string, non-empty after trimming ("Give your custom free space some text."), and trimmed length ≤ `LABEL_MAX_LENGTH` ("Custom free space text is too long."). Shared by both actions.
2. `cards.ts`: add `isCustomFreeSpace?: boolean` to `Square` with a doc comment (the user-written center square on a card with a free space; a regular CHECK square otherwise).
3. `saveCard` (`new/actions.ts`):
   - `settings.customFreeSpaceLabel` must be `null` or a string; otherwise "Invalid custom free space." If non-null while `hasFreeSpace` is false → `{ ok: false, error: "A custom free space needs the free space turned on." }`. If non-null, run `validateCustomFreeSpaceLabel`.
   - When a custom label is set, push the custom center square (shape in Global Constraints) instead of the auto-done "Free space" square. Otherwise unchanged.
4. `updateCard` (`[id]/edit/actions.ts`):
   - Regular squares = `card.squares.filter(s => !s.isFreeSpace && !s.isCustomFreeSpace)` — use this for the length and position checks and the by-position map, so the custom center is never counted among the user's squares and a draft square can't claim its position.
   - If the card has a custom center square: `settings.customFreeSpaceLabel` must pass `validateCustomFreeSpaceLabel`; push `{ ...existingCustom, label: trimmed }` (same `id`, position, kind, goal, so its completions stay attached).
   - If the card has no custom center square and `settings.customFreeSpaceLabel` is non-null → `{ ok: false, error: "Free space can't be changed after a card is created." }`.
   - The standard free-space square is still carried over unchanged.
5. `edit/page.tsx`: `initialSettings.customFreeSpaceLabel` = the custom center square's label, or `null`. `initialSquares` excludes the custom center square as well as the standard free space.
6. `card-builder.tsx`: `DEFAULT_SETTINGS.customFreeSpaceLabel = null`. `card-settings-step.tsx`: for now just carry `defaultValues.customFreeSpaceLabel` through in `onComplete` so typecheck passes (Task 2 adds the UI).
7. Tests (vitest, `// @vitest-environment node`, mock style as in `src/app/dashboard/cards/[id]/play/actions.test.ts`; mock `next/navigation`'s `redirect` to throw or be a spy):
   - New `src/app/dashboard/cards/new/actions.test.ts`: saves a standard free space as before; saves a custom center square with the exact shape above (trimmed label); rejects empty/whitespace label, over-long (129 chars) label, custom label with `hasFreeSpace: false`.
   - New `src/app/dashboard/cards/[id]/edit/actions.test.ts`: on a card with a custom center, updating relabels it and keeps its `id`/position, regular squares validated against non-center positions only; rejects empty and over-long labels; a draft square positioned at the center is rejected; on a standard-free-space card the free space is carried over unchanged and a non-null custom label is rejected.
   - `src/lib/cards/progress.test.ts` and `src/lib/cards/client-progress.test.ts`: a card whose center is a custom square (`isFreeSpace: false`, `isCustomFreeSpace: true`) counts it in the total, it isn't done with 0 completions, and it completes a bingo line / blackout once checked. Read those files to follow their existing helpers.

## Task 2: Builder UI and display

Files: `src/app/dashboard/cards/_builder/card-settings-step.tsx`, `src/app/dashboard/cards/_builder/review-step.tsx`, `src/components/bingo-grid-preview.tsx`, `src/components/bingo-grid.tsx`, and their tests (`review-step.test.tsx`, `bingo-grid.test.tsx`, a new `card-settings-step.test.tsx`).

Depends on Task 1 (`CardSettings.customFreeSpaceLabel`, `LABEL_MAX_LENGTH`, `Square.isCustomFreeSpace`).

1. Settings step:
   - Below the "Free space in the center" row, only while `hasFreeSpace` is on, a **Custom free space** switch (`id="custom-free-space"`, off by default, i.e. on only when `defaultValues.customFreeSpaceLabel !== null`). Visually nest it under the free-space row (e.g. indented / a short helper line like "Make the center your own big goal").
   - While the custom switch is on, a text `Input` (`maxLength={LABEL_MAX_LENGTH}`, labelled "Center square", placeholder "Run a marathon").
   - Next is blocked when custom is on and the trimmed text is empty: inline `role="alert"` error "Write your center square's goal", styled like the card-name error, cleared on typing. Name error and this error can both show at once.
   - `onComplete` sends `customFreeSpaceLabel: hasFreeSpace && customOn ? trimmedText : null`. Keeping the toggle/text state when free space is flipped off and on again is fine; just never send a label when free space is off.
   - Edit mode: the custom switch is `disabled` with a `Tooltip` "Custom free space can't be changed after a card is created" and `aria-describedby="settings-locked-note"`, matching the other locked controls. The locked note reads "Grid size, free space, and custom free space can't be changed after a card is created." The center-square **text input stays editable** in edit mode.
2. Review step:
   - Summary: "Free space on" / "Free space off" becomes "Free space custom" when `settings.customFreeSpaceLabel` is non-null.
   - Preview: when custom, the center preview square is `{ position, label: customFreeSpaceLabel, kind: "CHECK", goal: 1, isCustomFreeSpace: true }` instead of the free-space square. Extend `PreviewSquare` / `ReviewSquare` types accordingly.
3. `BingoGridPreview`: a non-free-space square with `isCustomFreeSpace` renders like a normal square plus a small ⭐ marker (`aria-hidden`) so it reads as the centerpiece. It must not use the accent "free space" fill.
4. `BingoGrid` play view: a square with `isCustomFreeSpace` renders and behaves exactly like a CHECK square (tap to log, done/undone, completion stamp) plus the same small ⭐ marker (`aria-hidden`, positioned so it doesn't cover the label or collide with the top-right completion stamp — e.g. top-left corner, small, `pointer-events-none`). It must not look done when not done. Thumbnail and export image need no change (they already show regular squares); leave them alone.
5. Tests: settings step (custom switch hidden when free space off, appears off by default, text box shows on toggle, Next blocked with error when empty, `onComplete` gets trimmed label / null, edit mode: switch disabled, text editable); review step summary says "Free space custom" and shows the custom text; bingo grid renders the custom center label as an interactive check square (not the "Free space" text).
