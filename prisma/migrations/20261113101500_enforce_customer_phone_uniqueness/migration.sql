-- Enforce a single canonical phone representation per customer.
--
-- 1. Legacy rows (created by older seed versions) stored `normalizedPhone`
--    without the leading "+", e.g. '79991234501' instead of '+79991234501'.
--    The application always stores E.164, so those rows could never match a
--    real booking. Only digit-only values are rewritten; anything else is
--    left untouched to avoid guessing at unknown formats.
UPDATE "Customer"
SET "normalizedPhone" = '+' || "normalizedPhone"
WHERE "normalizedPhone" ~ '^[0-9]+$';

-- 2. Merge customers that now share the same normalized phone. The oldest
--    row (by createdAt, then id) survives; every reservation of a duplicate
--    is re-pointed to the survivor so no booking data is lost.
WITH ranked AS (
    SELECT
        "id",
        first_value("id") OVER (
            PARTITION BY "normalizedPhone"
            ORDER BY "createdAt" ASC, "id" ASC
        ) AS "keepId",
        row_number() OVER (
            PARTITION BY "normalizedPhone"
            ORDER BY "createdAt" ASC, "id" ASC
        ) AS "position"
    FROM "Customer"
), duplicate_map AS (
    SELECT "id" AS "duplicateId", "keepId"
    FROM ranked
    WHERE "position" > 1
)
UPDATE "Reservation" AS reservation
SET "customerId" = duplicate_map."keepId"
FROM duplicate_map
WHERE reservation."customerId" = duplicate_map."duplicateId";

WITH ranked AS (
    SELECT
        "id",
        row_number() OVER (
            PARTITION BY "normalizedPhone"
            ORDER BY "createdAt" ASC, "id" ASC
        ) AS "position"
    FROM "Customer"
)
DELETE FROM "Customer" AS customer
USING ranked
WHERE customer."id" = ranked."id" AND ranked."position" > 1;

-- 3. Replace the plain lookup index with a unique index so PostgreSQL itself
--    rejects duplicate customers and concurrent inserts cannot race.
DROP INDEX IF EXISTS "Customer_normalizedPhone_idx";

CREATE UNIQUE INDEX "Customer_normalizedPhone_key" ON "Customer"("normalizedPhone");
