-- NOT VALID, so no row is checked under the locks; the next migration builds both indexes and validates.
ALTER TABLE "automation" ADD CONSTRAINT "automation_runs_on_device_id_device_id_fkey" FOREIGN KEY ("runs_on_device_id") REFERENCES "device"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_preference" ADD CONSTRAINT "account_preference_runs_on_device_id_device_id_fkey" FOREIGN KEY ("runs_on_device_id") REFERENCES "device"("id") ON DELETE SET NULL NOT VALID;
