-- AlterEnum
ALTER TYPE "QueueMode" ADD VALUE IF NOT EXISTS 'HOST_ONLY';

-- AlterEnum
ALTER TYPE "MusicProvider" ADD VALUE IF NOT EXISTS 'UPLOAD';

-- AlterTable
ALTER TABLE "Room" ADD COLUMN IF NOT EXISTS "maxParticipants" INTEGER NOT NULL DEFAULT 10;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AdminCredential" (
    "id" VARCHAR(32) NOT NULL,
    "username" VARCHAR(64) NOT NULL,
    "email" VARCHAR(254),
    "passwordHash" VARCHAR(256) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SavedPlaylist" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "description" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedPlaylist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SavedPlaylistTrack" (
    "id" UUID NOT NULL,
    "playlistId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedPlaylistTrack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SavedPlaylist_ownerId_updatedAt_idx" ON "SavedPlaylist"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SavedPlaylistTrack_playlistId_position_idx" ON "SavedPlaylistTrack"("playlistId", "position");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "SavedPlaylist" ADD CONSTRAINT "SavedPlaylist_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "SavedPlaylistTrack" ADD CONSTRAINT "SavedPlaylistTrack_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "SavedPlaylist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "SavedPlaylistTrack" ADD CONSTRAINT "SavedPlaylistTrack_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
