# Krikbuzz Live — Progress Log

## Current Status
- **Active Phase:** All 10 Phases Complete
- **Completed Phases:** Phase 1, Phase 2, Phase 3, Phase 4, Phase 5, Phase 6, Phase 7, Phase 8, Phase 9, Phase 10

## Phase Checklist
- [x] Phase 1: Monorepo, TypeScript, Docker, PostgreSQL, Redis, Prisma
- [x] Phase 2: Schema, migrations, seed, authentication
- [x] Phase 3: Match APIs, simulator, scoreboard
- [x] Phase 4: WebSocket, sequencing, replay, gap repair
- [x] Phase 5: Predictions and leaderboard
- [x] Phase 6: Chat, moderation, rate limiting
- [x] Phase 7: Commentary and Ask the Match
- [x] Phase 8: Responsive frontend and admin
- [x] Phase 9: Full test pass, load test script, fixes
- [x] Phase 10: Documentation and deployment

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
- **2026-12-26 (Phase 3):**
  - Built pure deterministic cricket simulator engine (`apps/api/src/simulator/engine.ts`) using Mulberry32 PRNG (`SIM_SEED`), handling 0/1/2/3/4/6, wickets, wides/no-balls (repeating ball number), free hits (only `run_out` allowed), strike rotation, over/bowler rotation (`maxOversPerBowler`), all-out/target-chased/overs-complete, and continuous multi-game innings transitions without resetting `seq`.
  - Implemented `RedisDistributedLock` (`apps/api/src/simulator/lock.ts`) and `SimulatorManager` (`apps/api/src/simulator/runner.ts`) with `SELECT ... FOR UPDATE` row-locked sequence allocation on `Match.lastSeq`, persistent `Match.simState` recovery, and automatic `demo` match execution on server start.
  - Implemented derived scoreboard (`apps/api/src/modules/matches/scoreboard.ts`), match service (`matches.service.ts`), and REST endpoints (`GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=N`, `POST /api/matches/:id/simulate`).
- **2026-12-26 (Phase 4):**
  - Added `CommentaryEventSchema`, `ChatEventSchema`, `PredictionResultEventSchema`, `WsServerEventSchema`, and `WS_CLOSE_CODES` (`4008` slow consumer) to `@krikbuzz/shared`.
  - Implemented `MatchPubSubHub` (`apps/api/src/websocket/pubsub.ts`) publishing committed balls to Redis Pub/Sub only after PostgreSQL transaction commit.
  - Implemented WebSocket server (`apps/api/src/websocket/server.ts`) on `/ws` with Origin check, 4-step race-free replay-to-live handoff, serialized per-connection send/gap-repair queue (immediate gap repair + periodic `Match.lastSeq` check), bounded slow-consumer close (`4008`), and ping/pong liveness.
  - Added `MatchWsClient` (`apps/web/src/lib/wsClient.ts`) with exponential backoff + jitter and duplicate `seq` filtering.
  - Configured `fileParallelism: false` in `apps/api/vitest.config.ts` so integration test suites sharing PostgreSQL `demo` match and Redis run deterministically.
- **2026-12-26 (Phase 5):**
  - Added `CreatePredictionSchema` and `LeaderboardEntrySchema` to `@krikbuzz/shared`.
  - Implemented prediction scoring (`scoring.ts`: 10 exact, 3 adjacent via `6-10`, 0 miss, shared-rank leaderboard sorting) and atomic prediction placement (`predictions.service.ts`) locking the `Match` row (`FOR UPDATE`) to enforce the first-delivery lock boundary and one-prediction-per-(user, match, innings, over) rule.
  - Wired idempotent over scoring (`scoreCompletedOverTx`) and unstarted-over voiding (`voidUnstartedOversTx`) into `stepMatch`, publishing `prediction_result` events over Redis Pub/Sub after commit.
  - Added `POST /api/matches/:id/predictions`, `GET /api/matches/:id/predictions/me`, and `GET /api/matches/:id/leaderboard`.
- **2026-12-26 (Phase 6):**
  - Installed `@google/genai` SDK and implemented `gemini.client.ts` (`moderateWithGemini` with strict 4s timeout and JSON schema output).
  - Added `CreateChatMessageSchema` (1–300 chars) to `@krikbuzz/shared`.
  - Implemented `chat.service.ts` and `chat.routes.ts` (`POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`) enforcing exact order: `authenticate -> validate -> rate limit (5 msgs / 10s atomic Redis sliding window) -> moderate -> persist -> broadcast`.
  - Enforced fail-closed moderation: abusive content returns `422 ABUSIVE_CONTENT`, moderation outage/timeout returns `503 MODERATION_UNAVAILABLE` without persisting or broadcasting.
- **2026-12-26 (Phase 7):**
  - Installed `bullmq` and implemented async commentary queue & worker (`apps/api/src/modules/ai/commentary.queue.ts`) with concurrency 2, rate cap (10/min), 4s Gemini timeout, 2 attempts, stale-job dropping (>15s or >5 seqs behind), and deterministic template fallback (`commentary.template.ts`, marked `source: "template"`).
  - Wired non-blocking commentary enqueueing on committed balls (`ensureCommentaryHook`) and `GET /api/matches/:id/commentary`.
  - Implemented grounded Ask the Match (`apps/api/src/modules/ai/ask.service.ts`) mapping questions to typed read-only PostgreSQL queries, refusing out-of-scope/prompt-injection questions, and returning `503 AI_UNAVAILABLE` when Gemini is unconfigured or failing on supported queries.
  - Added `POST /api/matches/:id/ask` with `requireAuth` and Redis rate limiting (10 req / 60s).
- **2026-12-26 (Phase 8):**
  - Added admin overview API (`GET /api/admin/overview` in `apps/api/src/modules/admin/admin.routes.ts`) and RBAC test (`admin.test.ts`).
  - Built typed REST client (`apps/web/src/lib/api.ts`), Zustand auth store (`apps/web/src/store/authStore.ts`), `Providers`, `Navbar`, and accessible `StateViews` (`LoadingCard`, `ErrorBanner`, `EmptyState`, `ConnectionBadge`).
  - Built responsive dark-theme Match Centre (`/`), Live Dashboard (`/matches/[id]` with mobile tabs & desktop multi-column layout, real-time WS updates, `ScoreboardCard`, `PredictionsPanel`, `ChatAndAskPanel`, scorecard & commentary), Auth (`/login`, `/signup`), protected Profile (`/profile`), and protected Admin Console (`/admin` with simulator start/stop/step, users, chat monitor, prediction stats).
  - Updated `predictions.test.ts` to select an unplayed over dynamically across repeated test runs.
- **2026-12-26 (Phase 9):**
  - Added Playwright E2E smoke test (`playwright.config.ts`, `e2e/smoke.spec.ts`) covering fan sign up, live WebSocket score updates, over prediction submission, and fan chat.
  - Added `GEMINI_MOCK_MODE` (non-production only) for E2E testing without a live Gemini key while running real PostgreSQL, Redis, Express, WebSocket, and Next.js.
  - Added WebSocket load test script (`scripts/load-test.mjs` / `pnpm load-test`), verified with 50 concurrent WS clients receiving 500 ball deliveries with 0 duplicates, 0 out-of-order deliveries, 0 gaps, and 0 errors.
- **2026-12-26 (Phase 10):**
  - Added multi-stage non-root Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`), `.dockerignore`, `apps/api/docker-entrypoint.sh` (auto-applies `prisma migrate deploy` + idempotent seed), and Next.js `output: "standalone"`.
  - Updated `docker-compose.yml` to run `postgres`, `redis`, `api`, and `web` with health checks; verified `docker-compose up -d --build --wait` with all 4 containers healthy and serving `/api/health`, `/api/health/ready`, and `/`.
  - Updated `.env.example` and `README.md` with architecture diagram, fresh-clone setup, REST/WS API reference, testing, production TLS/`wss://` deployment, and 100k-fan scaling design (explicitly marked as design, not tested).
- **2026-12-26 (Post-Phase 10 Enhancements):**
  - Updated default `SIM_INTERVAL_MS` to `15000` (15s) across `.env`, `.env.example`, `docker-compose.yml`, and `env.ts` for realistic match pacing.
  - Seeded 4 live matches across Country & Club categories (`demo` T20 Club, `bhr-aur-odi` ODI Country, `alb-ind-t20` T20I Country, `cap-syd-club` T20 Club) with 8 teams and 88 players, and updated `server.ts` to start all live match simulators with distinct per-match seeds.
  - Added derived Match Highlights (`deriveMatchHighlights` in `scoreboard.ts`, `GET /api/matches/:id/highlights`, `HighlightsPanel.tsx`) and Country/Club filter tabs on Match Centre (`/`).

## Known Issues
- None yet.
