# Share a Card Copy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An owner shares a finished card with chosen friends; each friend who accepts gets their own shuffled, independent copy.

**Spec:** GitHub issue #144.

**Architecture:** Invitations live at `profiles/{recipientUid}/cardInvites/{cardId}` (`fromUid`, `createdAt`). A pure helper builds the copy. Sharing and accepting are Firestore transactions; server actions wrap them. The owner shares from the play page and friends answer on the dashboard.

## Global Constraints

- Only the owner shares, only with current friends, and only a published, unarchived card. Accepting needs a real invitation addressed to the signed-in user, and the two must still be friends. All of it is checked on the server, inside the transaction.
- Creating the copy and removing the invitation happen in one transaction, so a double tap can't make two copies.
- The source card is read at accept time, so the friend gets its current version.
- A hidden square's label never reaches the friend: not in the copy, the page, or an action result. Cards handed to a friend go through `redactCardForFriend`.
- Any hidden square (including a hidden custom free space) makes the copy a DRAFT with `layout: "RANDOM"`; otherwise it is a finished card.
- Not copied: completions, dates, notes, photos, archive state, hidden flags. The copy uses `visibleToFriends: true`.
- The free space or custom free space stays in the center. All other squares are shuffled per friend, even when the source layout is `SET`, and the order must differ from the source's.
- Sharing works when `visibleToFriends` is off, and doesn't change that setting.
- UI is mobile-first, uses semantic tokens and existing components, and works by keyboard and screen reader (44px targets on new list rows and buttons).
- Everything is public: professional comments, no issue-process noise in code.
- Follow existing patterns: `getUserCheckingRevocation` in mutations, `{ ok: false, error }` results, `console.error` with the function name, `redirect` outside `try`.

---

### Task 1: Copy helper, invitations data layer and server actions

**Files:**

- Create: `src/lib/cards/shuffle.ts`, `src/lib/cards/copy.ts`, `src/lib/cards/copy.test.ts`
- Create: `src/lib/firestore/card-invites.ts`, `src/lib/firestore/card-invites.test.ts`
- Create: `src/lib/firestore/card-sharing.ts`, `src/lib/firestore/card-sharing.test.ts`
- Create: `src/app/dashboard/cards/[id]/play/share-actions.ts` and `share-actions.test.ts`
- Create: `src/app/dashboard/invite-actions.ts` and `invite-actions.test.ts`
- Modify: `src/app/dashboard/cards/_builder/positions.ts`, `src/lib/firestore/cards.ts` (and its test), `src/lib/firestore/friends.ts` (and its test)

**Produces (used by Task 2):**

```ts
// src/lib/firestore/card-sharing.ts
export interface CardInvite {
  cardId: string;
  cardName: string;
  gridSize: number;
  sender: PublicProfile;
}
export function listCardInvites(uid: string): Promise<CardInvite[]>;

// src/app/dashboard/cards/[id]/play/share-actions.ts
export type ShareFriendsResult =
  { ok: true; friends: PublicProfile[] } | { ok: false; error: string };
export type ShareCardCopyResult = { ok: true } | { ok: false; error: string };
export function loadShareFriends(): Promise<ShareFriendsResult>;
export function shareCardCopy(cardId: string, friendUids: string[]): Promise<ShareCardCopyResult>;

// src/app/dashboard/invite-actions.ts
export type InviteActionResult = { ok: false; error: string } | void;
export function acceptCardInvite(cardId: string): Promise<InviteActionResult>; // redirects on success
export type DeclineInviteResult = { ok: true } | { ok: false; error: string };
export function declineCardInvite(cardId: string): Promise<DeclineInviteResult>;
```

- [ ] **Step 1: Shuffle.** Move `shuffled` out of `positions.ts` into `src/lib/cards/shuffle.ts`, exported and otherwise unchanged; `positions.ts` imports it.

- [ ] **Step 2: Copy helper, test first.** `src/lib/cards/copy.ts`:

```ts
export type CardCopy =
  | { kind: "card"; fields: Omit<CreateCardInput, "ownerId"> }
  | { kind: "draft"; fields: DraftFields };

export function buildCardCopy(
  source: Pick<Card, "name" | "gridSize" | "hasFreeSpace" | "squares">,
): CardCopy;
```

- Split off the center square (`isFreeSpace || isCustomFreeSpace`). Sort the rest by `position`, then shuffle their contents.
- If the shuffled contents read the same as the original (compare label, kind and goal slot by slot, not object identity), rotate them by one. A rotation equals the original only when every square is identical, in which case no order can differ. Do not loop until different.
- A hidden square's contents become `{ label: "", kind: "CHECK", goal: 1 }`. Never read its label into the result. The helper must be safe even when given an unredacted card.
- **card:** put the shuffled contents into the same non-center positions, ascending. Ids are `sq-${index}` in that new order and `free-space` for the center, as in `validateFinishedCard`. Build each square field by field, so `hiddenFromFriends` and `isRedacted` can't be carried over. The center keeps its position, label and `isFreeSpace` / `isCustomFreeSpace`. `layout: "RANDOM"`, `visibleToFriends: true`.
- **draft:** `squares` is the shuffled contents without positions. `customFreeSpaceLabel` is the custom center's label, `""` when it is hidden, and `null` when there is no custom center. `customFreeSpaceHiddenFromFriends: false`, `layout: "RANDOM"`, `visibleToFriends: true`.

Tests cover: same multiset of contents with a different order; `Math.random` mocked so the shuffle returns the original order, for both distinct and partly duplicated labels; all-identical squares terminate; free space and custom free space stay in the center; no free space; COUNTER goals kept; two calls shuffle independently; hidden square gives a draft whose `JSON.stringify` lacks the label; hidden custom center; source not mutated; no hidden or redacted flags.

- [ ] **Step 3: `cards.ts`.** Extract the snapshot mapping in `getCard` into an exported `toCard(doc: DocumentSnapshot): Card | null` and use it there. Give `createCard(input, transaction?)` and `createDraft(ownerId, fields, transaction?)` an optional Firestore `Transaction`: with one, they call `transaction.create(ref, data)` instead of `ref.set(data)`.

- [ ] **Step 4: `card-invites.ts`.** Depends only on `db`, so `cards.ts` and `friends.ts` can both import it without a cycle:

```ts
export function cardInvitesRef(uid: string): CollectionReference;
export function cardInviteRef(uid: string, cardId: string): DocumentReference;
/** Removes a card's pending invitations. Only the owner's friends can hold one. */
export async function deleteInvitesForCard(cardId: string, friendUids: string[]): Promise<void>;
/** Declines: removes one invitation. A missing one is fine. */
export async function deleteCardInvite(uid: string, cardId: string): Promise<void>;
```

`deleteInvitesForCard` deletes in batches of at most 500 and does nothing for an empty list. Avoid importing `FIRESTORE_BATCH_LIMIT` from `cards.ts` if that makes a cycle: move the constant to this module or a small shared one and re-export it from `cards.ts`.

- [ ] **Step 5: Cleanup.**
  - `deleteCard`: before deleting the card doc, read its `ownerId`, then `deleteInvitesForCard(cardId, await listFriendUids(ownerId))`. Skip it when the doc is already gone. The card doc still goes last.
  - `removeFriendship`: one transaction that queries `cardInvites` where `fromUid == otherUid` under `uid`, and the reverse, then deletes those docs and both friend docs.
  - `deleteAccount` needs no new step: `deleteCard` and `removeFriendship` clear what the user sent, and `recursiveDelete` clears what they received. State that in its doc comment.

- [ ] **Step 6: `card-sharing.ts`, test first.**

```ts
export type ShareCardOutcome = "shared" | "card-not-found" | "archived" | "not-friends";
export function shareCard(
  ownerUid: string,
  cardId: string,
  friendUids: string[],
): Promise<ShareCardOutcome>;

export type AcceptInviteOutcome =
  | { status: "created"; cardId: string; isDraft: boolean }
  | { status: "no-invite" }
  | { status: "unavailable" };
export function acceptCardInvite(uid: string, cardId: string): Promise<AcceptInviteOutcome>;
```

- `shareCard`: in one transaction, read the card and every `profiles/{ownerUid}/friends/{friendUid}`. Missing, not the owner's, or a draft gives `card-not-found`; archived gives `archived`; any non-friend gives `not-friends` and writes nothing at all. Otherwise `set` each invitation to `{ fromUid, createdAt }`.
- `acceptCardInvite`: in one transaction, read the invitation (missing: `no-invite`, nothing written), then the card and the `uid` → `fromUid` friend doc. If the card is missing, a draft, archived, or not owned by `fromUid`, or they are no longer friends, delete the invitation and return `unavailable`. Otherwise `buildCardCopy(redactCardForFriend(card))`, create it with `createCard` / `createDraft` in the transaction, and delete the invitation. All reads come before any write.
- `listCardInvites`: newest first. Reads the invitations, and when there are any, their cards, senders' profiles and friend docs. Leaves out any invitation that accepting would call `unavailable`; share that rule as one function. It returns only the `CardInvite` fields, never squares. Export `toPublicProfile` from `friends.ts` for the sender.

- [ ] **Step 7: Actions, test first.** All use `getUserCheckingRevocation`.
  - `loadShareFriends`: `listFriends(user.uid)` mapped to `PublicProfile` fields only.
  - `shareCardCopy`: reject anything that isn't a non-empty array of 1 to 500 valid doc ids (non-empty strings without `/`), and an invalid card id; dedupe. Messages: not found "Card not found."; archived `ARCHIVED_CARD_ERROR`; not friends "You can only share with friends."; none picked "Pick at least one friend."; thrown "Something went wrong sharing your card. Try again."
  - `acceptCardInvite`: `created` redirects to `/dashboard/cards/{id}/play`, or `/draft` for a draft. `unavailable` redirects to `/dashboard?inviteGone=1`. `no-invite` returns "This invitation is no longer available."
  - `declineCardInvite`: deletes only the signed-in user's own invitation, then `revalidatePath("/dashboard")`.

  Tests cover signed out, bad input, each outcome, and a thrown error for each action.

- [ ] **Step 8:** Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`.

### Task 2: Share dialog, dashboard invitations and docs

**Files:**

- Create: `src/app/dashboard/cards/[id]/play/share-card-button.tsx`, `share-card-dialog.tsx`, `share-card-dialog.test.tsx`
- Create: `src/app/dashboard/card-invites.tsx`, `card-invites.test.tsx`
- Modify: `src/app/dashboard/cards/[id]/play/page.tsx`, `src/app/dashboard/page.tsx`
- Modify: `AGENTS.md`, `docs/ARCHITECTURE.md`, `README.md`

**Consumes:** the Task 1 interfaces above.

- [ ] **Step 1: Share button.** An icon button in the play page header, beside Export and Edit and styled like them, with `aria-label={`Share a copy of ${card.name}`}` and a `Tooltip` reading "Share a copy" if `Tooltip` suits a button. Not shown on an archived card. The page passes the card id, name and `hiddenSquareCount` (a number, computed from `hiddenFromFriends`).

- [ ] **Step 2: Share dialog, test first.** `role="dialog"`, `aria-modal`, labelled by its heading "Share a copy". Use `useDialogA11y` and `useExitAnimation`, with the overlay, panel, scroll and button layout of `delete-account-dialog.tsx`.
  - Friends load through `loadShareFriends` when the dialog opens, so playing a card costs no extra reads. Loading shows a status; failure shows the error with "Try again".
  - No friends: a friendly empty state linking to `/dashboard/friends`.
  - Otherwise one line of explanation (each friend gets their own shuffled copy to play), then a `fieldset` with a `legend` and one native checkbox per friend (whole row is the label, at least 44px, `FriendAvatar` and `friendName`).
  - `hiddenSquareCount > 0`: before sending, a visible notice that those squares will be blank and that friends get a draft to fill in. Correct singular and plural.
  - Submit is "Send invitation" / "Send invitations", disabled with nothing picked, `loading` while pending. The dialog can't close while pending. Errors use `role="alert"` and return focus somewhere useful. A thrown action shows a generic error.
  - Success replaces the form with a confirmation that gets focus and a "Done" button.

- [ ] **Step 3: Dashboard invitations, test first.** `CardInvites({ invites })` is a client component the dashboard always renders above the cards, so it can announce the result after the last invitation goes. With invitations: a section headed "Invitations" and one tile each, showing the sender's avatar and name, the card's name and `3×3` / `5×5`, and "Add to my cards" and "No thanks" buttons whose accessible names include the card name. Only the chosen button shows loading; both are disabled while pending. After declining, a `role="status"` line confirms it and takes focus. Errors use `role="alert"`. Let Next's redirect error through with `unstable_rethrow`.
  - The dashboard page loads `listCardInvites` in parallel with the cards. If it fails, log it and show the dashboard without invitations.
  - `?inviteGone=1` shows a notice in the existing `NOTICE_CLASS` style: the card isn't available any more.

- [ ] **Step 4: Docs.** `AGENTS.md` data model: `cardInvites`, and the copy rules in a sentence or two. `docs/ARCHITECTURE.md`: data model entry, an authorization paragraph (sharing a copy, hidden squares, transactions), and the account deletion section (invitations are cleared by the existing steps). `README.md`: one feature bullet.

- [ ] **Step 5:** Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`.
