# Deployment Guide

## Option 1: Docker Compose (Full Stack)

1. Copy `.env.example` to `.env` and configure production values:
   ```bash
   cp .env.example .env
   ```
   Set at minimum:
   - `SESSION_SECRET`: 32+ random bytes (`openssl rand -hex 32`)
   - `POSTGRES_PASSWORD`: strong database password
   - `CLIENT_ORIGIN` and `PUBLIC_APP_URL`: your public HTTPS frontend origin (e.g., `https://listen.example.com`)
   - `VITE_API_URL` and `VITE_WS_URL`: your public backend URL (e.g., `https://api.listen.example.com`)
   - `YOUTUBE_API_KEY`: Google Cloud YouTube Data API v3 key
   - `COOKIE_SECURE=true` when serving over HTTPS

2. Start PostgreSQL, Redis, Server, and Web containers:
   ```bash
   docker compose --profile full up -d --build
   ```
   The server container automatically runs `prisma migrate deploy` before starting Node.js.

3. Verify health:
   ```bash
   curl http://localhost:4000/api/health
   ```

## Option 2: Managed Cloud Deployment (e.g., Railway, Fly.io, Render, AWS ECS)

### Backend (`apps/server`)
- Build command:
  ```bash
  npm ci && npm run build --workspace=@listen-together/shared && npm run db:generate && npm run build --workspace=@listen-together/server
  ```
- Release / migrate command:
  ```bash
  npm run db:migrate
  ```
- Start command:
  ```bash
  npm run start --workspace=@listen-together/server
  ```
- **Scaling horizontally**: Because Socket.IO uses `@socket.io/redis-adapter` and room state/locks live in Redis (`RedisPlaybackStateStore`), multiple backend instances can sit behind a WebSocket-capable load balancer. Enable WebSocket upgrade headers (`Upgrade`, `Connection`) and sticky sessions only if long-polling fallback is used.

### Frontend (`apps/web`)
- Build command:
  ```bash
  npm ci && npm run build --workspace=@listen-together/shared && npm run build --workspace=@listen-together/web
  ```
- Publish directory: `apps/web/dist`
- Configure SPA fallback routing (`try_files $uri $uri/ /index.html` or host rewrite rules) so `/join/:inviteCode` and `/room/:roomId` resolve cleanly.

## Security Checklist for Production

- Never use the default development `SESSION_SECRET`; the server refuses to start in `NODE_ENV=production` without an explicit `SESSION_SECRET` (`>= 16` chars).
- Set `COOKIE_SECURE=true` behind TLS termination.
- Restrict `CLIENT_ORIGIN` to exact allowed frontend origins.
- Restrict `YOUTUBE_API_KEY` in Google Cloud Console by server IP address and scope it solely to **YouTube Data API v3**.
