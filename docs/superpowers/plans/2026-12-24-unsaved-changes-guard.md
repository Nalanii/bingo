# Unsaved Changes Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Nobody loses typed work without a warning. Leaving a page with unsaved changes asks first.

**Spec:** GitHub issue #135. Its acceptance criteria are binding. Read it with `gh issue view 135`.

**Architecture:** One client provider in the root layout keeps the set of forms that are dirty right now. It owns the `beforeunload` listener and one shared `ConfirmDialog`. Forms report a boolean through `useUnsavedChanges(isDirty)`. Exits (`GuardedLink`, Sign out, the builder's browser-back handling) ask the provider before leaving.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript, Vitest + Testing Library, Tailwind v4.

---

## Global Constraints

- Work on `main` directly. No branches, no worktrees.
- **Do not commit, stage, or stash.** Leave every change in the working tree; the controller commits once the user has tested the whole feature.
- Never start a dev or preview server. Use only npm scripts (`npm test -- <path>`), never `npx` or `node` directly.
- Before reporting a task done run `npm run lint`, `npm run format:check`, `npm run typecheck` and `npm test`, in parallel where you can (fix formatting with `npm run format`).
- No prompt when nothing has changed, right after a successful save, or during the redirect after one. A failed save keeps the guard on.
- The confirm reads `Leave without saving? Your changes will be lost.` with `Keep editing` (focused first, also what Escape and the backdrop do) and `Discard` (destructive).
- Next.js here differs from older versions: read `node_modules/next/dist/docs/` before using an API. `<Link onNavigate>` is documented in `app/api-reference/components/link.md`.
- Mobile-first UI using the semantic tokens in `src/app/globals.css` and `src/components/ui`. No raw hex.
- Public repo: professional code and comments. Test-first for logic and behavior. Test output stays free of new warnings.

---

### Task 1: The shared guard and every in-app exit

**Files:**

- Create: `src/components/unsaved-changes-provider.tsx`, `src/lib/use-unsaved-changes.ts`, `src/components/guarded-link.tsx`
- Modify: `src/app/layout.tsx`, `src/components/back-link.tsx`, `src/components/nav-link.tsx`, `src/components/site-header.tsx`, `src/components/sign-out-button.tsx`
- Test: a test file beside each new module; extend `back-link.test.tsx`; create `sign-out-button.test.tsx`

**Interfaces produced:**

- `useUnsavedChanges(isDirty: boolean): { release: () => void }`, for forms.
- `useLeaveGuard(): { isDirty: () => boolean; confirmLeave: (proceed: () => void) => void }`, for exits.
- `UnsavedChangesProvider`, `GuardedLink` (the props of `next/link`'s `Link`, with a string `href`).

Put the context and both hooks in `src/lib/use-unsaved-changes.ts` and the provider in the component file.

**Requirements:**

1. The provider holds the dirty forms in a ref-backed set, so reads and clears are synchronous. A `beforeunload` listener calling `event.preventDefault()` is attached only while the set is non-empty.
2. `useUnsavedChanges` joins the set while `isDirty` is true, and leaves it when that turns false or the component unmounts. `release()` leaves the set immediately, without waiting for a render, and stays released until `isDirty` goes false and then true again.
3. `confirmLeave(proceed)` runs `proceed` at once when nothing is dirty. Otherwise it opens the confirm. `Keep editing` closes it and does nothing else. `Discard` releases every dirty form, closes the confirm, then runs `proceed`. Calling it while the confirm is open replaces `proceed` and keeps the one dialog.
4. Without a provider the context default is inert (never dirty; `confirmLeave` just runs `proceed`), so components can be tested on their own.
5. `GuardedLink` uses `onNavigate`: when the guard is dirty it cancels the navigation and calls `confirmLeave` with a `router.push` to its `href`. Only the provider or the guarded path may need `useRouter`; existing tests that render links without an App Router must keep passing. It lets a link to the current pathname through, since that doesn't unmount the form. It focuses its own anchor before asking, because Safari doesn't focus a clicked link and the dialog returns focus to whatever was focused.
6. `BackLink`, `BottomBackLink`, `NavLink` and the header logo use `GuardedLink`. Modified clicks (new tab) are unaffected. The spinner in `PendingLinkLabel` keeps working.
7. `SignOutButton` asks the guard before signing out, and focuses itself first for the same Safari reason.
8. The layout wraps `SiteHeader` and `children` in the provider. The dialog must render above the sticky header (`z-20`), outside its stacking context. The header stays a Server Component.
9. `BottomBackLink` gains an optional `separated` prop that puts a token-colored divider and space above it. Default rendering is unchanged.

**Tests must cover:** `beforeunload` prevented only while dirty, and not after `release()` or unmount; `release()` surviving a re-render with `isDirty` still true; Keep editing and Escape staying put; Discard navigating to the right `href`; no dialog when clean; a link to the current page not asking; focus starting on Keep editing and returning to the link; Sign out not running until Discard; a second `confirmLeave` replacing the first.

---

### Task 2: Card builder

**Files:**

- Create: `src/app/dashboard/cards/_builder/unsaved.ts` (pure comparison)
- Modify: `src/app/dashboard/cards/_builder/card-builder.tsx`, `card-settings-step.tsx`, `square-entry-step.tsx`
- Modify: `src/app/dashboard/cards/new/page.tsx`, `src/app/dashboard/cards/[id]/draft/page.tsx`, `src/app/dashboard/cards/[id]/edit/page.tsx`
- Test: `unsaved.test.ts`, `card-builder.test.tsx`

**Consumes:** the Task 1 interfaces.

**Requirements:**

1. The builder is dirty when the settings or squares as typed right now, including in the step on screen, differ from what it was loaded with (`initialSettings` or the defaults; `initialSquares`, `draft.squares`, or nothing). Undoing an edit by hand makes it clean again.
2. The comparison ignores what a save ignores: surrounding whitespace in the name, center text and labels, and untouched blank squares at the end (the squares step pads the list with them). It notices kind, goal, `hiddenFromFriends`, `customFreeSpaceHiddenFromFriends` (missing equals false), layout, visibility, grid size and free space. A blank square switched to a counter or hidden counts as a change. Shuffled positions don't.
3. The steps report their current values to the builder as they change. The builder must not re-render on every keystroke when the dirty flag stays the same. Don't change how steps seed from `defaultValues`.
4. Save card, Save draft, Save changes and Publish all go through one wrapper that calls `release()` only on success. The Server Actions succeed by redirecting, which **rejects** the action's promise with Next's redirect error, so recognize it with `unstable_rethrow` from `next/navigation` and always rethrow. While a save is in flight the form is still dirty. `{ ok: false }` or any other error leaves the guard on.
5. Browser back or forward that leaves a dirty builder asks first. `popstate` can't be cancelled, so:
   - Add a separate **capture-phase** `popstate` listener. Next.js listens on `window` in the bubble phase, and a capture listener runs before it whatever the registration order.
   - "Leaving" means `window.location.pathname` is no longer the pathname the builder mounted on. Moves between the builder's own steps, and entries left from before a refresh, keep their current behavior.
   - When leaving while dirty: `stopImmediatePropagation()` so Next.js doesn't navigate, put the builder's entry back with `pushState`, and call `confirmLeave(() => window.history.back())`. Discard releases the guard first, so that second `popstate` passes through to Next.js.
   - Re-push the builder's **own saved** `history.state` and URL, kept in a ref that is refreshed after each entry it writes or arrives at. By the time `popstate` fires, `window.history.state` belongs to the other page. Next.js's patched `pushState` copies its router tree from there unless the state passed in already has `__NA`, which the saved state does. Set the entry's `index` to 0 and `historyIndexRef` to match, because the entry before it is no longer the builder's.
   - When leaving while clean, the existing step handler must do nothing; today it would overwrite the other page's entry.
6. The three builder pages pass `separated` to `BottomBackLink`.

**Tests must cover:** the comparison rules above; typing then reverting; no prompt when untouched; dirty state surviving a step change; a redirect rejection releasing the guard and `{ ok: false }` keeping it; browser back out of a dirty builder keeping the typed text on screen, stopping a bubble-phase `popstate` listener from running, and restoring the URL and saved state; Discard then letting `popstate` through; back out of a clean builder leaving the other entry's state alone; back between steps not asking. Render inside `UnsavedChangesProvider`.

---

### Task 3: Profile, log dialog and history modal

**Files:**

- Modify: `src/app/dashboard/profile/profile-form.tsx`, `src/components/log-completion-dialog.tsx`, `src/components/completion-history-modal.tsx`
- Modify: `docs/ARCHITECTURE.md` (short section on the guard, in the style of the surrounding text)
- Test: the existing test file beside each component

**Consumes:** `useUnsavedChanges` from Task 1.

**Requirements:**

1. Profile: dirty while `nameValue.trim() !== (savedName ?? "")` (the existing `nameUnchanged`).
2. Log completion dialog: dirty while its existing `isDirty` is true, but not once it is closing after a successful save or a confirmed discard.
3. History modal: dirty while any entry's draft note differs from its saved note (`entries[].note`), ignoring surrounding whitespace. That covers the typing pause, a save in flight, and a failed save whose text is still on screen.
4. The dialogs' own close behavior is unchanged.
5. The add-friend form stays unguarded on purpose: a half-typed 8-character code is quicker to retype than a prompt is to dismiss. Leave the file alone and record the decision in the architecture doc.

**Tests must cover:** for each surface, `beforeunload` prevented while dirty and not once saved or untouched; the profile's in-app prompt through a `GuardedLink`; a failed note save staying guarded. Render inside `UnsavedChangesProvider`.

---

### Final verification (controller)

`npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, then a whole-change review.
