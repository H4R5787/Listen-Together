# WebSocket / Socket.IO Event Contract

Connection URL: `ws://localhost:4000` (Socket.IO v4)

## Handshake Authentication

Clients authenticate via either:
- `socket = io(url, { auth: { token: '<jwt>' } })`
- `lt_session` httpOnly cookie sent automatically with `withCredentials: true`

Unauthorized connections are rejected with `connect_error` (`UNAUTHORIZED`).

Every client-to-server event accepts an optional acknowledgement callback returning:
```ts
type SocketAck<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
```

---

## Client -> Server Events

| Event | Payload | Description |
| --- | --- | --- |
| `room:join` | `{ roomId: string, inviteCode?: string }` | Joins the Socket.IO room, marks participant connected, returns full `RoomSnapshotDTO`. |
| `room:leave` | `{ roomId: string }` | Explicitly leaves the room and transfers host ownership if needed. |
| `playback:play` | `{ roomId: string, expectedStateVersion?: number }` | Starts or resumes playback from `positionMs` at authoritative server time. |
| `playback:pause` | `{ roomId: string, expectedStateVersion?: number }` | Captures exact elapsed position and pauses playback. |
| `playback:seek` | `{ roomId: string, positionMs: number, expectedStateVersion?: number }` | Jumps authoritative position to `positionMs` and bumps `stateVersion`. |
| `playback:skip` | `{ roomId: string, expectedStateVersion?: number }` | Advances to next queued track (restricted to `HOST` when `VOTE_SKIP` mode is active). |
| `playback:trackEnded` | `{ roomId: string, trackId: string, stateVersion: number }` | Signals natural track completion; idempotent on `(trackId, stateVersion)`. |
| `queue:add` | `{ roomId: string, track: TrackInput }` | Persists track and appends/interleaves into queue; starts immediately if idle. |
| `queue:remove` | `{ roomId: string, queueItemId: string }` | Removes queued item (host or original adder when permitted). |
| `queue:reorder` | `{ roomId: string, queueItemId: string, targetIndex: number }` | Reorders queue item (host, or participants in `FCFS` mode). |
| `queue:voteSkip` | `{ roomId: string }` | Casts a skip vote for the active `(trackId, stateVersion)`. Advances if threshold reached. |
| `chat:send` | `{ roomId: string, message: string }` | Persists and broadcasts a text message (1–500 chars). |
| `chat:reaction` | `{ roomId: string, emoji: '🔥' \| '❤️' \| '🎧' \| '👏' \| '✨' \| '😮' }` | Broadcasts a real-time floating emoji reaction. |
| `sync:request` | `{ roomId: string }` | Requests latest authoritative `PlaybackStateDTO`. |
| `sync:ping` | `{ clientSendTime: number }` | NTP-style clock ping; ack returns `{ clientSendTime, serverReceiveTime, serverSendTime }`. |

---

## Server -> Client Events

| Event | Payload | Description |
| --- | --- | --- |
| `room:state` | `RoomSnapshotDTO` | Full room state delivered on `room:join`. |
| `room:participantJoined` | `{ roomId, participant, participants }` | Broadcast when a listener joins or reconnects. |
| `room:participantLeft` | `{ roomId, userId, newOwnerId?, participants }` | Broadcast on leave or disconnect (includes `newOwnerId` if host changed). |
| `room:settingsUpdated` | `{ room: RoomDTO }` | Broadcast when host updates room settings. |
| `room:closed` | `{ roomId, reason }` | Broadcast when host closes the room. |
| `playback:state` | `PlaybackStateDTO` | Authoritative playback state (`isPlaying`, `positionMs`, `startedAtServerTime`, `stateVersion`, `serverNow`). |
| `playback:trackChanged` | `{ roomId, previousTrackId, currentTrack, playback, voteSkip }` | Broadcast when current track advances or clears. |
| `queue:updated` | `{ roomId, queue }` | Broadcast whenever queue items are added, removed, reordered, or popped. |
| `queue:voteUpdated` | `{ roomId, voteSkip }` | Broadcast when a participant casts a skip vote. |
| `chat:message` | `ChatMessageDTO` | Broadcast when a chat message is sent. |
| `chat:reaction` | `ChatReactionBroadcast` | Broadcast when a reaction emoji is triggered. |
| `sync:response` | `PlaybackStateDTO` | Direct response to `sync:request`. |
| `error` | `{ code, message }` | Unacknowledged error notification. |
