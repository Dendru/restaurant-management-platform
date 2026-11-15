-- CreateEnum
CREATE TYPE "TableShape" AS ENUM ('ROUND', 'RECT');

-- AlterTable
ALTER TABLE "Table" ADD COLUMN     "height" INTEGER NOT NULL DEFAULT 96,
ADD COLUMN     "posX" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "posY" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shape" "TableShape" NOT NULL DEFAULT 'ROUND',
ADD COLUMN     "width" INTEGER NOT NULL DEFAULT 96;

-- Backfill a readable grid for already existing tables so the first visit to
-- the floor plan never shows all tables stacked at (0, 0). Coordinates are
-- logical units inside a 1200 x 600 zone canvas; four tables per row.
WITH ranked AS (
  SELECT
    "id",
    (ROW_NUMBER() OVER (PARTITION BY "zoneId" ORDER BY "name" ASC, "id" ASC) - 1)::integer AS rn
  FROM "Table"
)
UPDATE "Table" AS t
SET
  "posX" = 24 + ((r.rn % 4) * 160),
  "posY" = 24 + ((r.rn / 4) * 160)
FROM ranked AS r
WHERE t."id" = r."id";
