# Hide Squares From Friends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Let owners hide individual squares from friends while the card stays shared. Friends see that a square is there, and whether it's done, but never its label or completion details.

**Spec:** GitHub issue #132. Its acceptance criteria are binding. Read it with `gh issue view 132`.

**Architecture:** An optional `hiddenFromFriends` flag is stored per square (missing = visible). Redaction happens once, at the access boundary: a pure `redactCardForFriend` strips hidden labels and marks those squares `isRedacted`, and every path that hands a card to a friend goes through it. The UI tells "the owner looking at their own hidden square" (`hiddenFromFriends`, label shown with a 🙈 marker) from "a friend looking at it" (`isRedacted`, obscured tile).

**Tech stack:** Next.js 16 App Router, React 19, TypeScript, Firestore Admin SDK, Vitest + Testing Library, Tailwind v4.

---

## Global Constraints

- Work on `main` directly. No branches, no worktrees.
- **Do not commit, stage, or stash.** Leave every change in the working tree; the controller commits once the user has tested the whole feature.
- Never start a dev or preview server. Use only npm scripts (`npm test -- <path>`), never `npx` or `node` directly.
- Before reporting a task done run: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (fix formatting with `npm run format`).
- A missing `hiddenFromFriends` means visible. Cards and drafts saved before this change must behave exactly as before.
- **Per-square flags are present only when `true`.** Never write `undefined` (Firestore rejects it) or `false` on a square. Use a conditional spread.
- `isRedacted` is a view-only marker set by `redactCardForFriend`. It is never written to Firestore.
- A hidden square's label, completion dates, notes and photos never reach a friend's browser: not in HTML, the RSC payload, or a Server Action response.
- Done / not done, counter progress, bingo, blackout and progress bars still count hidden squares for friends.
- The owner always keeps full access to their own squares, including the history of hidden squares on their own **archived** card, whose play view reuses `getFriendSquareCompletionHistory`.
- The standard (non-custom) free space can't be hidden.
- Mobile-first UI using the semantic tokens in `src/app/globals.css` and `src/components/ui`. No raw hex. Fun, friendly copy.
- Public repo: professional code and comments. Test-first for logic and behavior.

---

### Task 1: Store the setting and redact on the server

**Files:**

- Modify: `src/lib/firestore/cards.ts`, `src/lib/cards/access.ts`, `src/lib/cards/progress.ts`
- Modify: `src/app/dashboard/cards/_builder/types.ts`, `src/app/dashboard/cards/_builder/validate-card.ts`
- Modify: `src/app/dashboard/cards/[id]/edit/actions.ts`
- Modify: `src/app/dashboard/friends/[uid]/page.tsx`, `src/app/dashboard/friends/[uid]/cards/[cardId]/actions.ts`
- Modify: `AGENTS.md` (Data model), `docs/ARCHITECTURE.md`
- Test: the existing test file beside each of those modules

**Interfaces produced:**

- `Square.hiddenFromFriends?: boolean`, `Square.isRedacted?: boolean`
- `DraftSquare.hiddenFromFriends?: boolean`, `SquareDraft.hiddenFromFriends?: boolean`
- `CardSettings.customFreeSpaceHiddenFromFriends?: boolean`, `DraftFields.customFreeSpaceHiddenFromFriends?: boolean` (the custom center square's text lives in the settings, so its flag does too)
- `redactCardForFriend<T extends { squares: Square[] }>(card: T): T` exported from `src/lib/cards/access.ts`

**Requirements:**

1. `redactCardForFriend` is pure and doesn't mutate its input. Each square with `hiddenFromFriends` becomes `{ ...square, label: "", isRedacted: true }`. All other squares are unchanged. `id`, `position`, `kind`, `goal` and `isCustomFreeSpace` survive so progress still adds up.
2. `getFriendCardOrNotFound` always returns a redacted card (the owner is redirected before that point). `getFriendCard` returns a redacted card unless the viewer is the owner, who gets the full card. Update their doc comments.
3. The friend's cards page (`friends/[uid]/page.tsx`) reads through `listCardsByOwner`, so it maps its visible cards through `redactCardForFriend` as soon as they are filtered.
4. `getFriendSquareCompletionHistory` returns `{ ok: false, error: "Square not found." }` for a redacted square, without reading completions. The owner of the card can still read a hidden square's history.
5. `buildGridCompletionState` leaves redacted squares out of `latestCompletionDates` (these dates are sent to the browser and shown on the tile). `completedSquareIds` and `counts` still include them.
6. Validation, in `validateFinishedCard`, `validateDraft` and `updateCard`: a square's `hiddenFromFriends` and the settings' `customFreeSpaceHiddenFromFriends` must be `undefined` or a boolean. Anything else is refused with `"Invalid square visibility."`. Put the rule in one shared helper in `types.ts`.
7. `validateFinishedCard` carries each square's flag onto the built `Square`, and the custom flag onto the custom free space square. `validateDraft` carries both onto `DraftFields`; the custom flag is only true while a custom free space is on.
8. `updateCard` takes each square's flag from the submitted squares and the custom square's from the settings. **Unhiding must work**: `{ ...customSquare }` carries a stale stored flag, so remove it when the new value isn't `true`.
9. Drafts: `draftFieldsToStored` always writes `customFreeSpaceHiddenFromFriends` as an explicit boolean. Firestore `update` leaves omitted fields alone, so omitting it would make unhiding impossible. `toDraftSummary` reads it back (missing = false), and `publishDraft` deletes it along with `customFreeSpaceLabel`.
10. Docs: describe the new fields and the redaction rule, in the style of the surrounding text.

**Tests must cover:** redaction (hidden label gone, other fields kept, input not mutated, a card with no hidden squares unchanged); friend vs owner in `getFriendCard`; the label never appearing in `JSON.stringify` of what a friend gets; the history refusal for a friend and the owner's allowed read; dates omitted but completion and counts kept; the flag surviving create, update, draft save and publish; unhiding a regular and a custom square through `updateCard`; unhiding a draft's custom square; invalid flags refused; squares without the flag gaining no new key.

---

### Task 2: Builder toggles, owner markers and the friend's obscured tile

**Files:**

- Modify: `src/app/dashboard/cards/_builder/square-entry-step.tsx`, `card-settings-step.tsx`, `review-step.tsx`, `card-builder.tsx`
- Create: `src/app/dashboard/cards/_builder/hide-from-friends-toggle.tsx`
- Modify: `src/app/dashboard/cards/[id]/edit/page.tsx`, `src/app/dashboard/cards/[id]/draft/page.tsx`
- Modify: `src/components/bingo-grid.tsx`, `src/components/bingo-grid-preview.tsx`, `src/components/card-thumbnail.tsx`
- Test: the existing test files beside those modules; create `src/components/card-thumbnail.test.tsx`

**Consumes:** the Task 1 interfaces.

**Requirements:**

1. `HideFromFriendsToggle` is a shared 🙈 icon button: `type="button"`, `aria-pressed`, a constant accessible name (`Hide square N from friends`, or `Hide center square from friends`), and a `Tooltip` reading `Hide from friends` when off and `Hidden from friends` when on. On and off must look clearly different without relying on color alone. The tap target is 44px.
2. Every row in the squares step has the toggle. At phone width it sits on the row's second line with the type control, so the label input keeps its width.
3. The custom free space's text is entered in the settings step, so its toggle sits beside that input. It stays editable in edit mode, like the text. Pass `customFreeSpaceHiddenFromFriends: true` only while a custom free space is on and hidden; otherwise omit the key.
4. While `visibleToFriends` is off, both steps show a short note where the toggles are, for example `Your whole card is hidden from friends, so these only matter once you share it.` The toggles stay usable.
5. The flag must survive every hand-off that rebuilds squares field by field: `toSquareDrafts` in `card-builder.tsx`, `handleSaveDraft` in `square-entry-step.tsx`, `initialSquares` in the edit page, and `initialSettings` in the edit and draft pages. It also survives Back, Next and browser history navigation.
6. Review step: hidden squares keep their label and show a 🙈 marker with screen-reader text `Hidden from friends`. The custom center square too.
7. Owner's play view (`hiddenFromFriends` without `isRedacted`), active and archived: the label stays, with a small 🙈 marker in the square's top-left corner, clear of the completion stamp at the top right. It must not be clipped at the left column on a phone (the grid wrapper clips the x-axis and has no side padding below `sm`). Screen readers hear "hidden from friends" once per square, for CHECK and COUNTER squares alike. Tapping, logging and history work as before.
8. Friend's board (`isRedacted`): an obscured tile showing 🙈 and `Hidden` in place of the label, keeping the usual done / partial / incomplete colors, completion stamp, counter `count/goal` and partial bar. It has no buttons, no history link and no date; tapping does nothing. It is keyboard reachable the way the dashboard's meta icons are (`role="img"`, `tabIndex={0}`, visible focus ring), with the name `Row 2 of 5, column 3 of 5: hidden square — completed` (or `not completed yet`, or `2/5` for a counter).
9. `CardThumbnail`: a redacted square keeps its progress color and gets a visible obscuring pattern built from tokens, since an emoji is unreadable at that size.
10. Squares without the flag render exactly as before.

**Tests must cover:** toggling and its accessible state; the flag reaching `onComplete`, `onBack`, `onSaveDraft` and `onSave` through the full builder; the note showing only when the card is hidden; review and owner markers; the redacted tile's name, its lack of buttons and dates, and bingo still counting it; the thumbnail pattern.

---

### Final verification (controller)

`npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, then a whole-change review.
