# Deployment Guide

## Option 1: Deploy to Railway (Single-Service Full Stack)

Listen Together is preconfigured for Railway using `/railway.json` and `/Dockerfile`, serving both the React web app and the Express + Socket.IO API from one service.

### 1. Create the Railway Project
1. Push your repository to GitHub (or deploy directly via Railway CLI: `railway up`).
2. In Railway, select **New Project -> Deploy from GitHub repo** and pick this repository.
3. Railway automatically reads `railway.json`, builds all workspaces (`shared`, `server`, `web`), starts the server with `npm run start:railway`, and monitors `GET /api/health`.

### 2. Add Recommended Railway Services
- **PostgreSQL** (`+ New -> Database -> Add PostgreSQL`): Railway injects `DATABASE_URL` automatically. On startup, `npm run start:railway` applies Prisma migrations automatically before listening.
- **Redis** (`+ New -> Database -> Add Redis`): Railway injects `REDIS_URL` automatically. The server connects over Railway private networking (`family: 0`) for room state and multi-instance Socket.IO sync.
- **Persistent Volume** (Service **Volumes -> Add Volume**, e.g. mount path `/data`): Railway injects `RAILWAY_VOLUME_MOUNT_PATH` automatically so uploaded MP3/MP4 tracks (`uploads/`) and fallback metadata (`.data/`) persist across deploys.

> If PostgreSQL or Redis are not attached yet, the server falls back cleanly to in-memory storage so initial deployments still boot and pass `/api/health`.

### 3. Configure Railway Variables
In your Railway service **Variables** tab, configure:
- `SESSION_SECRET`: 32+ random characters (`openssl rand -hex 32`) so user & admin sessions remain valid across deploys.
- `YOUTUBE_API_KEY`: Google Cloud YouTube Data API v3 key (for room & profile music search).
- `GIPHY_API_KEY`: GIPHY API key (for room chat stickers).
- `ADMIN_USERNAME` / `ADMIN_EMAIL` / `ADMIN_PASSCODE` *(optional)*: Pre-configured admin credentials (otherwise you can claim the admin account on first visit to `/admin`).
- `CLIENT_ORIGIN` *(optional)*: Comma-separated allowed origins if serving a custom frontend domain separately.
- `PUBLIC_APP_URL` *(optional)*: Automatically derived from `RAILWAY_PUBLIC_DOMAIN` (`https://<your-domain>`), or set explicitly if using a custom domain.

### 4. Authorize Your Railway Domain in Firebase (for Google Sign-In)
1. Generate a domain in Railway (**Settings -> Networking -> Generate Domain** or attach your custom domain).
2. Open **Firebase Console -> Authentication -> Settings -> Authorized domains** and add your Railway domain (e.g., `your-app.up.railway.app`).

---

## Option 2: Docker Compose (Full Stack)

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

---

## Option 3: Split Frontend / Backend Cloud Deployment (Fly.io, Render, AWS ECS)

### Backend (`apps/server`)
- Build command:
  ```bash
  npm ci && npm run build --workspace=@listen-together/shared && npm run build --workspace=@listen-together/server
  ```
- Release / migrate command:
  ```bash
  npm run db:migrate
  ```
- Start command:
  ```bash
  npm run start:railway --workspace=@listen-together/server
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

- Always set a strong `SESSION_SECRET` (`>= 16` chars, `openssl rand -hex 32`) in production so session cookies and signed media URLs remain consistent across restarts.
- `COOKIE_SECURE` defaults to `true` when `PUBLIC_APP_URL` uses HTTPS or `RAILWAY_PUBLIC_DOMAIN` is set.
- Restrict `CLIENT_ORIGIN` to exact allowed frontend origins when serving frontend and API on separate domains.
- Restrict `YOUTUBE_API_KEY` in Google Cloud Console by server IP address and scope it solely to **YouTube Data API v3**.
