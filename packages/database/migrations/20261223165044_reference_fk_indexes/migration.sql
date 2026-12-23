CREATE INDEX "automation_runs_on_device" ON "automation" ("runs_on_device_id") WHERE "runs_on_device_id" is not null;--> statement-breakpoint
CREATE INDEX "inbox_message_alias_message" ON "inbox_message_alias" ("message_id");--> statement-breakpoint
CREATE INDEX "memory_message" ON "memory" ("message_id") WHERE "message_id" is not null;--> statement-breakpoint
CREATE INDEX "memory_recall_message" ON "memory_recall" ("message_id") WHERE "message_id" is not null;--> statement-breakpoint
CREATE INDEX "account_preference_runs_on_device" ON "account_preference" ("runs_on_device_id") WHERE "runs_on_device_id" is not null;