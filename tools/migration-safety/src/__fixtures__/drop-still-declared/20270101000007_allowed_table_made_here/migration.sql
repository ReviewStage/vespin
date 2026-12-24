CREATE TABLE "scratch" ("id" uuid, "at" date);
--> statement-breakpoint
ALTER TABLE "scratch" DROP "at";
--> statement-breakpoint
DROP TABLE "scratch";
