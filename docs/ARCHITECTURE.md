# Architecture

A short guide to how Bingoal fits together.

## Overview

```
Browser ──► Next.js (App Router, on Vercel)
              │  Server Components render + Server Actions/Route Handlers mutate
              ├──► Firebase Auth  (Google OAuth or email link, session cookie in an HTTP-only cookie)
              └──► Firebase Admin SDK ──► Firestore (server-only, no client reads/writes)
```

- **Next.js** renders everything. Public marketing lives at `/`; the signed-in
  app lives under `/dashboard`.
- **Firebase Auth** handles Google and email-link sign-in. The client SDK
  signs the user in, then a session cookie is minted server-side. Every
  dashboard page and Server Action verifies it with the Admin SDK (see
  `src/lib/auth.ts`); `src/proxy.ts` (Node.js runtime — Next.js's post-16 name
  for what used to be `middleware.ts`) only checks that it exists.
- **Firestore, via the Admin SDK, is the only way we touch the database** —
  there is no client-side Firestore SDK usage anywhere in the app.
- **`GET /api/health`** (`src/app/api/health/route.ts`) is the health check
  used by the smoke workflow and uptime monitoring. It imports the Admin SDK
  module on purpose, so an SDK load failure makes it return 500, and it makes
  no Firestore reads.

## Auth flow

1. The landing page and `/sign-in` both render `SignInOptions`, which offers
   two paths:
   - **Google:** the user clicks **Continue with Google** (`GoogleSignInButton`,
     a client component), which calls `signInWithPopup` with the Firebase JS
     SDK. (`signInWithRedirect` was tried first but dropped — its completion
     relies on cross-origin storage access to the `authDomain`, which modern
     browsers' third-party storage partitioning frequently blocks, silently
     failing sign-in with no error. Popup avoids that failure mode entirely.)
   - **Email link:** the user enters their email (`EmailLinkSignInForm`), which
     calls `sendSignInLinkToEmail` with `handleCodeInApp: true` and a continue
     URL of `<origin>/sign-in/finish` (plus an optional `next` path), and
     remembers the address in `localStorage`. Opening the emailed link lands on
     `/sign-in/finish` (`EmailLinkFinish`), which calls `signInWithEmailLink`.
     If the link is opened on a different device or browser, there is no
     remembered address, so the user is asked to confirm their email first.
2. On success, either path hands the user to `establishServerSession`
   (`src/lib/firebase/session-client.ts`), which gets the Firebase ID token and
   POSTs it to `/api/auth/session`.
3. That route handler verifies the ID token with the Admin SDK. The
   `profiles/{uid}` doc is the Bingoal account, and signing in and creating an
   account use the same buttons, so the route first checks it exists. If it
   doesn't and the body lacks `createAccount: true`, the route writes nothing,
   sets no cookie and answers `{ needsAccount: true, email }`. Both sign-in
   paths then show `ConfirmNewAccount`, which names the email and asks before
   anything is made: **Create my account** POSTs again with
   `createAccount: true`; **Cancel** deletes the Firebase Auth user the
   sign-in just created (`user.delete()`, allowed because the sign-in is
   fresh; a failure is logged and the user is still signed out), signs the
   client SDK out, and returns to `/sign-in` keeping `next`. Checking the
   profile doc rather than Firebase's `isNewUser` also catches someone who
   reached the prompt before, left, and came back. Otherwise the route mints an
   HTTP-only session cookie and **upserts** a `profiles/{uid}` Firestore doc
   (in a transaction, so it can't race a profile edit). Email always
   refreshes; the provider's name and picture refresh only until the user has
   edited that field on their profile (`nameEdited` / `avatarEdited`), after
   which sign-in leaves it alone. The route is provider-agnostic. Firebase's default "one account per email
   address" setting means signing in by link with the email of an existing
   Google account reaches the same `uid`, so the same profile and cards. The
   exception is after [account deletion](#account-deletion): the old `uid` is
   gone, so signing in again with the same Google account or email mints a new
   `uid` and a brand-new, empty account.
4. `src/proxy.ts` gives `/dashboard/*` an optimistic check: no session cookie
   → redirect to `/?signin=1`, with a `next` link back to deeper paths. It
   doesn't verify the cookie and must not import the Admin SDK: on Vercel the
   proxy runs as its own function, where Turbopack's external `firebase-admin`
   module fails to load, and a throwing proxy makes every route a 500. The real
   check is in each page (`getUser()`, or the card access helpers in
   `src/lib/cards/access.ts`), which redirects to `/` when the cookie is
   missing, invalid or expired.
5. Sign out calls Firebase's client `signOut()` and sends a `DELETE` to
   `/api/auth/session`, which clears the cookie and revokes refresh tokens.

## Account deletion

Users can permanently delete their account from the bottom of
`/dashboard/profile`. The flow is `DeleteAccountSection` →
`DeleteAccountDialog` (shows the card and friendship counts from
`getAccountDeletionSummary`, or "All your cards" / "All your friendships" if
that query fails — the profile page logs the error rather than failing; the
user must type `DELETE`) → `deleteAccountAction` (`account-actions.ts`) →
`deleteAccount` (`src/lib/firestore/account.ts`).

- **Order of steps.** `deleteAccount` awaits each step before the next: the
  user's cards (each via `deleteCard`, which first deletes the card's whole
  `completion-photos/{cardId}/` folder from Storage — including any file no
  completion references any more — then the completions in batches of 500,
  then the card doc), `friendCodes` lookups (found by `uid`), friendships
  (both sides), profile pictures (`deleteAllProfilePhotos`), the
  `profiles/{uid}` doc, and finally the Firebase Auth user. Files go before the
  docs that reference them so nothing is orphaned; the friend-code lookups go
  before the friendships so nobody can add the user as a friend mid-deletion;
  and the Auth user goes last so a failed run leaves the user able to retry.
  Every step is safe to rerun, and a missing Auth user counts as success.
- **Card invitations** need no step of their own. `deleteCard` removes a card's
  pending invitations, removing a friendship removes the ones between the two
  users, and deleting the `profiles/{uid}` doc recursively removes the ones the
  user received.
- **Recent sign-in.** The action refuses unless the session's `auth_time`
  (`authTime` on `getUser()`) is within 5 minutes (`isRecentSignIn`). The dialog
  checks the same rule on open — against the server's clock, using the offset
  between the device clock and the `serverNow` the profile page renders, so a
  device clock that runs fast doesn't lock the user out — and, when the
  sign-in is stale, shows "Sign in again" instead: it signs out (client SDK and
  `DELETE /api/auth/session`) and sends the user to
  `/sign-in?next=/dashboard/profile`, so they land back on the profile page
  with a fresh sign-in. A signed-out caller (e.g. a retry after a run that
  revoked the session but failed before deleting the Auth user) is also asked
  to sign in again.
- **After deletion.** The action clears the session cookie, revalidates the
  layout and redirects to `/?deleted=1`. The dialog runs the action in a
  transition and passes Next's redirect error on with `unstable_rethrow`, so
  Next performs the navigation. The landing page shows a goodbye banner to
  signed-out visitors there and renders `SignOutOnMount`, which signs the
  Firebase client SDK out.

## Data model

- **`profiles/{uid}`** — one per user; `uid` mirrors the Firebase Auth user id.
  `email`, `displayName` and `avatarUrl` (the provider's picture URL) come
  from sign-in; the user can change their name and picture on the profile
  settings screen (`/dashboard/profile`). Edits add:
  - `avatarPath` — Storage path of an uploaded picture
    (`profile-photos/{uid}/…`). When set it wins over `avatarUrl`; the
    picture shown is `avatarPath` (as a signed URL), else `avatarUrl`, else
    the initial avatar.
  - `nameEdited` / `avatarEdited` — set once the user saves (or clears) that
    field, so sign-in stops overwriting it. Missing means `false`.
- **`cards/{cardId}`** — `name`, `gridSize` (3 or 5), `hasFreeSpace`, `layout`
  (RANDOM|SET), and an embedded `squares` array (`id`, `position`, `label`,
  `kind`, `goal`, `isFreeSpace`, and optionally `isCustomFreeSpace` and
  `hiddenFromFriends`, the latter stored only when true).
- **`cards/{cardId}/completions/{completionId}`** — an append-only log of
  completion steps per square, each with an editable `completedAt`.
- **`cards/{cardId}.visibleToFriends`** — whether the owner's friends may
  view the card read-only. A missing field (cards saved before the setting
  existed) counts as visible.
- **`cards/{cardId}.status`** — `DRAFT` or `ACTIVE`; a missing field counts as
  `ACTIVE`. A draft stores its in-progress squares as `draftSquares` (no
  positions, so they can be partly filled) and leaves `squares` empty. It also
  stores `customFreeSpaceLabel` (a string, `""` while the custom free space is
  on with no text yet, else null) and `customFreeSpaceHiddenFromFriends` (that
  square's hide flag). Drafts
  are private to the owner and unplayable: the card access helpers in
  `src/lib/cards/access.ts` refuse them for friends, play, export and
  completions. Finishing a draft assigns positions and flips it to `ACTIVE`.
- **`cards/{cardId}.archivedAt`** — when the owner archived the card; null or
  missing means not archived. An archived card is view only: `isCardArchived`
  (`src/lib/cards/archive.ts`) is the single rule. `src/lib/cards/access.ts`
  has two owner checks: `getOwnedCard` is read-only (export-image route,
  delete, unarchive) and `getOwnedWritableCard` also refuses archived cards
  with "This card is archived." (card edits, archive). The play actions'
  `getOwnedSquare` refuses archived cards for every completion write; history
  reads stay allowed. Neither archiving nor unarchiving bumps `updatedAt`, so
  an unarchived card returns to its old spot in the active list. Friends still
  see archived cards per `visibleToFriends`; drafts can't be archived, and the
  edit page redirects archived cards to play, where the owner can unarchive or
  delete them.
- **`profiles/{uid}.friendCode`** + **`friendCodes/{code}`** (`uid`,
  `createdAt`) — each user's 8-character friend code, minted lazily the
  first time they open Friends. The lookup doc is created in the same
  transaction that checks it's free, so codes are unique.
- **`profiles/{uid}/friends/{friendUid}`** (`since`) — friendships, NYT
  Games-style: adding someone's code is instantly mutual (no pending
  request), so both sides' docs are written together and removed together.
- **`profiles/{uid}/cardInvites/{cardId}`** (`fromUid`, `createdAt`) — a
  pending offer of a copy of `fromUid`'s card, waiting on the recipient's
  dashboard. Keyed by card, so sharing a card again replaces the invitation.
  It is removed when accepted or declined, when the card is deleted, when the
  two stop being friends, and when an accept is refused because the card is no
  longer available. Archiving the source only hides a pending invitation; it
  shows again if the card is unarchived.

### Key design choices

- **`goal` unifies both square types.** A CHECK square is just a COUNTER with a
  goal of 1. UI differs; storage doesn't. This keeps completion logic simple:
  `isComplete = isFreeSpace || completions.length >= goal`.
- **Completions are a log, not a counter.** Storing each step (rather than an
  integer) gives us free history, editable dates, and lets each step carry
  its own note and optional photo.
- **Completion photos live in Firebase Storage**, referenced from Firestore
  by a `photoPath` field (never a public URL). `storage.rules` denies all
  direct client access, same as `firestore.rules` — every read goes through
  a Server Action that mints a short-lived signed URL, and every
  upload/delete goes through the Admin SDK (`src/lib/firebase/storage.ts`).
  Uploads are re-encoded on the server to WebP (orientation applied,
  EXIF/GPS stripped, long edge capped at 2048px, animated GIFs keep their
  first frame).
- **Profile pictures live under `profile-photos/{uid}/`** with the same rules.
  Uploads are re-encoded on the server to a 512×512 WebP (orientation
  applied, EXIF/GPS stripped) and served through signed URLs that stay the
  same for a UTC day so browsers can cache them. Replacing or removing a
  picture deletes the user's older files under that prefix.
- **Squares are embedded in the card doc.** The grid shape is fixed at
  creation and small (max 25 squares), so embedding gets the whole board in
  one read instead of a subcollection fetch.
- **Layout is fixed at creation.** For RANDOM cards we shuffle once and persist
  each square's `position`, so a card looks the same every visit and BINGO
  lines stay meaningful.

## BINGO detection

Given a card of size `N`, build an `N×N` grid from the embedded `squares`
array by `position`. A cell counts if it's the free space or `completions >=
goal` (completions fetched from the card's `completions` subcollection,
grouped by `squareId`). A BINGO is any fully counted row, column, or
main/anti diagonal. This is where celebration animations will hook in.

## Authorization

Every read/write goes through the Admin SDK, scoped to the authenticated
user's `uid` via `getUser()`. Firestore security rules deny all direct client
access as defense-in-depth (the Admin SDK bypasses rules; see
`firestore.rules`).

There are two exceptions to "owner only". The first is the read-only friend
view (`/dashboard/friends/[uid]/cards/[cardId]`): `canViewCard` in
`src/lib/cards/access.ts` allows it only when the viewer is the owner's
friend and the card is visible to friends; anything else 404s. The second is
accepting an invitation, which copies the owner's card into the friend's
account, even when the card isn't visible to friends (see the sharing
paragraph below). Every mutation of the owner's card (logging, undo, edits)
and the image export stay owner-only.

Owners can also hide individual squares from friends. Redaction happens once, at
the access boundary: `redactCardForFriend` (also in `access.ts`) blanks each
hidden square's label and marks it `isRedacted`, and every path that hands a
card to a friend goes through it, including the friend's card list. A friend
can't read a redacted square's history, and its completion date is left out of
the board. Done state, counter progress, BINGO and blackout still count it.

Sharing a copy is checked on the server, inside a transaction, at both ends
(`src/lib/firestore/card-sharing.ts`). Only the owner can share, only a
finished, unarchived card, and only with current friends; if one recipient
isn't a friend, nothing is written. Accepting needs an invitation addressed to
the signed-in user, a card that is still shareable and owned by the sender, and
a friendship that still exists. The copy is made from the card as it is then,
and creating it and removing the invitation happen in the same transaction, so
a double tap can't make two copies. It goes through `redactCardForFriend`
first, so a hidden square's label never reaches the friend: that square is
blank, and the copy is a draft for them to fill in. Completions, dates, notes,
photos, archive state and hidden flags are not copied. `visibleToFriends`
doesn't affect sharing and isn't changed by it.

Archived cards are view only even for their owner, enforced server-side
rather than by hidden buttons: every completion write (log, undo, decrement,
date/note/photo edits) and every card edit is refused with "This card is
archived." Reading completion history, exporting the image, deleting the card
and unarchiving stay allowed.

## Unsaved changes

`UnsavedChangesProvider`, in the root layout, keeps the set of forms that are
dirty right now. A form joins it with `useUnsavedChanges(isDirty)`; exits
(`GuardedLink`, Sign out, the card builder) ask before leaving. While the set is
non-empty it also blocks `beforeunload`, so a refresh or a closed tab gets the
browser's own prompt. A clean or just-saved form leaves without one, and a
failed save stays guarded.

- **What's guarded:** the card builder, the profile name, the log completion
  dialog (a note or photo; a date alone is one tap to redo) and the notes in
  the completion history modal, until the server has accepted them.
- **Not guarded:** the add-friend form, on purpose. A half-typed 8-character
  code is quicker to retype than a prompt is to dismiss. Archiving a card keeps
  its own confirm, which mentions unsaved edits when there are some, and "Sign in
  again" in the delete-account dialog doesn't ask.
- **Browser back and forward:** only the card builder asks. A `popstate` can't
  be cancelled, so when one would leave a dirty builder, the builder stops
  Next.js from seeing it, pushes its own history entry back and asks; Discard
  takes the guard off and goes back again. Moving between its steps never asks.
  Browsers run `popstate` listeners in the order they were added, so
  `src/instrumentation-client.ts` adds ours before Next.js starts
  (`src/lib/leave-popstate.ts`).

## Environments

`.env.example` documents all variables. `NEXT_PUBLIC_FIREBASE_*` config the
client SDK; `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` /
`FIREBASE_PRIVATE_KEY` are the Admin SDK service-account credentials used
server-side only.
