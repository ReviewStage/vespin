LOCK TABLE "invitation" IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
UPDATE "invitation" SET "status" = 'canceled' WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", row_number() OVER (
			PARTITION BY "organization_id", lower("email")
			ORDER BY ("expires_at" > now()) DESC, "created_at", "id"
		) AS "place"
		FROM "invitation" WHERE "status" = 'pending'
	) "ranked" WHERE "place" > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_pending_email" ON "invitation" ("organization_id",lower("email")) WHERE "status" = 'pending';