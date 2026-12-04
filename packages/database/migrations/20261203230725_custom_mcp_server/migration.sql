CREATE TABLE "custom_mcp_server" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"auth" text NOT NULL,
	"status" text NOT NULL,
	"key_version" integer,
	"sealed_data_key" text,
	"sealed_credential" text,
	"tools" jsonb NOT NULL,
	"tools_listed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "custom_mcp_server_user_name_idx" ON "custom_mcp_server" ("user_id","name");--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ADD CONSTRAINT "custom_mcp_server_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;