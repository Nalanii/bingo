# 🎉 Bingoal

![Next.js](https://img.shields.io/badge/Next.js-16.3-grey?style=for-the-badge&logo=next.js&logoColor=white&labelColor=000000)
![React](https://img.shields.io/badge/React-19.2-grey?style=for-the-badge&logo=react&logoColor=black&labelColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-grey?style=for-the-badge&logo=typescript&logoColor=white&labelColor=3178C6)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-grey?style=for-the-badge&logo=tailwindcss&logoColor=white&labelColor=06B6D4)
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-purple?style=for-the-badge)

Fun, funky **goal & event bingo cards** you can build, track, and complete.

🔥 Live Link: [bingo-psi-liart.vercel.app](https://bingo-psi-liart.vercel.app/)

> **Status:** feature-complete — sign in, build a card, play it, log
> completions with photos, get an animated BINGO celebration, and export a
> finished card as an image. See the [GitHub Issues](../../issues) board for
> what's next.

## Why

Habit trackers and bucket lists are lists — easy to abandon, no payoff moment.
Bingoal turns the same goals into a bingo card: fill a row, column, or
diagonal and it celebrates with an actual BINGO. Building the card is part of
the fun, and it works for anything with discrete, trackable goals — a reading
challenge, a year of adventures, a chore chart — not just games.

## Features

- 🔐 **Google or email-link sign-in** — one-tap Google, or a passwordless
  link sent to your inbox. Nothing to remember.
- 🗂️ **Unlimited cards** — every signed-in user can make as many as they like.
- 🔲 **3×3 or 5×5** grids, with an optional **free space**.
- ✅ **Two square types** — _check_ (one and done) and _counter_ (reach a target).
- 🎲 **Random or set order** — shuffle squares into a fixed layout, or keep your order.
- 🕒 **Completion logging** — tap a square or **+** to log it with a date
  (today or a past day), an optional photo and a note, all in one step. Edits
  in the square's history save automatically.
- 🏆 **Animated BINGO celebration** — completed rows, columns, and diagonals
  (plus a full blackout) trigger a confetti celebration.
- 🖼️ **Export to image** — export a card as square PNG pages: the board first,
  then one page per note ("(cont.)" past 9 entries), with a toggle to drop the
  notes/photos. Download each image, or Save all (a share sheet on phones,
  individual downloads on desktop).
- 💌 **Share a copy** — send a finished card to friends; each one who accepts
  gets their own shuffled copy to play, with your hidden squares left blank.
- ✏️ **Full card management** — edit, archive (view only, reversible) or delete a card at any time.
- 📱 **Mobile & desktop friendly** — built responsive from the first pixel.

## Requirements

- Node.js 20+ and npm
- A [Firebase](https://firebase.google.com) project with Firestore and
  Authentication enabled
- The Google sign-in provider enabled in Firebase Authentication
- The Email/Password provider with **Email link (passwordless sign-in)**
  enabled in Firebase Authentication

## Setup

1. **Install**

   ```bash
   npm install
   ```

2. **Configure environment**

   Copy the example env file and fill in your values:

   ```bash
   cp .env.example .env.local
   ```

   You'll need your Firebase web app config (Project settings → General →
   Your apps) and an Admin SDK service account key (Project settings →
   Service accounts → Generate new private key).

   | Variable                           | Required | Description                                            |
   | ---------------------------------- | -------- | ------------------------------------------------------ |
   | `NEXT_PUBLIC_FIREBASE_API_KEY`     | Yes      | Firebase web app config. Safe to expose to the client. |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Yes      | Firebase web app config. Safe to expose to the client. |
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID`  | Yes      | Firebase web app config. Safe to expose to the client. |
   | `NEXT_PUBLIC_FIREBASE_APP_ID`      | Yes      | Firebase web app config. Safe to expose to the client. |
   | `FIREBASE_PROJECT_ID`              | Yes      | Admin SDK service account. Server-only, never expose.  |
   | `FIREBASE_CLIENT_EMAIL`            | Yes      | Admin SDK service account. Server-only, never expose.  |
   | `FIREBASE_PRIVATE_KEY`             | Yes      | Admin SDK service account. Server-only, never expose.  |
   | `NEXT_PUBLIC_SITE_URL`             | Yes      | Base URL of the app, no trailing slash.                |

3. **Enable sign-in providers**

   In the Firebase console: **Authentication → Sign-in method → Google**,
   enable the provider. Then enable **Email/Password** and turn on **Email
   link (passwordless sign-in)**. Add `localhost` (and your production domain)
   to **Authentication → Settings → Authorized domains** — the email link's
   continue URL points at your site, so its domain must be listed.

4. **Set up Firestore**

   In the Firebase console, create a Firestore database (production mode is
   fine — `firestore.rules` denies all direct client access already). Deploy
   the rules file once you have the Firebase CLI set up:

   ```bash
   npx firebase-tools deploy --only firestore:rules
   ```

5. **Run**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3001](http://localhost:3001).

## Usage

1. Sign in from the landing page — with Google, or enter your email and open
   the link we send you.
2. Build a card: pick a 3×3 or 5×5 grid, an optional free space, and fill in
   each square as either a one-and-done **check** or a **counter** goal.
3. Play it: tap a check square, or **+** on a counter, to log it with a date,
   photo and note, then tap **Add**. Tap a done check square, or any square's
   date, to see its history, where edits save automatically; **−** takes a
   counter back one.
4. Complete a row, column, or diagonal for a **BINGO** celebration — or fill
   the whole card for a full blackout celebration.

## Deploying to Vercel

1. Import the repo into Vercel.
2. Add all variables from `.env.example` to the Vercel project.
3. Add your Vercel production domain to Firebase Authentication's
   **Authorized domains** list.
4. Deploy.

### Monitoring

`GET /api/health` returns `{ "status": "ok", "commit": "<sha>" }`. It loads the
Firebase Admin SDK module, so an SDK load failure turns it into a `500`. It
makes no Firestore reads and needs no auth.

The `Smoke check` workflow (`.github/workflows/smoke.yml`) checks `/api/health`
(including that it reports the deployed commit) and `/` on the production
domain. It runs after each successful Vercel production deployment, every 15
minutes, and on demand (Actions tab, **Run workflow**). Set the optional repo
variable `PRODUCTION_URL` to override the URL it checks.

A failed run opens (or comments on) a "Production smoke check failed" issue
assigned to the repo owner, which notifies them per their GitHub notification
settings (email, web, or mobile). Close the issue when production is healthy
again. The issue exists because GitHub's own failed-run email only reaches the
actor who triggered the run: Vercel's bot for deploy runs, or whoever last
changed the cron line for scheduled runs. GitHub disables scheduled workflows in
public repos after 60 days without repo activity, so the periodic check stops
until the workflow is re-enabled.

For a backup that lives outside GitHub, add a free uptime monitor (for example
UptimeRobot or Better Stack):

1. Create an HTTP(S) monitor for `https://bingo-psi-liart.vercel.app/api/health`.
2. Set the interval to 5 minutes and check for status `200` (or the keyword
   `"ok"`).
3. Add your email or push notification as the alert contact.

## Scripts

| Script                | Does                                                 |
| --------------------- | ---------------------------------------------------- |
| `npm run dev`         | Start the dev server                                 |
| `npm run build`       | Production build                                     |
| `npm run start`       | Run the production build                             |
| `npm run lint`        | ESLint                                               |
| `npm run typecheck`   | TypeScript, no emit                                  |
| `npm run format`      | Prettier write                                       |
| `npm test`            | Unit tests (Vitest)                                  |
| `npm run test:e2e`    | End-to-end tests (Playwright, on Firebase emulators) |
| `npm run test:e2e:ui` | The same, in Playwright's UI mode                    |

### End-to-end tests

The Playwright suite runs against local [Firebase
emulators](https://firebase.google.com/docs/emulator-suite), so it needs no
Firebase project or credentials. You need:

- **Java 25 or newer** on your `PATH` (check with `java -version`)
- Playwright's browser: `npx playwright install chromium`

```bash
npm run test:e2e
```

This starts the emulators (downloaded on first use), builds the app, serves it
on port 3101 and runs the signed-out and signed-in specs, then shuts everything
down. A dev server on port 3001 is left alone. Ports 3101, 8080, 9099 and 9199
must be free.

To run one spec:

```bash
npx firebase emulators:exec --project demo-bingoal --only auth,firestore,storage "playwright test e2e/landing.spec.ts"
```

The run always overrides the Firebase values in your `.env.local` with ones for
an offline `demo-` project, and stops before the first test if the emulators
aren't there. It leaves that build in `.next`, so run `npm run build` again
before `npm run start`.

## Project Structure

```
src/
  app/
    page.tsx                 # funky landing page
    api/auth/session/route.ts # verifies ID token, mints/clears session cookie
    dashboard/               # authed area (card list, builder, play view)
  components/                # UI + feature components
  lib/
    firebase/                 # client.ts (browser SDK), admin.ts (server SDK)
    firestore/                # profiles.ts, cards.ts — Admin SDK data access
    auth.ts                   # getUser() helper (verifies the session cookie)
firestore.rules               # denies all direct client access
firebase.json                 # Firebase CLI config: rules, indexes, emulators
e2e/                           # Playwright end-to-end specs (signed-in/ needs a session)
docs/
  ARCHITECTURE.md           # how it fits together + the data model
```

Conventions for automated contributors (stack, commit style, checks to run
before a PR) live in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
