SET LOCAL lock_timeout = '2s';
--> statement-breakpoint
DROP TABLE IF EXISTS "inbox_rank";
--> statement-breakpoint
DROP TABLE IF EXISTS "inbox_ranking";
--> statement-breakpoint
DROP TABLE IF EXISTS "reply_button";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_firewall";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_firewall_clone";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_rank"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_ranking"();
