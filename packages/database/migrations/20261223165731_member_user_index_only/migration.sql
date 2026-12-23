-- vespin:online member user
CREATE INDEX CONCURRENTLY IF NOT EXISTS "user_id_name" ON "user" ("id","name");--> statement-breakpoint
ALTER TABLE "member" SET (autovacuum_vacuum_threshold = 10, autovacuum_vacuum_scale_factor = 0.05, autovacuum_vacuum_insert_threshold = 10, autovacuum_vacuum_insert_scale_factor = 0.05);--> statement-breakpoint
ALTER TABLE "user" SET (autovacuum_vacuum_threshold = 10, autovacuum_vacuum_scale_factor = 0.05, autovacuum_vacuum_insert_threshold = 10, autovacuum_vacuum_insert_scale_factor = 0.05);--> statement-breakpoint
VACUUM (ANALYZE) "member";--> statement-breakpoint
VACUUM (ANALYZE) "user";
