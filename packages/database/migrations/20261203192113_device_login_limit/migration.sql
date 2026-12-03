CREATE TABLE "device_login_limit" (
	"user_id" text NOT NULL,
	"device_id" uuid,
	"runtime" text,
	"resets_at" timestamp with time zone NOT NULL,
	CONSTRAINT "device_login_limit_pkey" PRIMARY KEY("device_id","runtime")
);
--> statement-breakpoint
ALTER TABLE "device_login_limit" ADD CONSTRAINT "device_login_limit_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_login_limit" ADD CONSTRAINT "device_login_limit_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;