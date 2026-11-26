-- Demo access is identified by an explicit staff flag instead of an email
-- convention. The default keeps every existing staff account unchanged.
ALTER TABLE "StaffUser" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
