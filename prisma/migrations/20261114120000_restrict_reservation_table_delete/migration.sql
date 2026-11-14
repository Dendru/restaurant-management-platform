-- A table with reservation history must never be deleted. Previously the
-- foreign key detached reservations (ON DELETE SET NULL), which silently lost
-- the table assignment. Restrict keeps the booking history intact and makes
-- the race between a table delete and a concurrent booking fail safely.

-- DropForeignKey
ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_tableId_fkey";

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;