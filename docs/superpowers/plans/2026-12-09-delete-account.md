# Delete Account Implementation Plan

**Goal:** Let a signed-in user permanently delete their account and everything
stored for it (GitHub issue #85).

**Spec:** GitHub issue #85, "[Auth] let users delete their account and all of its data".

**Architecture:** A retry-safe `deleteAccount(uid)` data helper removes cards
(through `deleteCard`, so Storage photos go first), friendships (both sides),
friend-code lookups, profile pictures, the profile doc, and finally the
Firebase Auth user. A Server Action gates it on a recent sign-in and a typed
confirmation word, then clears the session cookie. The profile page gets a
"Delete account" section with an accessible confirmation dialog.

**Tech stack:** Next.js 16 App Router, TypeScript, Firebase Admin SDK
(Firestore, Auth, Storage), Vitest + Testing Library, Tailwind v4 tokens.

## Global Constraints

- Data access is Admin-SDK only, in `src/lib/firestore/` (and Storage helpers in `src/lib/firebase/storage.ts`).
- Mutations go through Server Actions; the uid always comes from the verified session (`getUser()`), never from client input.
- Firestore write batches hold at most 500 writes; chunk anything that could exceed that.
- Every deletion step must be safe to run again after a partial failure (deleting what is already gone is not an error).
- Confirmation word is exactly `DELETE`. Recent sign-in window is 5 minutes (`auth_time` within the last 5 * 60 seconds).
- UI is mobile-first and must work on phone and desktop. Use design tokens (`destructive`, `border-border`, `bg-card`, `text-muted-foreground`, `rounded-[var(--radius-…)]`), never raw hex.
- Dialogs use `useDialogA11y` and `useExitAnimation`, matching `src/components/confirm-dialog.tsx`.
- Copy is friendly and playful, but clear about what is permanent.
- Do not commit. Leave all changes uncommitted in the working tree.
- Every touched file must pass `npm run lint`, `npm run typecheck` and `npm test`.

---

### Task 1: Data layer — `deleteAccount` and its helpers

**Files:**

- Modify: `src/lib/firestore/cards.ts` (chunk `deleteCard` batches)
- Create: `src/lib/firestore/cards.test.ts`
- Modify: `src/lib/firestore/friends.ts` (add `listFriendUids`)
- Modify: `src/lib/firebase/storage.ts` (add `deleteAllProfilePhotos`)
- Modify: `src/lib/firebase/storage.test.ts`
- Create: `src/lib/firestore/account.ts`
- Create: `src/lib/firestore/account.test.ts`

**1. `deleteCard` chunking (`cards.ts`).** Today it puts every completion
delete plus the card delete in one batch, which fails past 500 writes. Add a
module constant `FIRESTORE_BATCH_LIMIT = 500` (exported, so `account.ts` can
reuse it). Keep the existing order: delete completion photos first; then
delete the completion docs in batches of at most 500; then delete the card
doc last, in its own final write (a batch or `.delete()`), only after every
completion batch has committed. A rerun after a partial failure must just
finish the job. Update the doc comment.

**2. `listFriendUids(uid): Promise<string[]>` (`friends.ts`).** Returns the
ids of the docs in `profiles/{uid}/friends`. No profile reads and no avatar
signing (unlike `listFriends`).

**3. `deleteAllProfilePhotos(uid): Promise<void>` (`storage.ts`).** Deletes
every object under `profile-photos/{uid}/` with
`bucket.deleteFiles({ prefix: \`profile-photos/${uid}/\` })`. Unlike
`deleteProfilePhotosExcept`, it has no grace window and it **throws** on
failure, so account deletion stops and can be retried. Throw an `Error`(and
touch nothing) for an empty uid or one containing`/`. Tests in
`storage.test.ts`: add `deleteFiles`to the bucket mock; it calls`deleteFiles`with the exact prefix; it rejects when`deleteFiles`rejects; it throws for`""`and`"u1/../u2"`without calling`deleteFiles`.

**4. `src/lib/firestore/account.ts`:**

```ts
export interface AccountDeletionSummary {
  cardCount: number;
  friendCount: number;
}

/** Counts what deleting the account would remove, for the confirmation dialog. */
export async function getAccountDeletionSummary(uid: string): Promise<AccountDeletionSummary>;
```

Use Firestore `count()` aggregations:
`db.collection("cards").where("ownerId", "==", uid).count().get()` and
`db.collection("profiles").doc(uid).collection("friends").count().get()`, run
in parallel.

```ts
/** Permanently deletes a user's account and everything stored for it. Safe to rerun. */
export async function deleteAccount(uid: string): Promise<void>;
```

Throws (and touches nothing) for an empty uid or one containing `/`. Steps,
in this order, each awaited before the next:

1. **Cards:** query `db.collection("cards").where("ownerId", "==", uid).get()`
   (no `orderBy`, so it needs no composite index) and `await deleteCard(id)`
   for each doc, one at a time.
2. **Friendships:** `listFriendUids(uid)`, then `removeFriendship(uid, friendUid)` for each.
3. **Friend-code lookups:** query `db.collection("friendCodes").where("uid", "==", uid).get()`
   and delete every matching doc (batched, ≤500 per batch). Querying by uid,
   not reading `profiles/{uid}.friendCode`, also catches a lookup left behind
   by an earlier partial run that already removed the profile.
4. **Profile pictures:** `deleteAllProfilePhotos(uid)`.
5. **Profile:** `db.recursiveDelete(db.collection("profiles").doc(uid))`, which
   removes the doc and any leftover subcollection docs.
6. **Auth:** `adminAuth.revokeRefreshTokens(uid)`, then `adminAuth.deleteUser(uid)`.
   Treat an error with `code === "auth/user-not-found"` as success for both
   (an earlier run already deleted the user); rethrow anything else.

**Tests (`account.test.ts`, `// @vitest-environment node`)**, mocking
`@/lib/firebase/admin` (`db`, `adminAuth`), `@/lib/firestore/cards`
(`deleteCard`), `@/lib/firestore/friends` (`listFriendUids`,
`removeFriendship`) and `@/lib/firebase/storage` (`deleteAllProfilePhotos`),
in the style of `src/lib/firestore/profiles.test.ts`:

- deletes every card the query returns through `deleteCard`, and the card query filters on `ownerId == uid` (so other users' cards are never touched);
- removes every friendship through `removeFriendship(uid, friendUid)`;
- deletes every `friendCodes` doc whose `uid` matches;
- deletes the profile pictures and recursively deletes `profiles/{uid}`;
- revokes refresh tokens and deletes the Auth user, after all data steps (assert call order);
- treats `auth/user-not-found` from either Auth call as success;
- rethrows any other Auth error;
- stops (does not delete the Auth user) when a data step throws;
- succeeds on a rerun when nothing is left (empty queries, user not found);
- throws for `""` and `"a/b"` without touching `db`;
- `getAccountDeletionSummary` returns both counts.

`cards.test.ts` covers `deleteCard`: photos deleted before any doc; 1,201
completions are deleted across 3 batches of ≤500; the card doc is deleted
only after every completion batch committed; a card with no completions just
deletes the card.

---

### Task 2: Auth and the Server Action

**Files:**

- Modify: `src/lib/auth.ts`
- Create: `src/lib/recent-sign-in.ts`
- Create: `src/lib/recent-sign-in.test.ts`
- Create: `src/lib/account-deletion.ts`
- Create: `src/app/dashboard/profile/account-actions.ts`
- Create: `src/app/dashboard/profile/account-actions.test.ts`

**1. `SessionUser.authTime` (`auth.ts`).** Add `authTime: number`: the session
claims' `auth_time` (seconds since the epoch, when the user last actually
signed in). Also export `SESSION_COOKIE_NAME = "session"` and use it inside
`getUser`. Leave `src/app/api/auth/session/route.ts` and `src/proxy.ts` as they are.

**2. `src/lib/recent-sign-in.ts`** (pure and client-safe, no server imports):

```ts
/** How recently a user must have signed in to do something drastic, like deleting their account. */
export const RECENT_SIGN_IN_MAX_AGE_MS = 5 * 60 * 1000;

/** Whether a sign-in at `authTimeSeconds` (a token's `auth_time`) is recent enough at `nowMs`. */
export function isRecentSignIn(authTimeSeconds: number, nowMs: number): boolean;
```

True when `nowMs - authTimeSeconds * 1000 <= RECENT_SIGN_IN_MAX_AGE_MS`.
Also false for a non-finite `authTimeSeconds`. Tests: exactly 5 minutes ago
→ true; 5 minutes + 1 second → false; just now → true; `NaN` → false.

**3. `src/app/dashboard/profile/account-actions.ts`** (`"use server"`):

A `"use server"` file may only export async functions, so the confirmation
word lives in a new client-safe module, `src/lib/account-deletion.ts`, imported
by both the action and the UI:

```ts
/** What the user must type to confirm deleting their account. */
export const DELETE_CONFIRMATION_WORD = "DELETE";
```

```ts
export type DeleteAccountResult = { ok: true } | { ok: false; needsReauth: boolean; error: string };

export async function deleteAccountAction(confirmation: string): Promise<DeleteAccountResult>;
```

1. `getUser()`; if null → `{ ok: false, needsReauth: false, error: "You need to sign in to do that." }`.
2. If `confirmation.trim() !== DELETE_CONFIRMATION_WORD` → `{ ok: false, needsReauth: false, error: "Type DELETE to confirm." }`, deleting nothing.
3. If `!isRecentSignIn(user.authTime, Date.now())` → `{ ok: false, needsReauth: true, error: "For your safety, sign in again to delete your account." }`, deleting nothing.
4. `await deleteAccount(user.uid)`; on throw, `console.error` it and return `{ ok: false, needsReauth: false, error: "We couldn't finish deleting your account. Try again — anything already removed stays removed." }`, leaving the session cookie alone so the user can retry.
5. Clear the session cookie: `(await cookies()).delete(SESSION_COOKIE_NAME)`.
6. `revalidatePath("/", "layout")` and return `{ ok: true }`.

The action returns instead of calling `redirect()`, so the client can also
sign out of the Firebase client SDK before navigating to `/?deleted=1`.

**Tests (`account-actions.test.ts`, node env)**, mocking `next/cache`,
`next/headers` (`cookies` → `{ delete: vi.fn() }`), `@/lib/auth` (`getUser`,
keeping the real `SESSION_COOKIE_NAME`) and `@/lib/firestore/account`:
signed-out caller refused; wrong or empty confirmation refused without
deleting; `" DELETE "` accepted; stale `authTime` → `needsReauth: true`, no
deletion, cookie kept; fresh sign-in → `deleteAccount` called with the
session uid, cookie `"session"` deleted, `revalidatePath` called, `{ ok: true }`;
`deleteAccount` throwing → friendly error, cookie kept. Use fake timers or a
fixed `Date.now` for the freshness cases.

---

### Task 3: UI — profile page section, confirmation dialog, landing message

**Files:**

- Modify: `src/app/dashboard/profile/page.tsx`
- Create: `src/app/dashboard/profile/delete-account-section.tsx`
- Create: `src/app/dashboard/profile/delete-account-dialog.tsx`
- Create: `src/app/dashboard/profile/delete-account-dialog.test.tsx`
- Modify: `src/app/page.tsx`

The profile page (`/dashboard/profile`) is the entry point: the header's
avatar link already goes there on mobile and desktop.

**1. `page.tsx`.** Load `getAccountDeletionSummary(user.uid)` in parallel with
`getOwnProfile`. Below `<ProfileForm>`, render
`<DeleteAccountSection cardCount friendCount signedInAt={user.authTime} />`.

**2. `delete-account-section.tsx`** (client). A section headed "Delete
account" (`<h2>`, with `aria-labelledby`), set apart from the form (a
`border-t-2 border-border pt-6`-style divider), one short line of copy
("Done with Bingoal? You can delete your account and everything in it."),
and an outline button with destructive colouring, like the "Delete card"
button in `src/app/dashboard/cards/[id]/edit/delete-card-button.tsx`. The
button opens `DeleteAccountDialog`; closing it returns focus to the button
(`useDialogA11y` handles that).

**3. `delete-account-dialog.tsx`** (client). Props:
`{ cardCount: number; friendCount: number; signedInAt: number; onClose: () => void; deleteAccount?: (confirmation: string) => Promise<DeleteAccountResult> }`
(`deleteAccount` defaults to `deleteAccountAction`; the prop lets tests inject it).
Chrome copied from `ConfirmDialog`: overlay + centred panel, `role="alertdialog"`,
`aria-modal="true"`, `aria-labelledby` the heading, `aria-describedby` the
explanation, `useDialogA11y`, `useExitAnimation`, `max-w-md`, `mx-4`, scrollable
if the viewport is short (`max-h-[calc(100dvh-2rem)] overflow-y-auto`).

Two states:

- **Confirm** (default when `isRecentSignIn(signedInAt, Date.now())` at open):
  - Heading "Delete your account?"
  - A list of what goes: "`{n}` card(s), with all their completions, notes and photos";
    "`{m}` friendship(s) — you'll vanish from your friends' lists";
    "Your profile: name, picture and friend code". Pluralize correctly (1 card / 2 cards, 1 friendship / 0 friendships).
  - "This can't be undone." in bold.
  - A labelled text input: label "Type DELETE to confirm" (DELETE in a `<strong>`/`<code>`-ish token style), `autoComplete="off"`, `autoCapitalize="characters"`, `spellCheck={false}`.
  - Buttons: "Cancel" (ghost/outline) and "Delete my account" (`variant="destructive"`), the latter `disabled` until `value.trim() === DELETE_CONFIRMATION_WORD`. Submitting is a `<form onSubmit>` so Enter works once enabled.
  - While pending: the delete button shows `loading` with "Deleting…", Cancel is disabled, and Escape / overlay click do nothing.
  - Error result with `needsReauth: false`: show `error` in a `role="alert"` paragraph; the user can try again.
  - Result with `needsReauth: true`: switch to the re-auth state.
  - Success: `await Promise.allSettled([signOut(auth)])` (from `firebase/auth` and `@/lib/firebase/client`, as in `src/components/sign-out-button.tsx`), then `router.replace("/?deleted=1")` and `router.refresh()`. Keep the dialog in its pending state until navigation.
- **Re-auth** (shown at open when the sign-in is stale, or after the action says so):
  - Heading "Sign in again first"
  - "For your safety, we need a fresh sign-in before deleting your account. Sign in again and you'll come right back here."
  - Buttons: "Cancel" and "Sign in again" (primary). "Sign in again" does what `SignOutButton` does (`signOut(auth)` and `fetch("/api/auth/session", { method: "DELETE" })`, settled), then `router.push("/sign-in?next=%2Fdashboard%2Fprofile")`.

Mobile-first: buttons stack full-width on small screens
(`flex-col-reverse gap-2 sm:flex-row sm:justify-end`), side by side from `sm`.

**Tests (`delete-account-dialog.test.tsx`, `// @vitest-environment jsdom`)**,
mocking `next/navigation` (`useRouter`), `firebase/auth` (`signOut`) and
`@/lib/firebase/client` (`auth: {}`), passing a mock `deleteAccount` prop and
`signedInAt` = now (seconds) for the confirm state:

- shows the counts with correct plurals (e.g. 1 card + 2 friendships; 3 cards + 0 friendships);
- the delete button is disabled until `DELETE` is typed (and stays disabled for `delete` or `DELET`);
- confirming calls `deleteAccount("DELETE")`, then signs out and replaces the route with `/?deleted=1`;
- an error result shows the message in an alert and keeps the dialog open;
- a `needsReauth` result switches to the "Sign in again first" state;
- a stale `signedInAt` (10 minutes ago) opens straight in the re-auth state, and "Sign in again" signs out and pushes `/sign-in?next=%2Fdashboard%2Fprofile`;
- Cancel calls `onClose` (after the exit animation; use fake timers like `confirm-dialog.test.tsx`).

**4. Landing message (`src/app/page.tsx`).** Accept
`searchParams: Promise<{ deleted?: string | string[] }>`. When `deleted === "1"`
and there is no user, render a `role="status"` banner above the hero content:
"Your account has been deleted. Thanks for playing — you're always welcome back. 👋"
(emoji `aria-hidden`), styled with tokens as a rounded bordered pill/card
in the page's playful style.

---

### Task 4: Docs

**Files:**

- Modify: `docs/ARCHITECTURE.md`

Add a short "Account deletion" part (near the Auth flow / Data model sections):
where it lives (profile page → dialog → `deleteAccountAction` → `deleteAccount`),
the order of steps and why (photos before docs, Auth user last so a failed run
can be retried while still signed in), the 5-minute recent-sign-in rule
and the re-auth flow, and that signing in again with the same Google account
afterwards creates a new Firebase uid and so a brand-new empty account.
Also update the Auth-flow paragraph that says the same Google account reaches
the same uid, noting the exception after deletion.
