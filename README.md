# Krikbuzz Live

Real-time cricket match centre with AI commentary, over predictions, fan chat, a leaderboard, and an AI match assistant.

## Monorepo Structure

- `apps/web` — Next.js (App Router), React, Tailwind CSS, TanStack Query, Zustand
- `apps/api` — Node.js, Express, WebSocket (`ws`), Prisma, PostgreSQL, Redis, BullMQ, Google Gen AI
- `packages/shared` — Shared Zod schemas and TypeScript types for REST and WebSocket payloads
- `docs/` — Project specification (`SPEC.md`) and phase progress (`PROGRESS.md`)

## Prerequisites

- Node.js >= 22
- pnpm >= 10
- Docker & Docker Compose

## Quick Start (Development)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL and Redis:
   ```bash
   docker-compose up -d postgres redis
   ```
3. Install dependencies and generate Prisma client:
   ```bash
   pnpm install
   pnpm db:generate
   ```
4. Run typecheck, lint, and tests:
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   ```
