# Synchronization Architecture & Music Provider Limitations

## 1. Authoritative State Model

The server is the single source of truth for every room's playback state, stored in Redis (`lt:room:<roomId>:playback`) and checkpointed to PostgreSQL (`PlaybackState`):

```ts
{
  roomId: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  positionMs: number;            // Track position at startedAtServerTime
  startedAtServerTime: number;   // Server epoch ms when playback started/resumed/seeked
  durationMs: number | null;
  stateVersion: number;          // Strictly monotonic version per room
  updatedAt: number;
  serverNow: number;             // Server epoch ms at message emission
}
```

### Position Projection

At any estimated server time $t_s$:
- **Playing**: $\text{expectedPos} = \text{clamp}(\text{positionMs} + \max(0, t_s - \text{startedAtServerTime}), 0, \text{durationMs})$
- **Paused**: $\text{expectedPos} = \text{positionMs}$

### Concurrency & Stale-State Protection

- Every state-changing command (`play`, `pause`, `seek`, `skip`, `trackEnded`, `queue:add`, `voteSkip`) acquires a per-room Redis mutex (`SET NX PX 5000` + Lua atomic unlock).
- Clients send `expectedStateVersion` with transport actions; if `expectedStateVersion < current.stateVersion`, the server rejects the command with `STALE_STATE` so lagging clients never clobber newer state.
- Clients discard incoming `playback:state` broadcasts with `stateVersion < lastAppliedVersion`.
- End-of-track advancement is triggered by both client `playback:trackEnded` events and a server-side `TrackTimerService` fallback, guarded idempotently by `(currentTrackId, stateVersion)`.

## 2. NTP-Style Clock Calibration

1. On Socket.IO connect/reconnect and track changes, the client runs a 5-ping burst (`sync:ping` / `sync:pong`) followed by a 15-second periodic heartbeat.
2. Round-trip time is measured with `performance.now()` (immune to wall-clock jumps), subtracting server processing time (`serverSendTime - serverReceiveTime`).
3. Clock offset is computed using standard NTP midpoint estimation:
   $$\text{offset} = \frac{(\text{serverReceiveTime} - t_0) + (\text{serverSendTime} - t_3)}{2}$$
4. A sliding window of 8 samples discards RTT spikes (> 2x median RTT) and averages the lowest-RTT half to minimize asymmetric network queueing skew.

## 3. Drift Detection & Correction

Every 500 ms, the client evaluates `drift = actualPlayerPosMs - expectedPosMs`:

| Drift Range | Provider with Fine Rate (`supportsFinePlaybackRate = true`) | YouTube IFrame Provider (`supportsFinePlaybackRate = false`) |
| --- | --- | --- |
| `<= 200 ms` | No action (reset rate to `1.0x` if adjusted) | No action (prevents seek thrashing) |
| `200 ms – 800 ms` | Smooth rate nudge (`0.96x` or `1.04x`) | Seek after 2 consecutive out-of-tolerance samples + 3 s cooldown |
| `800 ms – 1500 ms` | Seek after 2 consecutive samples + 3 s cooldown | Seek after 2 consecutive samples + 3 s cooldown |
| `>= 1500 ms` | Immediate seek (1 s debounce) | Immediate seek (1 s debounce) |
| Player `BUFFERING` | Pause drift actions until playback resumes | Pause drift actions until playback resumes |

## 4. Expected Accuracy & Known Provider Limitations

- **Expected synchronization accuracy**: Typically **±150 ms to ±400 ms** across broadband connections once buffered, and **±500 ms to ±1,200 ms** on mobile networks or immediately after a seek/track start.
- **YouTube playback rate granularity**: YouTube's HTML5 IFrame Player only supports discrete rates (`0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2`). Using `1.25x` for small drift causes audible pitch/tempo jumps, so the YouTube adapter sets `supportsFinePlaybackRate = false` and relies on hysteresis-protected seeking instead.
- **Pre-roll / mid-roll advertisements**: Advertisements are controlled by YouTube and cannot be bypassed. During an ad, the player's `getCurrentTime()` reflects ad time or pauses content progress; once the track plays, drift correction snaps the listener back to the live room position.
- **Embed & region restrictions**: Videos can reject embedded playback (`onError` `101` / `150`) or be unavailable in a listener's country. The search API pre-filters with `videoEmbeddable=true` and `regionCode`, and the UI exposes a recovery banner to skip blocked tracks.
- **Browser autoplay policies**: Browsers block unmuted autoplay before a user gesture. If blocked, the player displays a single-click **Join Audio & Sync** button that unlocks audio and seeks straight to the live room position.
- **Future providers**: Implementing `MusicProvider` (backend) and `PlayerAdapter` (frontend) allows integrating Spotify Web Playback SDK (for Premium accounts) or licensed HLS/Web Audio streams (with `supportsFinePlaybackRate = true` for sub-100 ms rate-based convergence).
