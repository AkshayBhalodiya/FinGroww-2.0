# AI Trading Intelligence Platform

Phase-wise monorepo implementation of the AI Trading Intelligence Platform.

## Structure
- `apps/api`: NestJS modular monolith (REST `/api/v1`, WebSocket gateway, Swagger `/docs`)
- `apps/web`: Next.js App Router web workspace
- `apps/mobile`: React Native + Expo mobile app
- `apps/worker`: BullMQ background worker
- `packages/types`: Shared TypeScript enums, DTOs, and response contracts
- `packages/ui-tokens`: Shared design tokens
- `packages/api-client`: Typed HTTP API client
- `infrastructure/`: Docker Compose and deployment configs
- `docs/`: Architecture and API documentation

## Local Setup (Phase 0)
1. Copy `.env.example` to `.env`
2. Start MongoDB & Redis: `pnpm docker:up`
3. Install dependencies: `pnpm install`
4. Start API: `pnpm dev:api`
5. Start Web: `pnpm dev:web`
