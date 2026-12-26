# MASTER BUILD PROMPT: KRIKBUZZ LIVE

## 0. Your role and working rules

Act as a senior full-stack engineer, backend architect, UI/UX designer and DevOps engineer. Build **Krikbuzz Live**, a real-time cricket match centre with AI commentary, over predictions, fan chat, a leaderboard and an AI match assistant.

Build a working product with persistent data, real APIs, real-time communication, authentication and automated tests. Work directly in this workspace and create the files. Do not stop at a plan or snippets.

Rules:
1. Inspect the workspace first. Do not overwrite existing work without saying so.
2. Save this specification as `docs/SPEC.md`. Maintain `docs/PROGRESS.md` (phase status, decisions, known issues). Read both at the start of every new session and resume from there.
3. Work one phase at a time (section 14). Do not start a phase while the previous one fails.
4. Run commands yourself and report real output. Never claim something works or a test passes without running it. If you cannot run commands, say so and give me the exact commands.
5. No TODOs or stubs for mandatory features. No mock API responses in place of backend functionality.
6. Check current official docs for library and SDK usage instead of relying on memory. Pin dependency versions and commit the lockfile.
7. Ask me only when blocked. Otherwise make a sensible choice and record it in `docs/PROGRESS.md`.
8. Where this spec is silent, prefer correctness, reliability and security over visual polish.

## 1. Stack

- **Monorepo:** pnpm workspaces, strict TypeScript
- **Frontend:** Next.js (App Router), React, Tailwind CSS, shadcn/ui, Lucide React, TanStack Query, Zustand only for shared client state
- **Backend:** Node.js LTS, Express, `ws`, JWT, bcrypt, Zod, Pino
- **Data:** PostgreSQL, Prisma
- **Realtime and jobs:** Redis Pub/Sub, BullMQ
- **AI:** Google Gemini through the current official Google Gen AI SDK. Read the model name from `GEMINI_MODEL`
- **Infra:** Docker, Docker Compose
- **Tests:** Vitest, Supertest, Playwright for one end-to-end smoke test

## 2. Project structure

```
krikbuzz-live/
├── apps/
│   ├── web/            app/ components/ hooks/ lib/
│   └── api/
│       ├── src/        modules/{auth,matches,predictions,leaderboard,chat,ai}/
│       │               websocket/ simulator/ middleware/ config/
│       └── prisma/
├── packages/shared/    Zod schemas and types for REST and WS payloads
├── docs/
├── docker-compose.yml
├── .env.example
└── README.md
```

Validate environment variables at startup and fail with a clear message.

## 3. Design

A premium cricket broadcasting platform, inspired by ESPN Cricinfo, Cricbuzz and modern dark sports dashboards. Do not copy their logos, assets or text. Use fictional teams and players.

- Dark navy/black background, electric green accent
- Large, readable score with tabular numerals
- Card-based layout, subtle transitions, respect `prefers-reduced-motion`
- Mobile-first: tabs on mobile, multi-column on desktop
- Loading, empty, error and reconnecting states everywhere
- Keyboard accessible, good contrast, meaning never carried by colour alone

## 4. Pages

- **Match centre (`/`):** branding, live indicator, scoreboard, batting and bowling teams, run rate, recent balls, commentary, match navigation
- **Live dashboard (`/matches/[id]`):** header, scoreboard, current batters and bowler, recent overs, ball-by-ball commentary, innings statistics, partnership, predictions, leaderboard, fan chat, Ask the Match
- **Auth:** sign up, log in, log out, profile, protected routes
- **Predictions:** pick 0-5, 6-10 or 11+, lock status, my prediction, result, leaderboard
- **Chat:** avatars, names, timestamps, scrollable history, moderation and rate-limit feedback
- **Admin (`/admin`):** match management, start/stop/step simulator, registered users, chat monitor, prediction statistics

## 5. REST API contract

Implement these paths and shapes exactly.

| Method | Path | Auth |
|---|---|---|
| GET | `/api/health` → `{"status":"ok"}` | public |
| POST | `/api/auth/signup` `{email,password,name}` | public |
| POST | `/api/auth/login` `{email,password}` | public |
| GET | `/api/matches` | public |
| GET | `/api/matches/:id/balls?since=100` → `{"balls":[]}` | public |
| POST | `/api/matches/:id/predictions` `{innings,over,bucket}` | fan |
| GET | `/api/matches/:id/leaderboard` | public |
| POST | `/api/matches/:id/chat` `{text}` | fan |
| POST | `/api/matches/:id/ask` `{question}` → `{"answer":"..."}` | fan |
| POST | `/api/matches/:id/simulate` | admin |

Signup and login both return:

```json
{"token":"JWT","user":{"id":"...","email":"...","name":"...","role":"fan"}}
```

`balls?since=N` returns every ball with `seq > N`, ascending. `since` defaults to 0.

`simulate` accepts an optional `{"action":"start"|"stop"|"step"}`; an empty body means `start`. Starting twice must not create two loops.

You may add supporting endpoints (match detail and scorecard, commentary history, chat history, current user, logout, my predictions, admin lists and statistics). Document them. Do not change the ones above.

Errors use `{"error":{"code":"...","message":"..."}}` with 400 validation, 401 unauthenticated, 403 forbidden, 404 not found, 409 conflict or locked, 422 abusive content, 429 rate limited (with `Retry-After`), 503 AI unavailable.

## 6. Authentication and security

- bcrypt hashing, expiring JWTs, Bearer validation on every protected route
- Public signup always creates `fan`; ignore any `role` in the request
- Bootstrap the admin from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the seed script
- Logout invalidates existing tokens (for example with a `tokenVersion` on User)
- Helmet, CORS allow-list, request size limits, WebSocket origin check
- Rate-limit login, signup and ask
- Render chat and AI text as plain text, never raw HTML
- Never log passwords, tokens or API keys. No secrets in the repo or in the frontend bundle

## 7. Simulator

Automatically create and run a match with ID `demo`.

- Deterministic engine, separate from I/O, with `SIM_SEED`
- One delivery every `SIM_INTERVAL_MS` (default 2500, so there is always at least one every 3 seconds)
- Generate 0, 1, 2, 3, 4, 6, wickets, wides and no-balls; record extras separately
- Six legal deliveries make an over; wides and no-balls are not legal deliveries
- Handle strike rotation, over changes, bowler changes (no consecutive overs, respect the per-bowler limit), all out, target chased, overs complete and innings transitions
- On a free hit after a no-ball, only dismissals allowed by the rules are possible
- Never produce impossible states
- **Continuous running:** when a two-innings game ends, start a new game in the same `demo` match. Innings numbers keep increasing (1,2 then 3,4 and so on) and sequence numbers never reset
- Restarting the server resumes from stored state
- With several API instances, only one runs the simulator (Redis lock with renewal)

Conventions: `over` is 1-based. `ball` is the legal ball being bowled in that over (1-6), so a wide or no-ball repeats the number. `runs` is the total runs from the delivery, including extras.

Derive the scoreboard from stored deliveries. Run rate = runs × 6 / legal balls.

## 8. Realtime (the most important part)

Endpoint: `ws://localhost:4000/ws?matchId=demo&since=100`

```json
{"type":"ball","seq":101,"matchId":"demo","innings":1,"over":10,"ball":2,"runs":4,"wicket":false}
```

Extra fields may be added, but these must stay.

**Sequence allocation.** In one transaction, increment `Match.lastSeq` with a row lock and insert the ball. Publish only after commit. Unique constraint on `(matchId, seq)`.

**Race-free replay-to-live handoff**, per connection:
1. Subscribe to the match channel and buffer incoming balls.
2. Read stored balls with `seq > since` and send them in order, tracking `lastSent`.
3. Drain the buffer, skipping `seq <= lastSent`.
4. Switch to live.

**Gap repair.** Redis Pub/Sub can drop messages and a process can crash between commit and publish. If an incoming `seq > lastSent + 1`, fetch the missing balls from PostgreSQL before sending it. Also check `Match.lastSeq` periodically to catch a missing final ball. Serialise sends per connection so two repairs cannot interleave.

**Slow consumers.** Bound the per-connection queue and `bufferedAmount`. On overflow, close with a documented code. The client reconnects with `since=<last applied seq>`. Never silently drop a ball.

**Liveness.** Ping/pong, clean up dead connections, client reconnect with exponential backoff and jitter. The client ignores duplicate seqs.

Also send `commentary` (with `ballSeq`), `chat` and `prediction_result` messages. These do not use ball sequence numbers; clients reload their history over REST after reconnecting.

## 9. Predictions and leaderboard

- A user predicts the next over's total runs, including extras
- One per user per `(match, innings, over)`
- Open until the first delivery of that over is committed, then locked. Enforce this on the server in a transaction that locks the same Match row as ball insertion
- No modification after locking
- 10 points for the correct bucket, 3 for an adjacent one (6-10 is adjacent to both others; 0-5 and 11+ are not adjacent), otherwise 0
- If the innings ends during the over, score the runs made. If the over never starts, void the prediction
- Scoring is idempotent
- Rank by points, then number of exact predictions; equal users share a rank

## 10. Chat

Order: authenticate → validate (1-300 characters) → rate limit → moderate → persist → broadcast.

- Maximum 5 messages per user per 10 seconds, using an atomic sliding window in Redis
- Abusive content returns 422
- If moderation is unavailable or times out, return 503 and do not store or broadcast. Never treat unmoderated text as approved

## 11. AI

**Commentary**
- Save ball → update state → broadcast ball → enqueue commentary. Gemini latency must never delay a ball
- Generate from ball data only; store and broadcast separately; one commentary per ball
- A delivery every 2.5 s is over 30,000 calls a day, so use a queue with a concurrency and rate cap, timeouts, limited retries and stale-job dropping
- When Gemini is not configured, over quota or failing, store template commentary marked `source: "template"`, never passed off as AI
- `AI_COMMENTARY_ENABLED` turns it off. Keep its quota from starving moderation and Ask

**Ask the Match**
- Map the question to a fixed set of typed, read-only queries (top scorer, wickets, run rate, runs needed, current bowler, previous over and so on)
- Build verified context from PostgreSQL and have Gemini phrase a short answer from that context only
- The model never writes or runs SQL and never invents a fact
- If the data does not support an answer, say so
- Treat the question as untrusted input; it cannot override these rules
- Say which innings or game the answer refers to when it could be ambiguous

## 12. Database

Prisma models: User, Match, Team, Player, Innings, Ball, Prediction, PredictionResult, ChatMessage, Commentary.

Required: unique email; unique `(matchId, seq)`; unique `(userId, matchId, innings, over)`; one result per prediction; one commentary per ball; foreign keys; indexes for replay, leaderboard and chat history; timestamps. Use migrations, an idempotent seed and transactions where consistency matters.

## 13. Tests

Use a real test PostgreSQL and Redis. Mock only Gemini.

- **Auth:** signup, login, bad credentials, roles, attempted admin signup
- **Cricket:** runs, boundaries, wickets, wides, no-balls, legal balls, run rate, innings transitions, seeded determinism, a long run checking invariants
- **Realtime:** ordering, replay, reconnect, multiple clients, balls inserted during replay, a lost Pub/Sub message, slow consumer, simulator restart
- **Predictions:** duplicates, concurrent requests, lock boundary, scoring, ranking
- **Chat:** rate limit, rejection, moderation outage, persistence
- **AI:** grounded answers, unknown-information refusal, commentary failure not blocking balls
- **End to end:** sign up, watch the score change, predict, chat

## 14. Phases

1. Monorepo, TypeScript, Docker, PostgreSQL, Redis, Prisma
2. Schema, migrations, seed, authentication
3. Match APIs, simulator, scoreboard
4. WebSocket, sequencing, replay, gap repair
5. Predictions and leaderboard
6. Chat, moderation, rate limiting
7. Commentary and Ask the Match
8. Responsive frontend and admin
9. Full test pass, load test script, fixes
10. Documentation and deployment

After each phase: write and run its tests, run typecheck and lint, fix errors, update `docs/PROGRESS.md`, commit if this is a git repository, and give a short report.

## 15. Deployment and documentation

- Multi-stage Dockerfiles, non-root users, health checks
- `docker compose up --build` starts web, API, PostgreSQL and Redis, applies migrations and seeds
- `.env.example` with every variable explained
- README: fresh-clone setup, admin bootstrap, REST and WebSocket docs, tests, production deployment (including `wss://` and TLS), architecture diagram
- A section on scaling to 100,000 concurrent fans: horizontal WebSocket nodes, load balancing, Redis fan-out, connection limits, database replay protection during mass reconnects. State it as a design, not a tested capability, unless a load test proves it

## 16. Acceptance criteria

- [ ] Users can register and log in; fan and admin permissions work
- [ ] The demo match runs continuously and the score is correct
- [ ] Every ball is stored with an increasing sequence number
- [ ] All clients receive every ball; reconnecting clients recover all missed balls in order
- [ ] Predictions lock correctly and the leaderboard is correct
- [ ] Chat has moderation and rate limiting
- [ ] Commentary is asynchronous; Ask the Match is grounded
- [ ] All REST endpoints and `/ws` match this contract
- [ ] The UI works on mobile and desktop
- [ ] Tests pass
- [ ] A fresh clone starts by following the README

## 17. Final report

Give me: the feature checklist, directory overview, install and run commands, environment variables, migration and seed commands, actual test results, local URLs, and known limitations. Clearly separate what was verified from what needs a Gemini key or other external setup.

**Start now: inspect the workspace, save this spec, then begin Phase 1.**
