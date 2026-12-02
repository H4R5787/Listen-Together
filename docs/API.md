# REST API Documentation

Base URL: `http://localhost:4000/api`

All authenticated routes accept either:
- `Cookie: lt_session=<jwt>` (automatically set by `POST /api/auth/guest` with `httpOnly`, `sameSite=lax`)
- `Authorization: Bearer <jwt>`

Errors follow a consistent envelope:
```json
{
  "error": {
    "code": "INVALID_INVITE_CODE",
    "message": "No active room found for that invite code"
  }
}
```

---

## Health

### `GET /api/health`
Checks PostgreSQL and Redis connectivity.
- **200 OK**: `{ "status": "ok", "services": { "postgres": "up", "redis": "up" }, "timestamp": "..." }`
- **503 Service Unavailable**: `{ "status": "degraded", ... }`

---

## Guest Authentication

### `POST /api/auth/guest`
Creates a new guest identity (or updates the current guest's display name) and issues a 7-day signed JWT + `lt_session` cookie.

**Request Body:**
```json
{
  "displayName": "Alice",
  "avatarUrl": null
}
```

**Response (`200 OK`):**
```json
{
  "user": {
    "id": "uuid",
    "displayName": "Alice",
    "avatarUrl": null,
    "isGuest": true,
    "createdAt": "2026-12-02T17:00:00.000Z"
  },
  "token": "<jwt>"
}
```

### `GET /api/auth/me`
Requires authentication. Returns the current guest user profile.

---

## Rooms

### `POST /api/rooms`
Requires authentication. Creates a new room, sets the caller as `HOST`, and initializes `PlaybackState`.

**Request Body:**
```json
{
  "name": "Late Night Lo-Fi",
  "privacy": "PRIVATE",
  "queueMode": "FCFS",
  "voteSkipThreshold": 60,
  "allowParticipantControl": true,
  "allowParticipantQueue": true
}
```

**Response (`201 Created`):**
```json
{
  "room": { "id": "uuid", "name": "Late Night Lo-Fi", "inviteCode": "ABCD1234EF", ... },
  "inviteLink": "http://localhost:5173/join/ABCD1234EF"
}
```

### `POST /api/rooms/join-by-code`
Requires authentication. Joins an active room by invite code (case-insensitive, dashes ignored).

**Request Body:**
```json
{
  "inviteCode": "ABCD1-234EF"
}
```

**Response (`200 OK`):** `{ "room": { ... }, "participant": { ... } }`

### `POST /api/rooms/:roomId/join`
Requires authentication. Joins a room by UUID. Private rooms require `inviteCode` in the body unless the user is already a participant.

**Request Body:**
```json
{
  "inviteCode": "ABCD1234EF"
}
```

### `GET /api/rooms/:roomId`
Requires authentication and room membership. Returns the full `RoomSnapshotDTO` (`room`, `participants`, `playback`, `queue`, `voteSkip`, `recentMessages`) plus `inviteLink`.

### `GET /api/rooms/:roomId/queue`
Requires authentication and room membership. Returns `{ "queue": QueueItemDTO[] }`.

### `PATCH /api/rooms/:roomId/settings`
Requires `HOST` role. Updates room settings, rebalances the queue if `queueMode` changed, and broadcasts `room:settingsUpdated` and `queue:updated` via Socket.IO.

**Request Body (partial):**
```json
{
  "name": "Chill Vibes",
  "privacy": "PRIVATE",
  "queueMode": "TAKE_TURNS",
  "voteSkipThreshold": 75,
  "allowParticipantControl": true,
  "allowParticipantQueue": true
}
```

### `POST /api/rooms/:roomId/leave`
Requires authentication. Removes the participant from the room and promotes the earliest connected listener to `HOST` if the owner left. Broadcasts `room:participantLeft`.

### `DELETE /api/rooms/:roomId`
Requires `HOST` role. Marks the room closed, cleans up Redis state and timers, and broadcasts `room:closed`.

---

## Music Provider

### `GET /api/music/status`
Returns provider capability status (`provider`, `searchConfigured`, `urlResolveSupported`).

### `GET /api/music/search?q=<query>&limit=12`
Requires authentication. Rate-limited (`MUSIC_SEARCH_RATE_LIMIT_MAX` per window).
- If `q` is a YouTube URL or 11-character video ID, resolves directly via `videos.list` or oEmbed without spending 100 `search.list` quota units.
- Otherwise queries YouTube Data API v3 (`videoEmbeddable=true`) + `videos.list` and caches results in Redis.

### `GET /api/music/resolve?url=<youtube_url_or_id>`
Requires authentication. Resolves a single YouTube link/ID into a playable `MusicSearchResult`.
