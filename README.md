# Listen Together

Real-time synchronized music listening rooms built with React, TypeScript, Express, Socket.IO, PostgreSQL (Prisma), Redis, and the official YouTube IFrame Player API.

## Key Features

- **Private Invite-Only Rooms**: Unpredictable 10-character invite codes (`crypto.randomBytes`), invite links (`/join/:inviteCode`), and guest identity sessions without mandatory account registration.
- **Server-Authoritative Real-Time Synchronization**:
  - NTP-style clock offset estimation (`sync:ping` / `sync:pong`) with RTT outlier filtering.
  - Monotonic `stateVersion` per room with Redis distributed locking (`SET NX PX` + Lua release) to prevent stale commands or duplicate track transitions.
  - Continuous drift detection and correction (200 ms default tolerance) with buffering awareness and autoplay restriction recovery.
- **Three Shared Queue Modes**:
  - **First Come, First Served (`FCFS`)**: Strict submission order.
  - **Take Turns (`TAKE_TURNS`)**: Fair round-robin interleaving across contributors.
  - **Vote to Skip (`VOTE_SKIP`)**: Configurable percentage threshold across connected listeners.
- **Social Experience**: Live participant presence, host role transfer on leave, room chat, floating emoji reactions, and mobile-responsive layout.
- **Modular Music Provider Interface**: YouTube Data API v3 search (`videoEmbeddable=true`) + `videos.list` metadata enrichment + official YouTube oEmbed URL fallback, behind `MusicProvider` and `PlayerAdapter` interfaces for future Spotify or licensed audio integrations.

## Project Structure

```
.
├── apps/
│   ├── server/                 # Node.js + Express + Socket.IO + Prisma + Redis backend
│   │   ├── prisma/             # Prisma schema & PostgreSQL migrations
│   │   └── src/
│   │       ├── config/         # Env validation (Zod) & Pino logger
│   │       ├── db/             # PostgreSQL & Redis clients
│   │       ├── middleware/     # JWT guest auth, rate limiting, validation, errors
│   │       ├── modules/
│   │       │   ├── auth/       # Guest session creation & lookup
│   │       │   ├── chat/       # Persistent chat & real-time reactions
│   │       │   ├── music/      # MusicProvider interface + YouTube Data API v3
│   │       │   ├── queue/      # FCFS / Take Turns / Vote Skip queue service
│   │       │   ├── rooms/      # Room CRUD, invite codes, settings, permissions
│   │       │   └── sync/       # Redis PlaybackState store, locks, end-of-track timers
│   │       └── socket/         # Socket.IO server, Redis adapter, event handlers
│   └── web/                    # React + Vite + Tailwind + Zustand + TanStack Query
│       └── src/
│           ├── components/     # Room player, controls, queue, chat, participants, modals
│           ├── hooks/          # useRoomSocket, useClockSync
│           ├── lib/            # REST API client, Socket.IO client, formatting
│           ├── pages/          # Landing, Create Room, Join Room, Listening Room, Settings
│           ├── services/       # PlayerAdapter interface + YouTube IFrame wrapper
│           └── stores/         # Zustand authStore & roomStore
├── packages/
│   └── shared/                 # Shared DTOs, Zod schemas, Socket types, sync & queue math
├── docs/
│   ├── API.md
│   ├── WEBSOCKETS.md
│   ├── DEPLOYMENT.md
│   └── ARCHITECTURE_AND_LIMITATIONS.md
├── e2e/                        # Two-context Playwright E2E tests
└── docker-compose.yml
```

## Prerequisites

- **Node.js** `>= 20.0.0` and **npm** `>= 10.0.0`
- **Docker & Docker Compose** (for PostgreSQL 16 and Redis 7)
- **YouTube Data API v3 Key** (optional for direct URL pasting via oEmbed; required for keyword song search)

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set `SESSION_SECRET` (e.g., `openssl rand -hex 32`) and optionally `YOUTUBE_API_KEY`.

3. **Start PostgreSQL and Redis**:
   ```bash
   docker compose up -d postgres redis
   ```

4. **Build shared package, generate Prisma client, and run migrations**:
   ```bash
   npm run build --workspace=@listen-together/shared
   npm run db:generate
   npm run db:migrate
   ```

5. **Start both backend and frontend in watch mode**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API & Socket.IO: `http://localhost:4000`

## YouTube API & Quota Requirements

- Enable **YouTube Data API v3** in Google Cloud Console and create an API key restricted to YouTube Data API v3.
- Set `YOUTUBE_API_KEY` in `.env` (never expose it in `VITE_*` client variables).
- **Quota notes**:
  - `search.list` costs **100 units** per request. Default daily quota is **10,000 units/day** (~100 uncached searches/day).
  - `videos.list` costs **1 unit** per batch (used to retrieve duration, `status.embeddable`, and `contentDetails.regionRestriction`).
  - Search results are cached in Redis (`YOUTUBE_SEARCH_CACHE_TTL_SECONDS=900` by default) to conserve quota.
  - Direct YouTube URLs/IDs pasted into the search box bypass `search.list` and use `videos.list` (1 unit) or official YouTube oEmbed (`0` units when no key is set).
- **Licensing & Compliance**: Audio is streamed exclusively inside the official YouTube IFrame Player. Listen Together never downloads, strips, proxies, or bypasses YouTube ads or playback restrictions.

## Running Tests

- **Build shared types & run all unit + integration tests**:
  ```bash
  npm run build --workspace=@listen-together/shared
  npm test
  ```
- **Typecheck & Lint**:
  ```bash
  npm run typecheck
  npm run lint
  ```
- **Playwright End-to-End Tests (two independent browser contexts)**:
  Ensure `postgres`, `redis`, `server`, and `web` are running (e.g., `npm run dev`), then run:
  ```bash
  npx playwright install chromium
  npm run test:e2e
  ```

## Manual Testing Checklist with Real YouTube Playback

1. Start the app (`npm run dev`) with a valid `YOUTUBE_API_KEY` (or paste `https://www.youtube.com/watch?v=jfKfPfyJRdk`).
2. Open **Window A** (`http://localhost:5173`) -> Create a Private room as "Alice".
3. Click **Invite**, copy the invite URL, and open **Window B** in an Incognito/Private window -> Join as "Bob".
4. Search or paste a YouTube URL in Window A and click **Add**.
5. If Window B's browser blocks unmuted autoplay, click **Join Audio & Sync** on the overlay.
6. Pause, seek, and resume from Window B and verify Window A stays within ~200 ms.
7. Test an embed-restricted video (YouTube error `101`/`150`) to confirm the **Skip Track** recovery banner appears cleanly.
8. Switch Queue Mode to **Take Turns** and **Vote to Skip** inside Room Settings.

## Documentation

- [REST API Reference](docs/API.md)
- [WebSocket / Socket.IO Event Contract](docs/WEBSOCKETS.md)
- [Synchronization Design & Provider Limitations](docs/ARCHITECTURE_AND_LIMITATIONS.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
