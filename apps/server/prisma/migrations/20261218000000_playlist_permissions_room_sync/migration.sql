DO $$
BEGIN
  CREATE TYPE "PlaylistPlaybackPermission" AS ENUM ('EVERYONE', 'HOST_ONLY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "SavedPlaylist"
  ADD COLUMN IF NOT EXISTS "playbackPermission" "PlaylistPlaybackPermission" NOT NULL DEFAULT 'EVERYONE';

ALTER TABLE "Room"
  ADD COLUMN IF NOT EXISTS "sourcePlaylistId" UUID;

CREATE INDEX IF NOT EXISTS "Room_sourcePlaylistId_idx" ON "Room"("sourcePlaylistId");
