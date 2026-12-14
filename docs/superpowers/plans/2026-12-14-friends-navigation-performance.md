# Friends navigation performance (GitHub issue #107)

**Spec:** GitHub issue #107 ("page navigation is slow, especially friends' cards and completion history"). Run `gh issue view 107` for the full text.

## Global Constraints

- Read `AGENTS.md` before changing anything. Mobile-first; use the design tokens in `src/app/globals.css`; Server Components by default.
- **Do not commit, and do not stage.** Leave every change in the working tree. The controller stages each task after review; the user commits after testing.
- Access rules must not change: a non-friend, a hidden card (`visibleToFriends: false`), a missing card and a card not owned by the URL's uid still 404 on pages, and still get the same generic `"Card not found."` error from Server Actions.
- Before reporting done, run and pass: `npm run lint`, `npm run format:check` (run `npx prettier --write <files>` on files you touched if it fails), `npm run typecheck`, `npm test`.
- Next.js is 16.5.1. Its own docs ship in `node_modules/next/dist/docs/` — read the relevant page before using a caching API. `revalidateTag(tag)` with one argument is deprecated in 16; in Server Actions use `updateTag(tag)` from `next/cache`.
- Keep comments in the house style: short doc comments that say why.

## Task 1: Revocation check only where it matters

`getUser` in `src/lib/auth.ts` calls `adminAuth.verifySessionCookie(cookie, true)`; the `true` (checkRevoked) makes a network round trip to Firebase Auth on every page render and every Server Action.

Ruling: page renders and read-only Server Actions use the cheap local verify (`verifySessionCookie(cookie)` with no second argument, which checks signature and expiry against cached public keys). Every Server Action that **writes** keeps the revocation check.

1. In `src/lib/auth.ts`:
   - `getUser` (still wrapped in React `cache()`) verifies without the revocation check.
   - Add `getUserCheckingRevocation` (also `cache()`-wrapped, same `SessionUser | null` return, same error logging) that calls `verifySessionCookie(cookie, true)`. Share the cookie-reading/claims-mapping code between the two rather than duplicating it.
   - Write a doc comment on the module or on the two functions that records the decision: page renders and reads use the local verify (same strength as `src/proxy.ts`), so a revoked-but-unexpired session cookie can still read pages until it expires; every write (Server Actions that create, change or delete data, including account deletion, profile changes, and adding/removing friends) uses `getUserCheckingRevocation`, so a revoked session can't change anything. Sign-out (`DELETE /api/auth/session`) both clears the cookie and revokes tokens.
2. Switch writes to `getUserCheckingRevocation`:
   - `getOwnedCard` in `src/lib/cards/access.ts` (used by the play/edit Server Actions).
   - `src/app/dashboard/cards/new/actions.ts`, `src/app/dashboard/friends/actions.ts`, `src/app/dashboard/profile/actions.ts`, `src/app/dashboard/profile/account-actions.ts`.
   - Check `src/app/dashboard/cards/[id]/edit/actions.ts` and `src/app/dashboard/cards/[id]/play/actions.ts`: any write that calls `getUser` directly switches too.
   - `getOwnedCardOrNotFound`, `getFriendCardOrNotFound`, `getFriendCard` and every page keep `getUser`.
3. Update the two now-stale comments in `src/app/dashboard/page.tsx` and `src/app/dashboard/cards/new/page.tsx` ("the proxy's revocation check is weaker than getUser()'s"): the redirect is still a sensible guard, reword the reason (e.g. the proxy only gates `/dashboard` paths by cookie validity; this keeps the page safe if reached another way).
4. Update test mocks of `@/lib/auth` that the switched modules use so tests still pass, and add tests in a new `src/lib/auth.test.ts` (mock `next/headers` `cookies` and `@/lib/firebase/admin`) that assert: `getUser` calls `verifySessionCookie(cookie)` with no `true`; `getUserCheckingRevocation` calls it with `true`; both return null with no cookie and on a thrown verify. React `cache()` outside a request just calls through, so it is fine in tests.

## Task 2: Stable completion-photo URLs

In `src/lib/firebase/storage.ts`, `getCompletionPhotoSignedUrl` signs with `Date.now() + SIGNED_URL_TTL_MS`, so every request yields a new URL and browsers can't cache photos. Profile photos already avoid this with `profilePhotoUrlExpiry`.

1. Rename `profilePhotoUrlExpiry` to `dailySignedUrlExpiry` (keep its doc comment accurate for both uses) and update its callers and tests.
2. `getCompletionPhotoSignedUrl` signs with `dailySignedUrlExpiry(Date.now())`, so every request on the same UTC day returns the same URL. Update its doc comment and the stale comment on `SIGNED_URL_TTL_MS`.
3. Newly uploaded completion photos get the same `Cache-Control` as profile photos: rename `PROFILE_PHOTO_CACHE_CONTROL` to a shared name (e.g. `SIGNED_PHOTO_CACHE_CONTROL`) and pass it in `uploadCompletionPhoto`.
4. Update `src/lib/firebase/storage.test.ts`: the completion-photo URL expiry is the daily one (two calls on the same day sign with the same `expires`), and completion uploads set the cache-control metadata.

## Task 3: A friend's card list without reading every completion

`src/app/dashboard/friends/[uid]/page.tsx` waits on `getUser`, then `areFriends` + `getPublicProfile`, then `listCardsByOwner`, then `getCompletions(card.id)` for every shared card — loading every completion doc only to count them per square.

1. In `src/lib/firestore/completions.ts`, add `getCompletionCountsBySquare(cardId): Promise<Record<string, number>>`, cached across requests with `unstable_cache` from `next/cache` (check `node_modules/next/dist/docs/` for its current signature in 16.5). The cached body reads the card's completions with a field projection (`.select("squareId")`) and tallies them. Key the cache by `cardId`; tag it with `completionCountsTag(cardId)` — export that helper, returning `` `completion-counts:${cardId}` ``. The cached value is plain JSON (a counts record), never Dates. Doc comment: cached until a completion is added or removed (see the `updateTag` calls in the play actions); performs no access check, callers authorize first.
2. In `src/lib/cards/progress.ts`, add `computeCardProgressFromCounts(gridSize, squares, countsBySquareId)` and make `computeCardProgress` delegate to it (`countCompletionsBySquare` then the new function), so both share one implementation. Add unit tests for the new function in the existing progress test file (find it next to `progress.ts`).
3. Invalidate: in `src/app/dashboard/cards/[id]/play/actions.ts`, every action that creates or deletes a completion doc (check/uncheck, counter increment, counter decrement/removal of the latest entry, undo, and any rollback path that deletes a just-created completion) calls `updateTag(completionCountsTag(cardId))` after its Firestore write succeeds. Date, note and photo edits don't change counts and don't invalidate. Update `play/actions.test.ts` (mock `next/cache`) to assert the tag is updated for creates and deletes.
4. Rewrite the data loading in `src/app/dashboard/friends/[uid]/page.tsx`:
   - After `getUser` and the two redirects, start `areFriends(user.uid, uid)`, `getPublicProfile(uid)` and `listCardsByOwner(uid)` together in one `Promise.all`. Then 404 exactly as before if not friends or no profile, before using the cards. (The card list was already fetched; it is discarded unseen.)
   - For each visible card, use `getCompletionCountsBySquare(card.id)` and `computeCardProgressFromCounts`; the thumbnail gets the same counts. Ranking and markup stay identical.
5. Leave `src/app/dashboard/page.tsx` (your own cards) alone — out of scope for this issue.

## Task 4: A friend's single card and its history action, in parallel

1. `getFriendCardOrNotFound` in `src/lib/cards/access.ts` currently awaits `getUser` + `getCard`, then `areFriends`. `friendUid` comes from the URL, so after `getUser` resolves, `getCard(cardId)` and `areFriends(user.uid, friendUid)` can start together. Restructure so the friendship read overlaps the card read; keep every outcome identical: signed out → redirect `/`; missing card or `card.ownerId !== friendUid` → 404; owner → redirect to their play view; otherwise `canViewCard` decides. Don't call `areFriends(uid, uid)` when the viewer is the owner if you can avoid it cheaply (`friendUid === user.uid` is known before the card loads).
2. Same restructuring for `getFriendCard` (the Server Action variant), keeping its single generic `"Card not found."` for every failure.
3. `src/app/dashboard/friends/[uid]/cards/[cardId]/page.tsx`: start `getPublicProfile(uid)` alongside the access check rather than after it (it doesn't depend on the card), then `getCompletions` once access passes. If the access check throws a redirect/notFound, the profile promise must not produce an unhandled rejection — attach a no-op catch or use `Promise.all` structure that handles it.
4. Update `src/lib/cards/access.test.ts` so every existing access case still passes and add a case per function that shows the friendship check no longer waits on the card read (e.g. `areFriends` is called even when `getCard` hasn't resolved yet), or at least that outcomes are unchanged for: non-friend, hidden card, missing card, wrong owner, owner, friend.

## Task 5: Reopening a friend's square history is instant

`CompletionHistoryViewModal` (`src/components/completion-history-view-modal.tsx`) fetches on every open; `BingoGrid` (`src/components/bingo-grid.tsx`) passes `loadHistory={() => getFriendSquareCompletionHistory(...)}`.

1. In `BingoGrid`, keep a per-mount cache (a `useRef(new Map<string, CompletionHistoryEntry[]>())`) of successfully loaded friend-history entries by square id. Only used on the read-only friend path; the owner's editable `CompletionHistoryModal` is unchanged.
2. Give `CompletionHistoryViewModal` an optional `initialEntries?: CompletionHistoryEntry[]` prop. When given, it renders those entries immediately (no loading state, no call to `loadHistory`). When absent it behaves as today, and reports a successful load through a new optional `onLoaded?: (entries) => void` callback, which `BingoGrid` uses to fill the cache. Errors are never cached, so a failed load retries on the next open.
3. Add tests to `src/components/completion-history-view-modal.test.tsx`: with `initialEntries` it shows them without calling `loadHistory` and without the loading indicator; without it, `onLoaded` fires with the entries after a successful load and not after a failure.

## Task 6: Skeletons for the friends routes

Add `loading.tsx` to `src/app/dashboard/friends/`, `src/app/dashboard/friends/[uid]/` and `src/app/dashboard/friends/[uid]/cards/[cardId]/`. Each shape-matches its page's real layout (read the page and copy its outer classes: `page-column flex flex-col gap-6` etc.) using the existing `skeleton` class, like `src/app/dashboard/loading.tsx`, `src/app/dashboard/cards/[id]/play/loading.tsx` and `src/app/dashboard/profile/loading.tsx` do:

- Friends list: back link + "Friends" title row; the friend-code card (title, text lines, code box, add-friend input + button); a "Your crew" heading and ~3 friend rows (avatar circle, name bar, two pill buttons).
- A friend's card list: back link + avatar + title row; ~3 leaderboard rows (medal slot, square thumbnail `size-12 sm:size-16`, title bar, progress bar, small meta line, Peek pill).
- A friend's card: back link + title + "just looking" subtitle; the board — reuse whatever the play route's `loading.tsx` uses for the grid if it is a shared component or can be cleanly shared; otherwise mirror it.

Each has one visually hidden `role="status"` line ("Loading friends…", "Loading their cards…", "Loading their card…") and `aria-hidden` on the skeleton shapes, matching the existing loaders. No new tests are required, but if the existing loaders have tests, follow their pattern.
