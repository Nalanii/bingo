# Draft Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Let users save a half-finished card as a draft from any create-mode builder step, list drafts on the dashboard, reopen and keep building them, publish them into normal playable cards, and delete them, while drafts stay private and unplayable server-side.

**Spec:** GitHub issue #126 ("[Card builder] let users save half-finished cards as drafts and publish them later"). Its acceptance criteria are binding.

**Architecture:** A draft is a `cards` document with `status: "DRAFT"`. It stores its settings plus `draftSquares` (entry order, no positions), `customFreeSpaceLabel`, and `squares: []`. A missing `status` means `"ACTIVE"`, so existing cards need no migration. Publishing runs the same validation as `saveCard`, writes positioned `squares`, sets `status: "ACTIVE"` and deletes the draft-only fields. Access helpers refuse drafts everywhere a card is played, exported, logged or shown to friends.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript, Firestore Admin SDK, Vitest + Testing Library, Tailwind v4.

---

## Global Constraints

- Work on `main` directly. No branches, no worktrees.
- **Do not commit, stage, or stash.** Leave every change in the working tree; the controller commits once the user has tested the whole feature. (The commit lines at the end of each task are the intended commit subjects for later.)
- Before reporting a task done run: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (fix formatting with `npm run format`). `npm run build` runs in the final task.
- Firestore access only through the Admin SDK helpers in `src/lib/firestore/`. Mutations only through Server Actions. Always authorize against the current user.
- A missing `status` field means `"ACTIVE"`. Existing cards must behave exactly as before.
- Drafts store squares in entry order with **no positions**. Positions are assigned once, when the user finishes the squares step (the existing `assignPositions` in `src/app/dashboard/cards/_builder/positions.ts`), and persisted on publish.
- A draft needs only a non-empty card name (≤128 chars after trim). Empty square labels are allowed in a draft.
- Drafts are never visible to friends, whatever `visibleToFriends` says, and can't be played, exported, or have completions logged.
- Mobile-first UI using the semantic tokens and `src/components/ui` components. Fun, playful copy.
- Public repo: professional code and comments.

## File Structure

| File                                                                             | Responsibility                                                                                                                                                       |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/firestore/cards.ts`                                                     | `CardStatus`, `status` on `Card`, draft types and `createDraft`/`updateDraft`/`getDraft`/`publishDraft`/`listCardsAndDraftsByOwner`; `listCardsByOwner` skips drafts |
| `src/lib/cards/drafts.ts` (new)                                                  | Pure helpers: `draftProgress`, `firstDraftStep`                                                                                                                      |
| `src/app/dashboard/cards/_builder/validate-card.ts` (new)                        | Shared full-card validation used by `saveCard` and `publishDraft`; draft validation used by `saveDraft`                                                              |
| `src/app/dashboard/cards/new/actions.ts`                                         | `saveCard` uses the shared validator                                                                                                                                 |
| `src/app/dashboard/cards/drafts/actions.ts` (new)                                | Server actions `saveDraft`, `publishDraft`, `deleteDraft`                                                                                                            |
| `src/lib/cards/access.ts`                                                        | Draft-aware access helpers                                                                                                                                           |
| `src/app/dashboard/cards/[id]/play/actions.ts`                                   | `getOwnedSquare` refuses drafts                                                                                                                                      |
| `src/app/dashboard/cards/_builder/*.tsx`                                         | Save draft buttons, draft-aware `CardBuilder`                                                                                                                        |
| `src/app/dashboard/cards/new/page.tsx`                                           | Wires `saveDraft` into the builder                                                                                                                                   |
| `src/app/dashboard/cards/[id]/draft/page.tsx` (new)                              | Reopens a draft in the builder                                                                                                                                       |
| `src/app/dashboard/page.tsx` + `src/app/dashboard/delete-draft-button.tsx` (new) | Drafts section, delete, saved confirmation                                                                                                                           |
| `AGENTS.md`, `docs/ARCHITECTURE.md`                                              | Data model notes                                                                                                                                                     |

---

## Task 1: Data layer for drafts

**Files:**

- Modify: `src/lib/firestore/cards.ts`
- Modify: `src/lib/firestore/cards.test.ts`
- Create: `src/lib/cards/drafts.ts`, `src/lib/cards/drafts.test.ts`
- Modify (type fallout only): any test fixture typed as `Card` that now needs `status: "ACTIVE"` (e.g. `src/lib/cards/access.test.ts`); run `npm run typecheck` to find them.

### Types and functions in `src/lib/firestore/cards.ts`

```ts
export type CardStatus = "DRAFT" | "ACTIVE";

/** A square as the user typed it into a draft: entry order, no grid position yet. */
export interface DraftSquare {
  label: string;
  kind: SquareKind;
  goal: number;
}

// Card gains:
//   /** Missing on cards saved before drafts existed: those are ACTIVE. */
//   status: CardStatus;
// CardSummary does NOT gain status (summaries returned by listCardsByOwner are always ACTIVE).

/** The editable contents of a draft. */
export interface DraftFields {
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  visibleToFriends: boolean;
  /** Center-square text when the custom free space is on (may be ""), else null. */
  customFreeSpaceLabel: string | null;
  squares: DraftSquare[];
}

export interface DraftCard extends DraftFields {
  id: string;
  ownerId: string;
}

export interface DraftSummary extends DraftFields {
  id: string;
}

export interface PublishDraftInput {
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  visibleToFriends: boolean;
}
```

Stored fields: `StoredCardFields` gains optional `status?: CardStatus`, `draftSquares?: DraftSquare[]`, `customFreeSpaceLabel?: string | null`.

- `getCard` sets `status: data.status === "DRAFT" ? "DRAFT" : "ACTIVE"`. A draft doc read through `getCard` has `squares: []` (that's what is stored).
- `createDraft(ownerId: string, fields: DraftFields): Promise<string>` — new doc with `ownerId`, `status: "DRAFT"`, `name`, `gridSize`, `hasFreeSpace`, `layout`, `visibleToFriends`, `customFreeSpaceLabel`, `draftSquares: fields.squares`, `squares: []`, `createdAt`, `updatedAt` (same `Date`). Returns the id.
- `updateDraft(cardId: string, fields: DraftFields): Promise<void>` — `update()` of the same fields (not `ownerId`, `status`, `createdAt`) plus `updatedAt: new Date()`.
- `getDraft(cardId: string): Promise<DraftCard | null>` — null if the doc is missing or its status isn't `"DRAFT"`. Defaults: `draftSquares ?? []`, `customFreeSpaceLabel ?? null`, `visibleToFriends !== false`.
- `publishDraft(cardId: string, input: PublishDraftInput): Promise<void>` — `update()` with `status: "ACTIVE"`, all `PublishDraftInput` fields, `draftSquares: FieldValue.delete()`, `customFreeSpaceLabel: FieldValue.delete()`, `updatedAt: new Date()`. Import `FieldValue` from `firebase-admin/firestore`.
- `listCardsAndDraftsByOwner(ownerId: string): Promise<{ cards: CardSummary[]; drafts: DraftSummary[] }>` — the existing query (`ownerId ==`, `orderBy updatedAt desc`), split in memory by status, both lists keep newest-updated-first order. Firestore `!=` queries skip docs missing the field, so the split must stay in memory.
- `listCardsByOwner(ownerId)` returns `(await listCardsAndDraftsByOwner(ownerId)).cards`, so every existing caller (friends page) skips drafts automatically.
- `deleteCard` is unchanged and works for drafts.

### Pure helpers in `src/lib/cards/drafts.ts`

```ts
import { squareCount } from "@/lib/cards/grid";
import type { DraftFields } from "@/lib/firestore/cards";

/** How many of a draft's squares have a label, out of how many the grid needs. */
export function draftProgress(draft: Pick<DraftFields, "gridSize" | "hasFreeSpace" | "squares">): {
  filled: number;
  total: number;
};
// total = squareCount(gridSize, hasFreeSpace); filled = squares.slice(0, total) with a non-blank trimmed label.

/** The first builder step that still needs work when a draft is reopened. */
export function firstDraftStep(
  draft: Pick<DraftFields, "gridSize" | "hasFreeSpace" | "customFreeSpaceLabel" | "squares">,
): 1 | 2 | 3;
// 1 if hasFreeSpace && customFreeSpaceLabel !== null && !customFreeSpaceLabel.trim()
// 2 if draftProgress(draft).filled < total
// 3 otherwise
```

### Tests

- `cards.test.ts`: extend the hoisted `db` mock (keep the existing `deleteCard` tests passing). Cover: `createDraft` writes `status: "DRAFT"`, `draftSquares`, `squares: []`; `updateDraft` updates draft fields and `updatedAt` only; `getDraft` returns null for a missing doc and for an ACTIVE doc, and fills defaults; `getCard` maps a missing status to `"ACTIVE"` and `"DRAFT"` to `"DRAFT"`; `publishDraft` sets `status: "ACTIVE"`, squares, and deletes `draftSquares`/`customFreeSpaceLabel` (mock `firebase-admin/firestore`'s `FieldValue.delete` to return a sentinel); `listCardsAndDraftsByOwner` splits docs and treats a missing status as a card; `listCardsByOwner` excludes drafts.
- `drafts.test.ts`: `draftProgress` (5×5 with free space, 5 filled → `{ filled: 5, total: 24 }`; blank/whitespace labels don't count; extra squares beyond `total` don't count); `firstDraftStep` for all three outcomes, including a custom free space with `""`.

Intended commit subject: `feat(cards): store draft cards with a status field`

---

## Task 2: Shared validation and draft server actions

**Files:**

- Create: `src/app/dashboard/cards/_builder/validate-card.ts`, `src/app/dashboard/cards/_builder/validate-card.test.ts`
- Modify: `src/app/dashboard/cards/new/actions.ts` (use the shared validator; behavior and error messages unchanged; `new/actions.test.ts` must still pass untouched)
- Create: `src/app/dashboard/cards/drafts/actions.ts`, `src/app/dashboard/cards/drafts/actions.test.ts`
- Modify: `src/lib/cards/access.ts` — add `getOwnedDraft` only (the rest of access changes are Task 3)

### `validate-card.ts` (no `"use server"`; plain module)

```ts
export type ValidatedCard = {
  name: string; // trimmed
  gridSize: CardGridSize;
  hasFreeSpace: boolean;
  layout: CardLayout;
  visibleToFriends: boolean;
  squares: Square[]; // built exactly as saveCard builds them today: sq-<index> ids, trimmed labels, plus the free-space / custom-free-space square at the center
};

/** Full validation of a finished card, shared by saveCard and publishDraft. */
export function validateFinishedCard(
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): { ok: true; card: ValidatedCard } | { ok: false; error: string };
```

Move the body of today's `saveCard` (everything after the auth check up to building `builtSquares`) into this function verbatim, keeping every error message. `saveCard` becomes: auth check → `validateFinishedCard` → `createCard({ ownerId, ...card })` → same try/catch and `redirect("/dashboard")`.

```ts
/** Lighter validation for a draft: only a name is required; empty labels are fine. */
export function validateDraft(
  settings: CardSettings,
  squares: SquareDraft[],
): { ok: true; fields: DraftFields } | { ok: false; error: string };
```

Rules, in order, with these messages:

- invalid grid size → `"Invalid grid size."`
- `hasFreeSpace` not boolean → `"Invalid free space."`
- layout not RANDOM/SET → `"Invalid layout."`
- name not a string or blank after trim → `"Give your card a name."`; trimmed name longer than 128 → `"Card name is too long."`
- `visibleToFriends` not boolean → `"Invalid friend visibility."`
- `customFreeSpaceLabel` not `null` and not a string → `"Invalid custom free space."`; a string while `hasFreeSpace` is false → `"A custom free space needs the free space turned on."`; trimmed length > `LABEL_MAX_LENGTH` → `"Custom free space text is too long."` (empty string allowed)
- `squares` not an array, or longer than `squareCount(gridSize, hasFreeSpace)` → `"Too many squares for this grid."`
- each square: label not a string → `"Invalid square label."`; trimmed label longer than `LABEL_MAX_LENGTH` → `"Square label is too long."`; `validateSquareKindAndGoal` error returned as-is
- output `fields`: trimmed name, trimmed custom label (or null), squares with trimmed labels, `kind` and `goal` as given.

### `drafts/actions.ts` (`"use server"`)

```ts
/** Creates (draftId null) or updates a draft for the current user, then returns to the dashboard. */
export async function saveDraft(
  draftId: string | null,
  settings: CardSettings,
  squares: SquareDraft[],
): Promise<SaveCardResult>;
```

- `draftId === null`: `getUserCheckingRevocation()`; signed out → `{ ok: false, error: "You need to sign in to save a draft." }`. Validate with `validateDraft`; `createDraft(user.uid, fields)`.
- `draftId` given: `getOwnedDraft(draftId)` (failure returned as-is), validate, `updateDraft(draftId, fields)`.
- Write failure → `console.error("saveDraft: failed to save draft", error)` and `{ ok: false, error: "Something went wrong saving your draft. Try again." }`.
- Success → `redirect("/dashboard?draftSaved=1")`.

```ts
/** Publishes a draft: full validation, positions as assigned in the builder, status flips to ACTIVE. */
export async function publishDraft(
  draftId: string,
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): Promise<SaveCardResult>;
```

- `getOwnedDraft(draftId)` → `validateFinishedCard(settings, squares)` → `publishDraft` from `@/lib/firestore/cards` (import it aliased, e.g. `publishDraft as publishDraftDoc`) with the validated card → on failure `console.error("publishDraft: failed to publish draft", error)` and `"Something went wrong publishing your card. Try again."` → success `redirect("/dashboard")`.

```ts
/** Deletes a draft the current user owns. */
export async function deleteDraft(draftId: string): Promise<SaveCardResult>;
```

- `getOwnedDraft(draftId)` → `deleteCard` from `@/lib/firestore/cards` → failure `console.error("deleteDraft: failed to delete draft", error)`, `"Something went wrong deleting your draft. Try again."` → success `redirect("/dashboard")`.

### `getOwnedDraft` in `src/lib/cards/access.ts`

```ts
export type OwnedDraftResult = { ok: true; draft: DraftCard } | { ok: false; error: string };

/** Resolves the current user's draft for a Server Action. A missing draft, someone else's, and a published card all read "Draft not found." */
export async function getOwnedDraft(cardId: string): Promise<OwnedDraftResult>;
```

`Promise.all([getUserCheckingRevocation(), getDraft(cardId)])`; signed out → `"You need to sign in to do that."`; null or other owner → `"Draft not found."`.

### Tests

- `validate-card.test.ts`: `validateDraft` accepts a name-only draft with empty labels and fewer squares than the grid; rejects blank name, too many squares, bad kind, counter goal < 2, too-long label, custom label without free space; keeps `customFreeSpaceLabel: ""`; trims. `validateFinishedCard`: rejects an empty label (`"Every square needs a label."`), wrong count, duplicate/reserved positions; builds the free-space square.
- `drafts/actions.test.ts` (mock `next/navigation`, `@/lib/auth`, `@/lib/cards/access`, `@/lib/firestore/cards` like `new/actions.test.ts` does): `saveDraft` creates for null id with only a name and empty squares, and redirects to `/dashboard?draftSaved=1`; updates an owned draft; refuses a non-owned / non-draft id without writing; refuses signed out; returns validation errors without writing; reports a write failure. `publishDraft` refuses an empty label without writing; refuses wrong square count; publishes valid input with positions as given and `status` handled by the lib call; refuses a non-draft. `deleteDraft` deletes an owned draft and refuses others.

Intended commit subject: `feat(cards): add save, publish and delete actions for drafts`

---

## Task 3: Keep drafts private and unplayable

**Files:**

- Modify: `src/lib/cards/access.ts`, `src/lib/cards/access.test.ts`
- Modify: `src/app/dashboard/cards/[id]/play/actions.ts`, `src/app/dashboard/cards/[id]/play/actions.test.ts`
- Modify: `src/app/dashboard/friends/[uid]/page.tsx` (defensive filter only)

### Changes

- `canViewCard(card: Pick<Card, "ownerId" | "visibleToFriends" | "status">, viewerUid, viewerIsOwnersFriend)`: return `false` first if `card.status === "DRAFT"` (a draft is never shown read-only to anyone, owner included; the owner edits drafts in the builder). Update its doc comment.
- `getOwnedCardOrNotFound(cardId)`: after the ownership check, a draft redirects to `/dashboard/cards/${card.id}/draft`. This covers the play, edit and export-image pages, which all use it.
- New `getOwnedDraftOrNotFound(cardId): Promise<DraftCard>` for the draft page: `Promise.all([getUser(), getDraft(cardId)])`; signed out → `redirect("/")`; if `getDraft` returned null, check `getCard(cardId)`: an ACTIVE card the user owns → `redirect(`/dashboard/cards/${cardId}/play`)`; anything else → `notFound()`. Other owner → `notFound()`.
- `getOwnedCard(cardId)` (used by edit actions and the export-image route): a draft returns `{ ok: false, error: "This card is still a draft." }`.
- `getFriendCardOrNotFound`: keep the owner redirect before `canViewCard` (owner → play → which redirects a draft to the builder); friends hit `canViewCard` → `notFound()`.
- `getFriendCard`: drafts fail via `canViewCard` with the generic `"Card not found."`.
- `play/actions.ts` `getOwnedSquare`: a card with `status === "DRAFT"` returns `{ ok: false, error: "Card not found." }` before looking up the square. Every completion action goes through it.
- `friends/[uid]/page.tsx`: `listCardsByOwner` already skips drafts (Task 1); also filter with `card.visibleToFriends` as today. No other change needed; add a one-line comment that drafts are excluded by `listCardsByOwner`.

### Tests

- `access.test.ts`: add `status: "ACTIVE"` to the fixture; `canViewCard` refuses a draft for a friend and for the owner even when `visibleToFriends` is true; `getFriendCard` returns `"Card not found."` for a friend's draft; `getFriendCardOrNotFound` 404s a friend's draft; `getOwnedCardOrNotFound` redirects the owner's draft to `/dashboard/cards/card-1/draft`; `getOwnedCard` refuses a draft; `getOwnedDraftOrNotFound` returns an owned draft, redirects an owned ACTIVE card to play, 404s another user's draft and a missing id. (Mock `getDraft` alongside `getCard`.)
- `play/actions.test.ts`: logging a completion on a draft returns `"Card not found."` and writes nothing.

Intended commit subject: `feat(cards): keep draft cards private and unplayable`

---

## Task 4: Builder UI — Save draft and reopening drafts

**Files:**

- Modify: `src/app/dashboard/cards/_builder/card-builder.tsx`, `card-settings-step.tsx`, `square-entry-step.tsx`, `review-step.tsx`
- Modify: `src/app/dashboard/cards/_builder/card-settings-step.test.tsx`, `review-step.test.tsx`
- Create: `src/app/dashboard/cards/_builder/square-entry-step.test.tsx` (Save draft behavior only)
- Modify: `src/app/dashboard/cards/new/page.tsx`
- Create: `src/app/dashboard/cards/[id]/draft/page.tsx`

### Step components

Each step gets an optional prop `onSaveDraft`. When it is provided (the builder only provides it in create mode), the step renders a **Save draft** button (`variant="outline"`, label `"Save draft"`, `"Saving…"` while pending, `loading` via `useTransition`) and shows a returned error in a `role="alert"` paragraph. Footer rows must wrap gracefully on a 375px phone (`flex flex-wrap gap-2`, Back on the left, Save draft + Next/Save grouped on the right).

- `CardSettingsStep`: `onSaveDraft?: (settings: CardSettings) => Promise<SaveCardResult>`. Requires only a name (sets the existing `"Give your card a name"` error and stops if blank). Does **not** require the custom free space text. Passes `customFreeSpaceLabel: customActive ? trimmedLabel : null` (so a custom free space with no text yet saves as `""`).
- `SquareEntryStep`: `onSaveDraft?: (squares: SquareDraft[]) => Promise<SaveCardResult>`. No label check. Passes labels trimmed, COUNTER goals clamped to `Math.max(2, goal || 2)`, CHECK goals 1.
- `ReviewStep`: `onSaveDraft?: () => Promise<SaveCardResult>`; new prop `publishing?: boolean` — when true (create mode, opened from a draft) the save button reads `"Publish card"` / `"Publishing…"` instead of `"Save card"` / `"Saving…"`. While either action is pending, all footer buttons are disabled.

### `CardBuilder`

New optional props:

```ts
onSaveDraft?: (settings: CardSettings, squares: SquareDraft[]) => Promise<SaveCardResult>;
/** Reopening a saved draft: its squares in entry order and the step to start on. */
draft?: { squares: SquareDraft[]; step: 1 | 2 | 3; positionedSquares?: PositionedSquareDraft[] };
```

- Initial state from `draft`: `step = draft.step`, `squares = draft.squares`, `positionedSquares = draft.positionedSquares ?? []`. `draft.step === 3` requires `positionedSquares` (computed on the server by the draft page, so SSR and hydration agree).
- Pass each step's `onSaveDraft` only when `mode === "create" && onSaveDraft`:
  - settings step: `(next) => onSaveDraft(next, squares.slice(0, squareCount(next.gridSize, next.hasFreeSpace)))`
  - squares step: `(next) => onSaveDraft(settings, next)`
  - review step: `() => onSaveDraft(settings, toSquareDrafts(positionedSquares))`
- `ReviewStep` gets `publishing={Boolean(draft)}`.
- Grid size and free space stay changeable (create mode). Edit mode is unchanged and never shows Save draft.

### Pages

- `new/page.tsx`: `<CardBuilder mode="create" onSave={saveCard} onSaveDraft={saveDraft.bind(null, null)} />`.
- `[id]/draft/page.tsx` (Server Component): `const draft = await getOwnedDraftOrNotFound(id)`. Build `initialSettings` (`gridSize` via `isValidGridSize` fallback 5, `customFreeSpaceLabel: draft.hasFreeSpace ? draft.customFreeSpaceLabel : null`), `step = firstDraftStep(draft)`, and when step is 3, `positionedSquares = assignPositions(draft.squares.slice(0, total), initialSettings)`. Render the same shell as `new/page.tsx` (sr-only `<h1>Finish {draft.name}</h1>`, back link to `/dashboard`), then `<CardBuilder mode="create" initialSettings={...} draft={{ squares: draft.squares, step, positionedSquares }} onSave={publishDraft.bind(null, draft.id)} onSaveDraft={saveDraft.bind(null, draft.id)} />`. Add a matching `loading.tsx` re-exporting the builder skeleton like `new/loading.tsx` does.

### Tests

- `card-settings-step.test.tsx`: Save draft with a name calls `onSaveDraft` with current settings; with a blank name shows the name error and doesn't call it; with custom free space on and empty text calls it with `customFreeSpaceLabel: ""`; no Save draft button when `onSaveDraft` is absent; an error result is shown.
- `square-entry-step.test.tsx`: Save draft with some empty labels calls `onSaveDraft` (no label error shown).
- `review-step.test.tsx`: Save draft calls `onSaveDraft`; `publishing` shows "Publish card".

Intended commit subject: `feat(cards): save drafts from the card builder and reopen them`

---

## Task 5: Dashboard Drafts section, delete, confirmation, docs

**Files:**

- Modify: `src/app/dashboard/page.tsx`
- Create: `src/app/dashboard/delete-draft-button.tsx`, `src/app/dashboard/delete-draft-button.test.tsx`
- Modify: `src/app/dashboard/loading.tsx` only if needed to keep the skeleton matching
- Modify: `AGENTS.md` (Data model: `Card.status` DRAFT|ACTIVE, missing = ACTIVE; drafts keep `draftSquares` without positions, are private and unplayable), `docs/ARCHITECTURE.md` (short note where cards are described)

### Dashboard

- Accept `searchParams: Promise<{ draftSaved?: string | string[] }>` (see `src/app/page.tsx` for the pattern) and load cards with `listCardsAndDraftsByOwner(user.uid)` in parallel with it. Progress is computed for `cards` only, exactly as today.
- When `draftSaved === "1"`, show a small confirmation above the cards: `role="status"`, playful copy such as "Draft saved! Come back whenever inspiration strikes. ✨" (emoji `aria-hidden`), styled with semantic tokens.
- The empty state ("No cards yet") still shows when there are no playable cards.
- When there are drafts, render a **Drafts** section (`<h2>`, set apart from the playable grid, below it) with a responsive grid (`grid gap-4 sm:grid-cols-2 lg:grid-cols-3`). Each draft card: dashed border, name (`CardTitle`, truncated), meta line `{gridSize}×{gridSize} · {filled} of {total} squares` from `draftProgress`, a primary **Keep building** link to `/dashboard/cards/{id}/draft` (`aria-label={`Keep building ${name}`}`), and the delete button. No progress bar, no thumbnail.

### `DeleteDraftButton` (client)

- Props: `{ draftName: string; onDelete: () => Promise<SaveCardResult> }` (page passes `deleteDraft.bind(null, draft.id)`).
- A small destructive-styled ghost/outline button "Delete" (`aria-label={`Delete ${draftName}`}`, min touch target 44px) that opens `ConfirmDialog` (`src/components/confirm-dialog.tsx`) with message "Delete this draft for good? This can't be undone.", confirm label "Delete draft". Confirm runs `onDelete` in a transition; an error result is shown in `role="alert"`.
- Test: clicking Delete opens the dialog; Cancel closes without calling `onDelete`; confirming calls it; an error result is shown.

### Final checks for this task

Run the full suite: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`.

Intended commit subject: `feat(dashboard): list, open and delete draft cards`
