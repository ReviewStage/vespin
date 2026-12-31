-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "oauthClientResource_clientId_idx";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "member_organizationId_idx";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "member_userId_idx";
