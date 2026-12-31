-- Room on each page for a heartbeat's new row version, so the update stays HOT. Drizzle's schema cannot declare it.
ALTER TABLE "device" SET (fillfactor = 70);
