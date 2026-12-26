# Krikbuzz Live

A real-time cricket match centre with deterministic ball-by-ball simulation, race-free WebSocket replay and gap repair, over predictions with an atomic lock boundary and leaderboard, moderated fan chat, async AI commentary, and a grounded **Ask the Match** assistant.

## Architecture

```mermaid
flowchart LR
  Web["Next.js Web (apps/web :3000)"] -- "REST + JWT" --> API["Express API + WS (apps/api :4000)"]
  Web -- "WS /ws?matchId=demo&since=N" --> API
  API -- "Prisma + Row Locks" --> PG[("PostgreSQL 16")]
  API -- "Pub/Sub, BullMQ, Rate Limit, Sim Lock" --> Redis[("Redis 7")]
  API -- "@google/genai" --> Gemini["Google Gemini API"]
```

## Monorepo Layout

- `apps/web` — Next.js 15 (App Router), React 19, Tailwind CSS v4, TanStack Query, Zustand
- `apps/api` — Node.js 22, Express, `ws`, Prisma, PostgreSQL, Redis, BullMQ, `@google/genai`
- `packages/shared` — Shared Zod schemas and TypeScript types for REST and WebSocket payloads
- `scripts/load-test.mjs` — Concurrent WebSocket load & ordering verification script
- `e2e/smoke.spec.ts` — Playwright end-to-end smoke test

## Quick Start (Docker Compose)

1. Clone the repository and copy `.env.example`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL, Redis, API (runs migrations + idempotent seed + demo simulator), and Web:
   ```bash
   docker-compose up --build
   ```
   - Web UI: `http://localhost:3000`
   - API Health: `http://localhost:4000/api/health`
   - WebSocket: `ws://localhost:4000/ws?matchId=demo&since=0`

## Local Development Setup

Prerequisites: Node.js `>= 22`, `pnpm >= 10`, Docker & Docker Compose.

```bash
cp .env.example .env
docker-compose up -d --wait postgres redis
pnpm install
pnpm db:generate
pnpm --filter @krikbuzz/api db:migrate --name init_schema
pnpm db:seed
pnpm dev
```

### Admin Bootstrap

The idempotent seed script (`pnpm db:seed`) creates the admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD` (default `admin@krikbuzz.live` / `AdminPassword123!`). Log in at `/login` to access `/admin` (simulator start/stop/step controls, user list, chat monitor, and prediction stats).

## REST & WebSocket API

### REST Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{"status":"ok"}` |
| `GET` | `/api/health/ready` | Public | Checks PostgreSQL and Redis connectivity |
| `POST` | `/api/auth/signup` | Public | Registers a `fan` (`{email,password,name}`) → `{token,user}` |
| `POST` | `/api/auth/login` | Public | Logs in (`{email,password}`) → `{token,user}` |
| `GET` | `/api/auth/me` | Bearer | Returns current user |
| `POST` | `/api/auth/logout` | Bearer | Increments `tokenVersion`, invalidating existing JWTs |
| `GET` | `/api/matches` | Public | Lists matches with derived scoreboard summary |
| `GET` | `/api/matches/:id` | Public | Match detail, teams, players, current batters/bowler, scorecard |
| `GET` | `/api/matches/:id/balls?since=N` | Public | Returns balls with `seq > N` ascending (`since` defaults to `0`) |
| `POST` | `/api/matches/:id/simulate` | Admin | `{"action":"start"\|"stop"\|"step"}` (empty body = `start`) |
| `POST` | `/api/matches/:id/predictions` | Fan | `{innings,over,bucket}` (`0-5`, `6-10`, `11+`), locked on first ball |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | User's predictions and results for the match |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked leaderboard (points desc, exact desc, shared ties) |
| `GET` | `/api/matches/:id/chat` | Public | Recent fan chat messages |
| `POST` | `/api/matches/:id/chat` | Fan | `{text}` (1–300 chars; 5/10s Redis limit; Gemini moderated) |
| `GET` | `/api/matches/:id/commentary` | Public | Ball-by-ball commentary history |
| `POST` | `/api/matches/:id/ask` | Fan | `{question}` → grounded `{"answer":"..."}` |
| `GET` | `/api/admin/overview` | Admin | Registered users, chat monitor, prediction statistics |

Errors use `{"error":{"code":"...","message":"..."}}` (`400` validation, `401` unauthenticated, `403` forbidden, `404` not found, `409` conflict/locked, `422` abusive content, `429` rate limited with `Retry-After`, `503` AI/moderation unavailable).

### WebSocket Protocol (`/ws`)

Connect to `ws://localhost:4000/ws?matchId=demo&since=100`.

- **Ball payload:** `{"type":"ball","seq":101,"matchId":"demo","innings":1,"over":10,"ball":2,"runs":4,"wicket":false,...}`
- **Non-ball payloads:** `commentary` (`ballSeq`, `text`, `source`), `chat`, `prediction_result`.
- **Replay-to-live handoff:** Subscribes to Redis Pub/Sub and buffers → replays PostgreSQL balls with `seq > since` → drains buffer skipping `seq <= lastSent` → switches to live.
- **Gap repair:** Serialized per-connection send chain backfills from PostgreSQL whenever `seq > lastSent + 1`, plus a periodic `Match.lastSeq` check for missing final balls.
- **Slow consumers:** Bounded outbound queue & `ws.bufferedAmount`; overflow closes with `4008` so clients reconnect with `since=<lastAppliedSeq>`.

## Tests & Verification

```bash
# Unit & integration tests (requires Postgres & Redis running)
pnpm test

# Typecheck, lint, and production build
pnpm typecheck
pnpm lint
pnpm build

# Playwright end-to-end smoke test
pnpm test:e2e

# WebSocket load test against running API
pnpm load-test -- --clients=50 --duration=5
```

## Production Deployment

- Use multi-stage Dockerfiles ([apps/api/Dockerfile](apps/api/Dockerfile), [apps/web/Dockerfile](apps/web/Dockerfile)), which run as non-root users with HTTP health checks.
- Terminate TLS at a reverse proxy / load balancer (e.g., Nginx, Envoy, or cloud ALB) and serve `https://` and `wss://` (`NEXT_PUBLIC_API_URL=https://api.example.com`, `NEXT_PUBLIC_WS_URL=wss://api.example.com`).
- Set `NODE_ENV=production`, a strong `JWT_SECRET`, `CORS_ORIGIN` restricted to your frontend origin, and `GEMINI_API_KEY`. `GEMINI_MOCK_MODE` is ignored in production.

## Scaling to 100,000 Concurrent Fans (Architecture Design)

> **Note:** This section describes an architectural design for horizontal scale and is **not** a tested capability (the local load test verified 50 concurrent WebSocket clients).

- **Horizontal WebSocket Nodes:** Run stateless API/WS pods behind a Layer-7 load balancer supporting WebSocket upgrades (`wss://`).
- **Redis Pub/Sub Fan-Out:** Each WS node holds a single Redis subscription per active `matchId` and fans out events in-memory to all local sockets, avoiding O(clients) Redis connections.
- **Simulator Singleton:** Only one API instance runs the `demo` simulator at a time via `RedisDistributedLock` (`PX`/`NX` + renewal).
- **Connection & Buffer Limits:** Enforce per-node connection caps, OS file-descriptor limits, and `4008` slow-consumer disconnects so a stalled client cannot exhaust node memory.
- **Mass-Reconnect Replay Protection:** During a network blip or deploy, 100k clients reconnecting with `?since=N` must not stampede PostgreSQL:
  - Cache recent balls (e.g., last 500 `seq`s) in Redis (`ZSET` or `LIST`) or a read-through in-memory ring buffer per match so replay reads hit memory/Redis instead of PostgreSQL.
  - Use client-side exponential backoff with jitter (`MatchWsClient`) and route cold historical replays (`since = 0`) to a PostgreSQL read replica.
# krikbuzz-live
