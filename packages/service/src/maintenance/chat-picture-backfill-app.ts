/**
 * chat-picture-backfill-app.ts -- the one-off backfill of Manager chat messages' pictures as Vercel's cron calls it, under the deployment's `CRON_SECRET`.
 *
 * The backfill (`chat-picture-backfill.ts`) is called as every scheduled
 * job is (`scheduled-call-app.ts`), writing only where its address says
 * `?write=1`, and answers what it did in ids and counts alone. It is removed, with its
 * schedule, once a call finds nothing left to carry.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import type { HostedEnvironment } from "../environment.js";
import type { WebRoutes } from "../route.js";
import { backfillChatPicturesCall } from "./chat-picture-backfill.js";
import { CHAT_PICTURE_BACKFILL_PATH } from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

/** The backfill's group: its one path, and the hosted vocabulary's own refusal for any other. */
export function chatPictureBackfillApp(): WebRoutes<DatabaseServices | HostedEnvironment> {
  return scheduledCallApp(CHAT_PICTURE_BACKFILL_PATH, backfillChatPicturesCall);
}
