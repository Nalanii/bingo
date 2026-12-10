# CLAUDE.md

Automated-contributor instructions for this repo live in **[AGENTS.md](AGENTS.md)**.
Read it before making changes. Highlights:

- Everything is public — keep code and commits professional.
- Mobile + desktop must both work; design mobile-first.
- Keep it fun and funky; use the design tokens in `src/app/globals.css`.
- Server Components by default; mutations via Server Actions/Route Handlers.
- Auth is Google + email link (Firebase; no other providers without a product decision); data access is Firestore via the Admin SDK only.
- Before committing or pushing (to `main` or a PR): `npm run lint && npm run format:check && npm run typecheck && npm test && npm run build`. A pre-commit hook formats staged files; never skip it with `--no-verify`.
- Use Conventional Commits.
