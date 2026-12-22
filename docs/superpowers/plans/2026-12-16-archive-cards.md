# Archive Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Let an owner archive a published card so it becomes view only (board, progress, badges, completion history and export still work; every write except delete is refused server-side), move archived cards into collapsed **Archived (N)** sections on the dashboard and on a friend's cards page, and let the owner unarchive from the play page.

**Spec:** GitHub issue #128 ("[Cards] let users archive a card as view-only and unarchive it later"). Its Behavior section and acceptance criteria are binding. Read it with `gh issue view 128`.

**Architecture:** `archivedAt: Date | null` on the card doc, separate from `status`. Missing means not archived. A pure `isCardArchived(card)` helper is the one place that decides "archived" (issue #24 will later extend it with a deadline check). Access helpers split into a read-only owner check (export, delete, unarchive, history) and a writable owner check that also refuses archived cards (card edits, archive, every completion write).

**Tech stack:** Next.js 16 App Router, React 19, TypeScript, Firestore Admin SDK, Vitest + Testing Library, Tailwind v4.

---

## Global Constraints

- Work on `main` directly. No branches, no worktrees.
- **Do not commit, stage, or stash.** Leave every change in the working tree; the controller commits once the user has tested the whole feature.
- Before reporting a task done run: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (fix formatting with `npm run format`). `npm run build` runs in the final task.
- Firestore access only through the Admin SDK helpers in `src/lib/firestore/`. Mutations only through Server Actions. Always authorize against the current user.
- A missing `archivedAt` means not archived. Cards saved before this change must behave exactly as before.
- Drafts can't be archived.
- Archiving does not change `visibleToFriends`, and neither archiving nor unarchiving bumps `updatedAt` (so an unarchived card returns to exactly where it was in the active list).
- Server-side enforcement, not just hidden buttons: on an archived card every completion write (log, undo, decrement, date/note/photo edits) and every card edit is refused with the error `"This card is archived."`. Reading completion history, exporting the image, deleting the card and unarchiving stay allowed.
- Copy (verbatim):
  - Archive confirmation message: `Archive this card? It becomes view only. You can unarchive it anytime.`
  - Archive button: `Archive card`; confirm button: `Yes, archive it`.
  - Unarchive button: `Unarchive`. No confirmation.
  - Collapsed section summary: `Archived (N)`.
- Collapsed sections use native `<details>`/`<summary>`, closed by default, keyboard and screen-reader accessible. Not rendered at all when there are no archived cards.
- Mobile-first UI using the semantic tokens in `src/app/globals.css` and `src/components/ui` components. No raw hex. Fun, friendly copy.
- Public repo: professional code and comments.

## File Structure

| File                                                                | Responsibility                                                                                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/lib/firestore/cards.ts`                                        | `archivedAt` on `Card`/`CardSummary`; `archiveCard`/`unarchiveCard` helpers                    |
| `src/lib/cards/archive.ts` (new)                                    | Pure `isCardArchived`, `splitArchivedCards`                                                    |
| `src/lib/cards/access.ts`                                           | `getOwnedCard` (read-only) vs new `getOwnedWritableCard`                                       |
| `src/app/dashboard/cards/[id]/edit/actions.ts`                      | `updateCard` refuses archived; new `archiveCard` action; `deleteCard` still allowed            |
| `src/app/dashboard/cards/[id]/play/actions.ts`                      | `getOwnedSquare` refuses archived for writes; new `unarchiveCard` action                       |
| `src/app/dashboard/cards/[id]/edit/page.tsx`                        | Redirects archived cards to play; renders the archive button next to delete                    |
| `src/app/dashboard/cards/[id]/edit/archive-card-button.tsx` (new)   | Archive button + `ConfirmDialog`                                                               |
| `src/components/confirm-dialog.tsx`                                 | Optional non-destructive confirm styling                                                       |
| `src/app/dashboard/cards/[id]/play/page.tsx`                        | Archived banner, Unarchive button, read-only grid, no edit link                                |
| `src/app/dashboard/cards/[id]/play/unarchive-card-button.tsx` (new) | Unarchive button                                                                               |
| `src/components/archived-section.tsx` (new)                         | Shared collapsed `<details>` section                                                           |
| `src/app/dashboard/page.tsx`                                        | Active cards exclude archived; collapsed Archived section below Drafts                         |
| `src/app/dashboard/friends/[uid]/page.tsx`                          | Ranking excludes archived; collapsed Archived section below the list; all-archived empty state |
| `AGENTS.md`, `docs/ARCHITECTURE.md`                                 | Data model notes                                                                               |

---

## Task 1: Data layer and archive helpers

**Files:**

- Modify: `src/lib/firestore/cards.ts`, `src/lib/firestore/cards.test.ts`
- Create: `src/lib/cards/archive.ts`, `src/lib/cards/archive.test.ts`
- Modify (type fallout only): any test fixture typed as `Card` / `CardSummary` that now needs `archivedAt: null`. Run `npm run typecheck` to find them.

### `src/lib/firestore/cards.ts`

- Add `archivedAt: Date | null` to `Card` and `CardSummary`, with a doc comment: when the owner archived the card; null (or missing on older docs) means not archived.
- Add `archivedAt?: Timestamp | null` to `StoredCardFields` (import `type Timestamp` from `firebase-admin/firestore`, as `src/lib/firestore/completions.ts` does). `toCardSummary` maps it with `data.archivedAt ? data.archivedAt.toDate() : null`.
- Add an error class and two helpers, following the transaction pattern of `writeToOwnedDraft`:

```ts
/** Thrown when an archive/unarchive finds the card missing, a draft, or owned by someone else. */
export class CardNotFoundError extends Error {
  constructor() {
    super("Card not found.");
    this.name = "CardNotFoundError";
  }
}

/** Archives a published card the owner owns: sets archivedAt to now. Already archived: left unchanged. Does not bump updatedAt. */
export async function archiveCard(cardId: string, ownerId: string): Promise<void>;

/** Unarchives a card the owner owns: sets archivedAt back to null. Does not bump updatedAt. */
export async function unarchiveCard(cardId: string, ownerId: string): Promise<void>;
```

Both read and write in one `db.runTransaction`, and throw `CardNotFoundError` when the doc is missing, `ownerId` doesn't match, or `status === "DRAFT"`. `archiveCard` on a card that already has `archivedAt` set does not write (keeps the original archive time).

- `createCard` and `publishDraft` don't need to write `archivedAt` (missing means not archived).
- `listCardsAndDraftsByOwner` / `listCardsByOwner` keep returning archived cards in `cards`; splitting happens in the pages via the pure helper below.

### `src/lib/cards/archive.ts` (new, pure)

```ts
/** Whether a card is archived (view only). The one place this rule lives; #24 will add deadlines here. */
export function isCardArchived(card: Pick<Card, "archivedAt">): boolean;

/**
 * Splits cards into active (input order kept) and archived (most recently
 * archived first).
 */
export function splitArchivedCards<T extends Pick<Card, "archivedAt">>(
  cards: T[],
): { active: T[]; archived: T[] };
```

### Tests

- `cards.test.ts`: `getCard`/list map a stored Timestamp to a `Date`, and a missing `archivedAt` to `null`. `archiveCard` sets `archivedAt` to a Date and does not touch `updatedAt`; leaves an already-archived card unchanged; throws `CardNotFoundError` for missing doc, wrong owner, and a draft. `unarchiveCard` sets `archivedAt: null`, no `updatedAt`; throws for missing/wrong owner/draft. Follow the existing mocking style in that file.
- `archive.test.ts`: `isCardArchived` for null, Date; `splitArchivedCards` keeps active order and sorts archived newest-archived first.

---

## Task 2: Server-side view-only enforcement and archive/unarchive actions

**Files:**

- Modify: `src/lib/cards/access.ts`, `src/lib/cards/access.test.ts`
- Modify: `src/app/dashboard/cards/[id]/edit/actions.ts`, `src/app/dashboard/cards/[id]/edit/actions.test.ts`
- Modify: `src/app/dashboard/cards/[id]/play/actions.ts`, `src/app/dashboard/cards/[id]/play/actions.test.ts`
- Modify: `src/app/dashboard/cards/[id]/edit/page.tsx` (redirect only; the archive button is Task 3)

### Access helpers (`src/lib/cards/access.ts`)

- Keep `getOwnedCard` as the **read-only** owner check (signed in, owns it, not a draft). Update its doc comment: used by the export-image route, `deleteCard`, and `unarchiveCard`; archived cards pass.
- Add `getOwnedWritableCard(cardId): Promise<OwnedCardResult>`: same as `getOwnedCard`, then returns `{ ok: false, error: "This card is archived." }` when `isCardArchived(card)`. Export the error string as a constant, e.g. `ARCHIVED_CARD_ERROR`.
- `canViewCard`, `getOwnedCardOrNotFound`, `getFriendCardOrNotFound`, `getFriendCard` are unchanged (archived cards stay viewable).

### Edit actions

- `updateCard` uses `getOwnedWritableCard`.
- `deleteCard` keeps `getOwnedCard` (delete works on archived cards).
- New `archiveCard(cardId: string): Promise<SaveCardResult>`: resolves with `getOwnedWritableCard` (so drafts get the draft error and an already-archived card gets the archived error), calls the Firestore `archiveCard(cardId, card.ownerId)`; on a thrown error logs `console.error("archiveCard: failed to archive card", error)` and returns `{ ok: false, error: "Something went wrong archiving your card. Try again." }`; on success `redirect("/dashboard")`. Import the Firestore helper under an alias, as the file does for `deleteCardDoc`.

### Play actions

- `getOwnedSquare` gets an explicit access mode instead of passing a user-lookup function: writes (the default) use `getUserCheckingRevocation` and refuse an archived card with `ARCHIVED_CARD_ERROR`; the read mode used by `getSquareCompletionHistory` uses `getUser` and allows archived cards. Every write action (log, undo, decrement, update date, update note, upload photo, remove photo) goes through the write mode.
- New `unarchiveCard(cardId: string): Promise<{ ok: true } | { ok: false; error: string }>` exported from this file: resolves with `getOwnedCard` (read-only check), calls the Firestore `unarchiveCard(cardId, card.ownerId)`; on a thrown error logs and returns `{ ok: false, error: "Something went wrong unarchiving your card. Try again." }`; on success calls `revalidatePath(\`/dashboard/cards/${cardId}/play\`)`and returns`{ ok: true }` (the client button refreshes). Unarchiving a card that isn't archived is a harmless no-op returning ok.

### Edit page redirect

- In `src/app/dashboard/cards/[id]/edit/page.tsx`, after `getOwnedCardOrNotFound`, `redirect(\`/dashboard/cards/${card.id}/play\`)`when`isCardArchived(card)`.

### Tests

- `access.test.ts`: `getOwnedWritableCard` returns the archived error for an archived card and ok for an active one; `getOwnedCard` returns ok for an archived card; existing draft/owner/sign-in cases still hold for both.
- `edit/actions.test.ts`: `updateCard` on an archived card returns the archived error and doesn't write; `deleteCard` on an archived card deletes; `archiveCard` archives an active card and redirects, refuses a draft and an already-archived card, returns the friendly error when the write throws.
- `play/actions.test.ts`: each of the seven write actions returns the archived error on an archived card without writing; `getSquareCompletionHistory` still returns entries on an archived card; `unarchiveCard` unarchives, refuses another user's card, returns the friendly error when the write throws.

---

## Task 3: Archive button on the edit page, archived state and Unarchive on the play page

**Files:**

- Modify: `src/components/confirm-dialog.tsx`, `src/components/confirm-dialog.test.tsx`
- Create: `src/app/dashboard/cards/[id]/edit/archive-card-button.tsx` + test
- Modify: `src/app/dashboard/cards/[id]/edit/page.tsx`
- Create: `src/app/dashboard/cards/[id]/play/unarchive-card-button.tsx` + test
- Modify: `src/app/dashboard/cards/[id]/play/page.tsx`
- Possibly modify: `src/components/bingo-grid.tsx` / `src/components/completion-history-view-modal.tsx` only if needed for the owner's read-only history (see below)

### ConfirmDialog

Add an optional `confirmTone?: "destructive" | "primary"` prop (default `"destructive"`, so every existing caller is unchanged). `"primary"` styles the confirm button with the primary tokens instead of destructive. Add a test for the primary tone.

### Archive button (edit page)

- Client component `ArchiveCardButton({ onArchive }: { onArchive: () => Promise<SaveCardResult> })`. An outline `Button` labelled `Archive card`; clicking opens `ConfirmDialog` with `ariaLabel="Archive card"`, the verbatim message, `confirmLabel="Yes, archive it"`, `confirmTone="primary"`. Confirm runs `onArchive` in a transition; while pending the button shows a loading state; an error result renders in a `role="alert"` paragraph. Focus returns sensibly when the dialog closes (follow what `useDialogA11y` gives you).
- On the edit page, render it beside `DeleteCardButton` (same row on wide screens, wrapping on narrow ones) bound to `archiveCard.bind(null, card.id)`.
- Tests: opens the dialog with the copy, Cancel closes without calling `onArchive`, confirm calls it, error renders as an alert.

### Play page

When `isCardArchived(card)`:

- Show an "Archived" state near the title: a clear banner/badge using muted tokens, e.g. `This card is archived, so it's view only.` with the `UnarchiveCardButton` beside it. Use an `Archive` lucide icon (aria-hidden) for flavor.
- Hide the Edit (pencil) link. Keep the Export link.
- Render `BingoGrid` read-only, the way the friend view does: `readOnly` plus `friendUid={card.ownerId}` so tapping a completed square opens the read-only history (`getFriendSquareCompletionHistory` already allows the owner reading their own card). Check the view-only history modal's copy reads fine for the owner looking at their own card; if it says something friend-specific, adjust it minimally (e.g. an optional prop), with a test.

Active cards render exactly as today.

### Unarchive button (play page)

- Client component `UnarchiveCardButton({ onUnarchive }: { onUnarchive: () => Promise<{ ok: true } | { ok: false; error: string }> })`. A primary `Button` labelled `Unarchive`, no confirmation. Runs in a transition with a loading state; on ok calls `router.refresh()`; on error shows a `role="alert"` message.
- Tests: calls `onUnarchive` on click, refreshes on ok, shows the error on failure.

---

## Task 4: Collapsed Archived sections on the dashboard and friend's cards page

**Files:**

- Create: `src/components/archived-section.tsx` + test
- Modify: `src/app/dashboard/page.tsx`
- Modify: `src/app/dashboard/friends/[uid]/page.tsx`

### `ArchivedSection`

Server-compatible (no `"use client"`) component: `ArchivedSection({ count, children })` renders a `<section aria-labelledby=…>` containing a native `<details>` (closed by default) whose `<summary>` holds the heading text `Archived ({count})`, styled like the Drafts heading but clearly clickable (a chevron icon that rotates when open via `group-open:` or `[details[open]_&]`, visible focus ring, min 44px tap target). Children render inside the details. Test: renders the count, is closed by default, children are inside the `<details>`.

### Dashboard (`src/app/dashboard/page.tsx`)

- `const { active, archived } = splitArchivedCards(cards)`. The main grid and its empty state use `active`. Progress is computed for both lists.
- Empty state copy when `active` is empty but `archived` isn't: something friendly like "Everything's archived. Start a fresh card!" (keep the drafts variant working).
- Below Drafts, when `archived.length > 0`, render `ArchivedSection` with a grid of muted cards (e.g. `opacity-75`, `bg-muted`, no colored accent strip, no hover lift). Each keeps the name, meta line, progress bar and BINGO/BLACKOUT badges, drops the Edit link (the edit page redirects archived cards), and has a **View** button (`variant: "outline"`, `aria-label={\`View ${card.name}\`}`) linking to the play page instead of **Open card**. Avoid duplicating the whole card markup: extract the shared card body into a local component in the page file if that keeps it readable.

### Friend's cards page (`src/app/dashboard/friends/[uid]/page.tsx`)

- After filtering to `visibleToFriends`, split with `splitArchivedCards`. Only `active` cards go through the medal ranking.
- Empty state: if there are no shared cards at all, keep today's copy; if every shared card is archived, say so instead, e.g. `All of {name}'s shared cards are archived — peek at them below.` The archived section still renders.
- Below the ranked list, when `archived.length > 0`, render `ArchivedSection` with an unordered list of muted rows (thumbnail, name, badges, progress, `Peek` link to `/dashboard/friends/${uid}/cards/${card.id}`), no medal or rank number. Progress counts load for archived cards too (one `getCompletionCountsBySquare` per card, in the same `Promise.all` style).

No tests are required for the Server Component pages beyond what exists; the pure split is tested in Task 1 and `ArchivedSection` here.

---

## Task 5: Docs and final verification

**Files:**

- Modify: `AGENTS.md` — the `Card` entry in "Data model" gains `archivedAt` (Date or null; missing = not archived; an archived card is view only: no completion writes or card edits, server-side in `src/lib/cards/access.ts` and the play actions; delete, export and history still work; drafts can't be archived).
- Modify: `docs/ARCHITECTURE.md` — add a `cards/{cardId}.archivedAt` bullet next to the `status` bullet, and mention the read-only vs writable owner checks where card access is described.
- Run the full check: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`.
