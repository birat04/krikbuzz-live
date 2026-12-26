# Krikbuzz Live — Progress Log

## Current Status
- **Active Phase:** Phase 2 Complete (ready for Phase 3 — Match APIs, simulator, scoreboard)
- **Completed Phases:** Phase 1, Phase 2

## Phase Checklist
- [x] Phase 1: Monorepo, TypeScript, Docker, PostgreSQL, Redis, Prisma
- [x] Phase 2: Schema, migrations, seed, authentication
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
- **2026-12-26 (Phase 2):**
  - Implemented full 10-model Prisma schema (`User`, `Team`, `Player`, `Match`, `Innings`, `Ball`, `Prediction`, `PredictionResult`, `ChatMessage`, `Commentary`) with required unique constraints and indexes; applied migration `20261226063304_init_schema`.
  - Added `apps/api/scripts/run-prisma.mjs` so Prisma CLI commands load the workspace root `.env` consistently.
  - Implemented idempotent seed (`apps/api/src/db/seed.ts` + `apps/api/prisma/seed.ts`) bootstrapping admin from `ADMIN_EMAIL`/`ADMIN_PASSWORD` and creating fictional teams (`BLR`, `MUM`), 22 players, and the `demo` match.
  - Implemented JWT + `bcrypt` auth (`signup`, `login`, `me`, `logout` with `tokenVersion` invalidation), RBAC middleware (`requireAuth`, `requireRole`), Redis sliding-window rate limiter (`429` + `Retry-After`), and standardized JSON error handling.

## Known Issues
- None yet.
