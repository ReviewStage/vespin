CREATE TABLE "mac_app_icon" (
	"user_id" text,
	"app" text,
	"standing" text NOT NULL,
	"icon_png" text,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mac_app_icon_pkey" PRIMARY KEY("user_id","app"),
	CONSTRAINT "mac_app_icon_app_bound" CHECK (char_length("app") between 1 and 255),
	CONSTRAINT "mac_app_icon_standing" CHECK ("standing" in ('drawn', 'missing', 'unheard')),
	CONSTRAINT "mac_app_icon_png" CHECK (("standing" = 'drawn') = ("icon_png" is not null) and ("icon_png" is null or char_length("icon_png") <= 60000))
);
--> statement-breakpoint
ALTER TABLE "mac_app_icon" ADD CONSTRAINT "mac_app_icon_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;