# AGENTS.md — working guide for automated contributors

This file is the source of truth for anyone (human or AI) writing code in this
repo. `CLAUDE.md` points here. Read it before making changes.

## What this project is

Bingoal is a web app for building **goal & event bingo cards**. Users sign in
with Google or an emailed sign-in link, create as many cards as they want,
fill each square with a goal, and complete them to score BINGO. See `README.md` for the product overview and
`docs/ARCHITECTURE.md` for how the pieces fit together.

## Golden rules

1. **Everything here is public on GitHub.** Keep code, comments, and commit
   messages professional and clean. No secrets, no throwaway names, no noise.
2. **Mobile and desktop both matter.** Every UI change must look and work well
   on a phone and a laptop. Design mobile-first.
3. **Keep it fun and funky.** Bold colors, rounded shapes, playful copy. Design
   tokens live in `src/app/globals.css` — restyle there, not with one-off hex.
4. **Small, focused commits** using Conventional Commits (see below).
5. **Never commit `.env.local`** or any credential. Only `.env.example` is tracked.

## Stack & conventions

- **Next.js 16 App Router + TypeScript.** Prefer Server Components; add
  `"use client"` only when you need interactivity or browser APIs.
- **TypeScript 7 and 6 are installed side by side.** `tsc` (`npm run typecheck`)
  is TypeScript 7, from `@typescript/native`. The `typescript` package is the
  TypeScript 6 API, which ESLint still needs; `next build` type-checks with it
  too. Code has to pass both.
- **Data mutations go through Server Actions or Route Handlers**, never directly
  from the client. Always authorize against the current user (`getUser()` in
  `src/lib/auth.ts`) before reading/writing another user's data.
- **Styling:** Tailwind CSS v4 utilities + the shadcn/ui-style components in
  `src/components/ui`. Use the semantic tokens (`bg-primary`, `text-muted-foreground`,
  `rounded-[var(--radius-lg)]`, …), not raw colors.
- **Auth is Google + email link** (passwordless) via Firebase Auth. Do not add
  other providers without a product decision.
- **Database access is Admin-SDK only** (`src/lib/firebase/admin.ts`), from
  Server Components/Server Actions/Route Handlers — never the client Firestore
  SDK. Data-access helpers live in `src/lib/firestore/`.

## Data model (see `src/lib/firestore/`)

- `Profile` — one row per user, `id` mirrors the Firebase Auth `uid`.
- `Card` — `name`, `gridSize` (3 or 5), `hasFreeSpace`, `layout` (RANDOM|SET),
  `visibleToFriends` (missing = visible), `status` (DRAFT|ACTIVE, missing =
  ACTIVE). A DRAFT keeps its in-progress `draftSquares` (no positions), a
  `customFreeSpaceLabel` (string, `""` while the custom free space is on with no
  text yet, else null) and an empty `squares`; drafts are private and unplayable — friends, play, export
  and completions all refuse them server-side (`src/lib/cards/access.ts`).
  `archivedAt` (Date or null; missing = not archived) makes a card view only:
  no completion writes or card edits, enforced server-side in
  `src/lib/cards/access.ts` and the play actions. Delete, export and history
  still work, and friends still see it per `visibleToFriends`. Drafts can't be
  archived.
- Friends — `Profile.friendCode`, a `friendCodes/{code}` lookup, and mutual
  `profiles/{uid}/friends/{friendUid}` docs (see `src/lib/firestore/friends.ts`).
- `cardInvites` — `profiles/{recipientUid}/cardInvites/{cardId}` (`fromUid`,
  `createdAt`): an owner's offer of a copy of a finished, unarchived card to a
  friend. Accepting it creates the friend's own card with the squares shuffled
  (the center stays put) and no completions, notes, photos or dates; hidden
  square labels are never copied, and any hidden square makes the copy a draft
  to fill in (`src/lib/cards/copy.ts`, `src/lib/firestore/card-sharing.ts`).
- `Square` — `id` (completions are keyed by it, so an edit keeps it with its
  content even when positions change), `position` (fixed grid slot), `label`,
  `kind` (CHECK|COUNTER),
  `goal` (CHECK == 1, COUNTER == N), `isFreeSpace`, `isCustomFreeSpace`.
  `isCustomFreeSpace` marks the user-written center square on a card with a
  free space; it is a normal CHECK square (`isFreeSpace: false`), not auto-done.
  `hiddenFromFriends` (missing = visible; stored only when true) keeps a square's
  label, completion dates, notes and photos from friends, while done state and
  progress still count. Every path that hands a card to a friend must go through
  `redactCardForFriend` (`src/lib/cards/access.ts`), which blanks the label and
  sets the never-stored `isRedacted`. The standard free space can't be hidden. A
  draft keeps the custom center square's flag in
  `customFreeSpaceHiddenFromFriends`.
- `Completion` — one log entry per completion step; `completedAt` and `note`
  are editable, and one photo may be attached (stored in Firebase Storage,
  referenced by `photoPath`). CHECK squares get one entry; COUNTER squares
  get one per increment.

A square is **complete** when it is the free space, or its completion count
`>= goal`. BINGO = any fully-complete row, column, or diagonal.

## Before you commit or push

A husky pre-commit hook runs Prettier on staged files automatically (via
lint-staged). Don't bypass it with `--no-verify`.

Before pushing — whether to `main` or a PR — run and make sure these pass:

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:e2e
npm run build
```

Fix formatting with `npm run format`. Close the matching GitHub Issue when you
finish a tracked task.

### E2E tests

`npm run test:e2e` needs **Java 25+** on your `PATH` and Playwright's browser
(`npx playwright install chromium`). It starts the Firebase emulators (Auth,
Firestore, Storage), then builds the app and serves it on port 3101 for
Playwright. See "End-to-end tests" in `README.md`.

- Signed-out specs go in `e2e/`, signed-in ones in `e2e/signed-in/`. Signed-in
  specs start with the session saved by `e2e/auth.setup.ts`, which uses the
  app's real session route. Never add a test-only sign-in to the app.
- Seed data through `e2e/support/admin.ts`, with a new card id per test
  (completion counts are cached by card id), and remove it afterwards: all
  signed-in specs share one user.
- The suite must never reach a real project. Keep the `demo-` project id and
  `reuseExistingServer: false`, and never put the `*_EMULATOR_HOST` variables
  in an env file or a deployment: with them set, the Admin SDK accepts unsigned
  tokens.
- When you add a variable to `.env.example`, also add it to `emulatorAppEnv()`
  in `e2e/support/emulators.ts`, or a local run picks up the real value.

## Commit style — Conventional Commits

```
feat: add card builder step for grid size
fix: prevent duplicate completion on rapid taps
chore: bump next to 16.2.10
docs: expand deployment guide
refactor: extract bingo-line detection helper
```

Keep the subject imperative and under ~72 chars. Explain the "why" in the body
when it isn't obvious.

## Environment notes

- `firebase-admin` needs a service account (`FIREBASE_PROJECT_ID`,
  `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) available at runtime to
  talk to Firestore; see `.env.example`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
