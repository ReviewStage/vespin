CREATE INDEX IF NOT EXISTS "inbox_item_addressee_id" ON "inbox_item" ("addressee_id") WHERE "addressee_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_answered_by" ON "inbox_item" ("answered_by") WHERE "answered_by" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_closed_by" ON "inbox_item" ("closed_by") WHERE "closed_by" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_open_ask_message_id" ON "inbox_item" ("open_ask_message_id") WHERE "open_ask_message_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_read_user_id" ON "inbox_item_read" ("user_id");