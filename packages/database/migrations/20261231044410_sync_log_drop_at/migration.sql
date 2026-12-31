-- Apart from the other two: writers lock "sync_log" both before and after them, so one transaction
-- holding all three could deadlock.
ALTER TABLE "sync_log" DROP COLUMN IF EXISTS "at";
