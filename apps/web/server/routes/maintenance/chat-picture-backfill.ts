import { chatPictureBackfillApp } from "@repo/service/maintenance/chat-picture-backfill-app";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * The one-off backfill of Manager chat messages' pictures, called by Vercel's
 * cron on the cadence `vercel.json` fixes, and removed once it has run. It
 * only publishes: the logic lives in
 * `packages/service/src/maintenance/chat-picture-backfill.ts`, behind the
 * group in `packages/service/src/maintenance/chat-picture-backfill-app.ts`.
 */
export default routeFromHttpRouter(chatPictureBackfillApp());
