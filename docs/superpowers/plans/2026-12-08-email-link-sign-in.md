# Email Link (Passwordless) Sign-In Implementation Plan

**Spec:** GitHub issue #69. It originally asked for SimpleLogin, but Sign in
with SimpleLogin no longer accepts new apps, so the product decision is to
use Firebase Auth's built-in **email link (passwordless)** sign-in as the
non-Google option. The issue's acceptance criteria still apply:

- A user can sign in without a Google account.
- The `profiles/{uid}` doc is created/linked the same way as for Google
  sign-in (via `POST /api/auth/session`).
- Session cookie and dashboard access work identically for both providers.
- Existing Google accounts and their cards are unaffected.
- Sign-in UI works on mobile and desktop and uses the existing design tokens.

**Architecture:** The client calls `sendSignInLinkToEmail` with a continue
URL of `<origin>/sign-in/finish` (plus a safe `next`). The emailed link goes
through Firebase's hosted action handler and lands on `/sign-in/finish`,
which calls `signInWithEmailLink`, then POSTs the ID token to the existing,
provider-agnostic `/api/auth/session` route — exactly what the Google button
already does after its popup.

## Global Constraints

- Next.js 16 App Router + TypeScript. Server Components by default;
  `"use client"` only where browser APIs/interactivity are needed.
- Mobile-first; every new UI must work at 375px wide and on desktop.
- Styling: Tailwind v4 + semantic tokens from `src/app/globals.css` and the
  components in `src/components/ui` (`Button`, `Input`, `Card`). No raw hex
  colors.
- Fun, playful copy that matches the existing tone (see `src/app/page.tsx`).
- Post-sign-in redirects must go through `safeRedirectPath` from
  `src/lib/redirect.ts` — never redirect to an unvalidated `next`.
- Existing Google sign-in behavior (popup, `Continue with Google` label,
  header `Sign in` on small screens) must keep working.
- Do **not** commit. Leave all changes in the working tree; the controller
  stages them after review.
- Do not start dev servers or run `npm run test:e2e` (it boots a server).
  Run `npm test`, `npm run lint`, `npm run typecheck` as needed.
- Unit tests use Vitest + Testing Library with `// @vitest-environment jsdom`
  at the top of component test files (see `src/components/confirm-dialog.test.tsx`).
- localStorage key for the pending email: `bingoal.emailForSignIn`.

## Task 1: Shared session helper and email-link utilities

**Files:**
- Create `src/lib/firebase/session-client.ts`
- Create `src/lib/email-link.ts` and `src/lib/email-link.test.ts`
- Modify `src/components/google-sign-in-button.tsx`
- Modify `src/app/api/auth/session/route.ts` (doc comment only)

1. `src/lib/firebase/session-client.ts` (client-only module) exports
   `async function establishServerSession(user: User): Promise<void>` that
   gets `user.getIdToken()`, POSTs `{ idToken }` as JSON to
   `/api/auth/session`, and throws `Error("Failed to establish session")`
   when the response is not ok. Move this logic out of
   `GoogleSignInButton` and have the button call it (behavior unchanged).
2. `src/lib/email-link.ts` (pure, no Firebase imports) exports:
   - `EMAIL_FOR_SIGN_IN_KEY = "bingoal.emailForSignIn"`
   - `EMAIL_LINK_FINISH_PATH = "/sign-in/finish"`
   - `buildEmailLinkContinueUrl(origin: string, next: string | null | undefined): string`
     — returns `${origin}/sign-in/finish`, appending `?next=<encoded>` only
     when `safeRedirectPath(next)` is not the default `/dashboard`.
   - `readNextFromFinishUrl(href: string): string` — returns
     `safeRedirectPath(...)` of the `next` query param; if absent, looks for
     a `continueUrl` query param, parses it as a URL and uses its `next`
     param (Firebase's action handler may carry the original continue URL
     that way). Malformed `continueUrl` → default.
   - `normalizeEmail(input: string): string` — trims and lowercases.
   - `isPlausibleEmail(input: string): boolean` — after normalizing, matches
     `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`.
3. Unit tests in `src/lib/email-link.test.ts` cover each function,
   including: default `next` omitted from the continue URL, a
   `/dashboard/friends/add/ABCD2345` next round-tripping, an off-site next
   (`https://evil.example`) collapsing to `/dashboard`, `continueUrl`
   fallback, malformed `continueUrl`.
4. Update the session route's doc comment "Called by the client right after
   Google sign-in" to say it is called after any sign-in (Google or email
   link). No behavior change.

## Task 2: Email link request form

**Files:**
- Create `src/components/email-link-sign-in-form.tsx`
- Create `src/components/email-link-sign-in-form.test.tsx`

A client component `EmailLinkSignInForm`:

- A `<form>` with a visible `<label>` "Email" bound to an `Input`
  (`type="email"`, `autoComplete="email"`, `inputMode="email"`, `required`,
  placeholder like `you@example.com`) and a submit `Button` labelled
  **"Email me a sign-in link"** (shows the button's `loading` state and
  "Sending…" while in flight). Full width on mobile; may sit inline on
  `sm:` and up.
- On submit: normalize the email; if `!isPlausibleEmail`, show an inline
  error ("That doesn't look like an email address.") linked via
  `aria-describedby` and `aria-invalid`, and don't call Firebase.
- Otherwise call `sendSignInLinkToEmail(auth, email, { url:
  buildEmailLinkContinueUrl(window.location.origin, new
  URLSearchParams(window.location.search).get("next")), handleCodeInApp:
  true })`, then `window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, email)`.
- Success state replaces the form with a friendly message in a
  `role="status"` region: "Check your inbox! We sent a sign-in link to
  <strong>{email}</strong>. Open it on this device to hop right in." plus a
  `Button variant="ghost"` "Use a different email" that returns to the form.
- Failure state: `role="alert"` message "We couldn't send that link. Please
  try again in a moment." and `console.error` the error. Map Firebase
  `auth/invalid-email` to the invalid-email message instead.
- Tests (mock `firebase/auth` `sendSignInLinkToEmail` and
  `@/lib/firebase/client` `auth`): invalid email shows the error and does
  not call Firebase; valid email calls Firebase with the expected
  continue URL and `handleCodeInApp: true`, stores the normalized email in
  localStorage, and shows the success message; "Use a different email"
  returns to the form; a rejected call shows the alert.

## Task 3: Sign-in surfaces (landing hero, `/sign-in` page, header)

**Files:**
- Create `src/components/sign-in-options.tsx`
- Create `src/app/sign-in/page.tsx`
- Modify `src/app/page.tsx`, `src/components/site-header.tsx`
- Modify `e2e/landing.spec.ts`; create `e2e/sign-in.spec.ts`

1. `SignInOptions` (no `"use client"` needed unless required) renders, in a
   vertical stack that is full width up to ~`max-w-sm`: the
   `GoogleSignInButton` (size `lg`, existing "Continue with Google" label,
   stretched full width), a decorative "or" divider (`aria-hidden` lines
   with a visible "or"), and `EmailLinkSignInForm`.
2. `src/app/page.tsx`: when signed out, replace the lone
   `GoogleSignInButton` with `<SignInOptions />`. Update the small print
   under it to "Free to play — sign in with Google or just your email, make
   as many cards as you like."
3. `src/app/sign-in/page.tsx`: a Server Component page (`metadata.title`
   "Sign in") that redirects signed-in users (`getUser()`) to
   `/dashboard`, otherwise renders a centered `Card` with a heading
   ("Sign in to Bingoal" in `font-display`), a one-line playful subtitle,
   and `<SignInOptions />`. Wrap in `<main id="main-content">` like other
   pages.
4. `src/components/site-header.tsx`: replace the signed-out
   `GoogleSignInButton size="sm" label="Sign in"` with a `Link` to
   `/sign-in` styled via `buttonVariants({ variant: "outline", size: "sm"
   })`, text "Sign in".
5. e2e: keep existing assertions in `e2e/landing.spec.ts` passing and add
   one asserting the landing page shows the "Email" textbox and the
   "Email me a sign-in link" button. New `e2e/sign-in.spec.ts`: header
   "Sign in" link navigates to `/sign-in`, which shows both "Continue with
   Google" and the email form. (Specs are written but not run here.)

## Task 4: Finish page (`/sign-in/finish`)

**Files:**
- Create `src/app/sign-in/finish/page.tsx`
- Create `src/components/email-link-finish.tsx`
- Create `src/components/email-link-finish.test.tsx`
- Create `e2e/sign-in-finish.spec.ts`

1. Page: Server Component wrapper (`metadata.title` "Signing you in") with
   `<main id="main-content">` and a centered `Card` containing
   `<EmailLinkFinish />`.
2. `EmailLinkFinish` (client) runs once on mount (guard with a ref so React
   Strict Mode's double effect doesn't call Firebase twice):
   - If `!isSignInWithEmailLink(auth, window.location.href)` → state
     `invalid`: "This sign-in link is invalid or has already been used."
     plus a link (styled button) "Get a new link" to `/sign-in`.
   - Else read `localStorage[EMAIL_FOR_SIGN_IN_KEY]`. If missing → state
     `needEmail`: explain "Looks like you opened this link on a different
     device. Confirm your email to finish signing in." with an email form
     (same `Input`/`Button` conventions as Task 2; validate with
     `isPlausibleEmail`). Submitting runs the sign-in with that email.
   - Sign-in: `signInWithEmailLink(auth, email, window.location.href)` →
     `establishServerSession(result.user)` → remove the localStorage key →
     `router.replace(readNextFromFinishUrl(window.location.href))` then
     `router.refresh()`. Show a spinner/"Signing you in…" (`role="status"`)
     meanwhile.
   - Errors: `auth/invalid-action-code` or `auth/expired-action-code` →
     `invalid`-style message "This sign-in link has expired or was already
     used." with "Get a new link"; `auth/invalid-email` → back to
     `needEmail` with "That email doesn't match the link." Anything else →
     `role="alert"` generic failure with "Try again" (re-runs) and "Get a
     new link". `console.error` unexpected errors.
3. Tests mock `firebase/auth` (`isSignInWithEmailLink`,
   `signInWithEmailLink`), `@/lib/firebase/client`,
   `@/lib/firebase/session-client`, and `next/navigation` `useRouter`.
   Cover: invalid link state; stored email → signs in, establishes session,
   clears storage, redirects to the safe `next`; missing stored email →
   prompts, then signs in with the typed (normalized) email; expired-code
   error message; mismatched email returns to the prompt with the error.
4. e2e `e2e/sign-in-finish.spec.ts`: visiting `/sign-in/finish` directly
   shows the invalid-link message and a "Get a new link" link to `/sign-in`.

## Task 5: Documentation

**Files:** `README.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`, `CLAUDE.md`,
`.env.example` (only if a new variable is truly needed — none is expected).

- README: features bullet becomes Google or email-link sign-in; prerequisites
  list the **Email/Password provider with "Email link (passwordless
  sign-in)" enabled** alongside Google; the setup step that enables Google
  also tells the reader to enable Email/Password → Email link, and to make
  sure the deployed domain is listed under **Authentication → Settings →
  Authorized domains** (needed for the email link's continue URL); the
  "try it" step mentions either method.
- ARCHITECTURE: overview line and auth-flow section describe both paths
  (Google popup; email link via `sendSignInLinkToEmail` →
  `/sign-in/finish` → `signInWithEmailLink`), both ending in
  `establishServerSession` → `/api/auth/session`. Note that Firebase's
  default "one account per email address" setting means signing in by link
  with a Google account's email reaches the same `uid`.
- AGENTS.md / CLAUDE.md: replace "Auth is Google-only" with Google + email
  link via Firebase Auth, keeping the "don't add other providers without a
  product decision" guidance. Update AGENTS.md's intro "Users sign in with
  Google" accordingly.
