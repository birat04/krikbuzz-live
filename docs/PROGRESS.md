# Krikbuzz Live — Progress Log

## Current Status
- **Active Phase:** Phase 1 Complete (ready for Phase 2 — Schema, migrations, seed, authentication)
- **Completed Phases:** Phase 1

## Phase Checklist
- [x] Phase 1: Monorepo, TypeScript, Docker, PostgreSQL, Redis, Prisma
- [ ] Phase 2: Schema, migrations, seed, authentication
- [ ] Phase 3: Match APIs, simulator, scoreboard
- [ ] Phase 4: WebSocket, sequencing, replay, gap repair
- [ ] Phase 5: Predictions and leaderboard
- [ ] Phase 6: Chat, moderation, rate limiting
- [ ] Phase 7: Commentary and Ask the Match
- [ ] Phase 8: Responsive frontend and admin
- [ ] Phase 9: Full test pass, load test script, fixes
- [ ] Phase 10: Documentation and deployment

## Decisions & Notes
- **2026-12-26 (Phase 1):**
  - Initialized git repository in `/Users/apple/Desktop/krikbuzz` and saved specification to `docs/SPEC.md`.
  - Using pnpm workspaces (`apps/*`, `packages/*`) with strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`).
  - Using ESLint v9 flat config (`eslint.config.mjs`) across the monorepo.
  - Using `docker-compose.yml` with PostgreSQL 16 (`postgres:16-alpine`) and Redis 7 (`redis:7-alpine`) for local development and testing.
  - Prisma 6 (`prisma` + `@prisma/client`) chosen for stable PostgreSQL support and straightforward `DATABASE_URL` env configuration.
  - `apps/web` uses Next.js 15 App Router with Tailwind CSS v4, dark navy/black background (`#070B14`), and electric green accent (`#00E676`).
  - Mapped `docker-compose.yml` host ports to `5434:5432` (PostgreSQL) and `6380:6379` (Redis) via `POSTGRES_PORT` / `REDIS_PORT` defaults to avoid colliding with existing host services on `5433` and `6379`.
  - Configured `pnpm.onlyBuiltDependencies` in root `package.json` for `@prisma/client`, `@prisma/engines`, `esbuild`, `prisma`, and `sharp`.

## Known Issues
- None yet.
