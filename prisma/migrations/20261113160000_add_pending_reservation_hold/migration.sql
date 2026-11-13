-- PENDING reservations used to block a table forever because nothing limited
-- how long an unconfirmed hold could live. `holdExpiresAt` records the moment
-- the hold stops blocking the table. CONFIRMED/CANCELLED/COMPLETED/NO_SHOW
-- rows keep it NULL.

ALTER TABLE "Reservation" ADD COLUMN "holdExpiresAt" TIMESTAMPTZ(3);

-- Existing PENDING rows were created under the old, unlimited model. Give
-- them the same 10-minute lifetime measured from their creation time. Rows
-- older than that intentionally become expired: they will be lazily moved to
-- CANCELLED by the application on the next availability/booking/admin request
-- instead of occupying a table indefinitely. No history is deleted.
UPDATE "Reservation"
SET "holdExpiresAt" = "createdAt" + INTERVAL '10 minutes'
WHERE "status" = 'PENDING';

-- Supports both the blocking predicate (status + holdExpiresAt > now) and the
-- lazy cleanup of expired PENDING rows (status + holdExpiresAt <= now).
CREATE INDEX "Reservation_status_holdExpiresAt_idx"
ON "Reservation"("status", "holdExpiresAt");
