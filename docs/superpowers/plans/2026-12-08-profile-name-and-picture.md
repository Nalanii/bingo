# Profile display name & picture — implementation plan

Spec: GitHub issue #86 ("[Profile] let users set, change or remove their display name and profile picture").

**Goal:** every signed-in user (Google or email link) can set, change or clear their
display name, and upload, replace or remove a profile picture. Their choices survive
later sign-ins and are what friends see.

## Global Constraints

- Work on `main`; Conventional Commits; end each commit message with the line `Assisted by Claude.` (no Co-Authored-By trailer).
- Next.js 16 App Router + TypeScript. Server Components by default; `"use client"` only where needed.
- Mutations go through Server Actions that authorize with `getUser()` (`src/lib/auth.ts`) and touch only the caller's own `profiles/{uid}` doc and Storage files. Firestore/Storage access is Admin-SDK only.
- Styling: Tailwind v4 + `src/components/ui` components + semantic tokens from `src/app/globals.css` (no raw hex). Mobile-first; must work on phone and desktop. Fun, playful copy.
- Everything is public — professional code and comments.
- Must pass: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Do **not** run `npm run test:e2e` or `npm run dev` (they start a dev server; the user tests manually).
- Display name: trimmed; max **40** characters (`MAX_DISPLAY_NAME_LENGTH = 40`); an empty/whitespace-only name is stored as `null` (friends then see the existing "Mystery player" fallback).
- Picture validation reuses the completion-photo constraints in `src/lib/completion-photos.ts` (`ALLOWED_PHOTO_TYPES`, `MAX_PHOTO_SIZE_BYTES`) and client-side `preparePhotoForUpload` from `src/lib/prepare-photo.ts`.

## Data model (profiles/{uid})

Existing fields: `email`, `displayName`, `avatarUrl`, `createdAt`, `updatedAt`, `friendCode`.

New fields:

- `avatarPath: string | null` — Storage object path of a custom picture (`profile-photos/{uid}/{base36 timestamp}.{ext}`). When set, it wins over `avatarUrl`.
- `nameEdited: boolean` — true once the user has saved a name (including clearing it). Sign-in then stops writing `displayName`.
- `avatarEdited: boolean` — true once the user has uploaded or removed a picture. Sign-in then stops writing `avatarUrl`.

Missing flags mean `false` (existing docs). Sign-in keeps refreshing provider values until the user edits that field.

Resolved avatar for display: `avatarPath` → short-lived signed URL; else `avatarUrl` (provider URL); else `null` (initial avatar).

---

## Task 1: Profile data layer and storage helpers

**Files:**

- Create `src/lib/profile.ts` (shared client/server, no server imports):
  - `export const MAX_DISPLAY_NAME_LENGTH = 40;`
  - `export function normalizeDisplayName(raw: string): { ok: true; value: string | null } | { ok: false; error: string }` — trims; empty → `{ ok: true, value: null }`; longer than 40 (after trim) → `{ ok: false, error: "Keep it to 40 characters or fewer." }`.
- Create `src/lib/profile.test.ts` covering trim, empty/whitespace → null, exactly 40 ok, 41 rejected.
- Modify `src/lib/firebase/storage.ts`: add `profilePhotoPath(uid, contentType)` returning `profile-photos/${uid}/${Date.now().toString(36)}.${ext}` (ext from `ALLOWED_PHOTO_TYPES`), plus `uploadProfilePhoto(path, buffer, contentType)`, `deleteProfilePhoto(path)` (ignoreNotFound), `getProfilePhotoSignedUrl(path)`. Factor the shared save/delete/sign bodies into private helpers so completion and profile functions don't duplicate logic; keep the existing completion exports and their behavior unchanged. Extend `src/lib/firebase/storage.test.ts` if it covers path builders (add a `profilePhotoPath` test matching its style).
- Modify `src/lib/firestore/profiles.ts`:
  - Keep `upsertProfile(profile)` signature (used by `src/app/api/auth/session/route.ts`), but make it respect the flags: always write `email` and `updatedAt` (and `createdAt` on first create); write `displayName` only if `nameEdited` is not true; write `avatarUrl` only if `avatarEdited` is not true. Extract the decision into an exported pure function `signInProfileUpdate(existing: DocumentData | undefined, claims: Profile, now: Date): Record<string, unknown>` and unit-test it in `src/lib/firestore/profiles.test.ts` (new docs get everything + createdAt; edited name not overwritten; edited avatar not overwritten — including when the user removed it and the token still has a Google picture; unedited fields refresh).
  - Add `export async function resolveAvatarUrl(data: DocumentData | undefined): Promise<string | null>` — `avatarPath` string → `getProfilePhotoSignedUrl`; else `avatarUrl` string; else null.
  - Add `export interface OwnProfile { uid; email: string | null; displayName: string | null; avatarUrl: string | null; hasCustomAvatar: boolean }` and `getOwnProfile(uid): Promise<OwnProfile>` (missing doc → all null/false; `avatarUrl` is the resolved URL).
  - Add write helpers used by Task 2: `setDisplayName(uid, displayName: string | null)` (sets `displayName`, `nameEdited: true`, `updatedAt`); `setCustomAvatarPath(uid, path: string): Promise<string | null>` and `clearAvatar(uid): Promise<string | null>` — each, in a Firestore transaction, reads the previous `avatarPath`, writes the new state (`setCustomAvatarPath`: `avatarPath: path, avatarEdited: true`; `clearAvatar`: `avatarPath: null, avatarUrl: null, avatarEdited: true`, plus `updatedAt`), and returns the previous `avatarPath` (or null) so the caller can delete that file. Use `set(..., { merge: true })`.
- Modify `src/lib/firestore/friends.ts`: `toPublicProfile` becomes async and uses `resolveAvatarUrl` so friends see custom pictures; update `getPublicProfile` and `listFriends` (resolve in parallel with `Promise.all`). Never expose `avatarPath` or flags in `PublicProfile`.
- Modify `src/lib/auth.ts`: remove `displayName`/`avatarUrl` from `SessionUser` and `getUser()` (nothing reads them; the profile doc is now the source of truth). Fix any resulting type errors.

## Task 2: Profile Server Actions

**Files:**

- Create `src/app/dashboard/profile/actions.ts` (`"use server"`), each action authorizing with `getUser()` (signed out → `{ ok: false, error: "You need to sign in to do that." }`), wrapping failures in try/catch with `console.error` and a friendly `{ ok: false, error: "Something went wrong. Try again." }`, and calling `revalidatePath("/", "layout")` on success:
  - `updateDisplayName(raw: string): Promise<{ ok: true; displayName: string | null } | { ok: false; error: string }>` — `normalizeDisplayName`, then `setDisplayName(user.uid, value)`.
  - `uploadProfilePhoto(formData: FormData): Promise<{ ok: true; avatarUrl: string } | { ok: false; error: string }>` — reads `photo` File; validates type and size exactly like `uploadSquareCompletionPhoto` in `src/app/dashboard/cards/[id]/play/actions.ts` (same messages); builds `profilePhotoPath(user.uid, file.type)`; uploads; `setCustomAvatarPath`; deletes the returned previous path if it differs (a failure to delete the old file is logged, not surfaced). If the Firestore write fails after upload, delete the just-uploaded file (log cleanup failure) and return the error. Returns the new signed URL.
  - `removeProfilePhoto(): Promise<{ ok: true } | { ok: false; error: string }>` — `clearAvatar(user.uid)`, then deletes the returned previous path if any.
  - Name the storage import aliases so they don't clash with the action names (e.g. import `uploadProfilePhoto as saveProfilePhotoFile`).
- Create `src/app/dashboard/profile/actions.test.ts` following `src/app/dashboard/friends/actions.test.ts` (node environment, `vi.mock` of `next/cache`, `@/lib/auth`, `@/lib/firestore/profiles`, `@/lib/firebase/storage`). Cover: signed-out refusal for all three; name trimmed and saved; empty name saved as null; too-long name rejected without writing; photo type/size rejection without upload; upload writes the caller's own uid path and deletes the previous file; orphan cleanup when the Firestore write fails; remove deletes the previous file; remove with no custom file deletes nothing.

## Task 3: Profile settings screen and header link

**Files:**

- Create `src/app/dashboard/profile/page.tsx` (Server Component): redirect to `/sign-in` if signed out (follow how other dashboard pages handle a missing user); load `getOwnProfile(user.uid)`; render a heading (e.g. "Your profile"), a short playful line explaining this is how friends see you, and `<ProfileForm>`.
- Create `src/app/dashboard/profile/loading.tsx` matching the style of sibling `loading.tsx` files.
- Create `src/app/dashboard/profile/profile-form.tsx` (`"use client"`):
  - Picture section: large preview using `FriendAvatar` (e.g. `className="size-24 text-3xl"`) with the current name; an "Upload photo" / "Change photo" button opening a hidden file input (`accept` from `ALLOWED_PHOTO_TYPES` keys); on pick, run `photoTypeError` then `preparePhotoForUpload` (show a spinner from `src/components/ui/spinner.tsx` while preparing/uploading), post a FormData with `photo` to `uploadProfilePhoto`, and show the returned URL. A "Remove photo" button shown whenever a picture is displayed (custom or provider), which calls `removeProfilePhoto` after confirming with `src/components/confirm-dialog.tsx` and then falls back to the initial avatar.
  - Name section: labelled `Input` (from `src/components/ui/input.tsx`) with `maxLength={MAX_DISPLAY_NAME_LENGTH}`, a live `n/40` counter, Save button (disabled while saving or unchanged), and a "Clear name" affordance that saves `null`. Helper text says that without a name friends see "Mystery player".
  - Inline success/error status with `role="status"` / `role="alert"`; keep buttons ≥44px tall touch targets; stack on mobile, comfortable max width on desktop.
  - Use `useTransition` or local pending state; call `router.refresh()` after a successful change so the header avatar updates.
- Modify `src/components/site-header.tsx`: for signed-in users, load `getOwnProfile(user.uid)` and replace the email text with a link to `/dashboard/profile` showing a small `FriendAvatar` (`size-8`) plus the name (hidden below `sm`, truncated), with an accessible label such as "Your profile". Keep Friends and Sign out.
- Modify `src/components/friend-avatar.tsx`: update the comments to say name/photo come from the profile (Google or custom), not only Google. No behavior change, except the `<img>` must still work with signed Storage URLs (keep `referrerPolicy="no-referrer"`).
- Add a component test `src/app/dashboard/profile/profile-form.test.tsx` (jsdom, mocking `./actions` and `next/navigation`) covering: saving a trimmed name calls `updateDisplayName`; Clear name saves empty; counter shows length; remove photo flow calls `removeProfilePhoto` after confirming and shows the initial avatar.
