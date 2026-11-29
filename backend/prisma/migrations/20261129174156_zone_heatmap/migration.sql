-- CreateTable
CREATE TABLE "ZoneMatch" (
    "matchId" TEXT NOT NULL,
    "shard" TEXT NOT NULL,
    "mapSlug" TEXT NOT NULL,
    "playedAt" TIMESTAMP(3) NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ZoneMatch_pkey" PRIMARY KEY ("matchId")
);

-- CreateTable
CREATE TABLE "ZoneCircle" (
    "matchId" TEXT NOT NULL,
    "phase" INTEGER NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "radius" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ZoneCircle_pkey" PRIMARY KEY ("matchId","phase")
);

-- CreateTable
CREATE TABLE "ZoneHeatmap" (
    "mapSlug" TEXT NOT NULL,
    "phase" INTEGER NOT NULL,
    "sampleCount" INTEGER NOT NULL,
    "grid" BYTEA NOT NULL,
    "aggregatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZoneHeatmap_pkey" PRIMARY KEY ("mapSlug","phase")
);

-- CreateIndex
CREATE INDEX "ZoneMatch_mapSlug_idx" ON "ZoneMatch"("mapSlug");

-- AddForeignKey
ALTER TABLE "ZoneCircle" ADD CONSTRAINT "ZoneCircle_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "ZoneMatch"("matchId") ON DELETE CASCADE ON UPDATE CASCADE;
