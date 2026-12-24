import { queryBuilder } from "@repo/database/core/query";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { TOPIC } from "@repo/database/sync/notification";
import { inboxItemSync, laterItemSync } from "@repo/database/sync/tables";
import { LATER_READ, type LaterLiveRow } from "@repo/features/later-live";
import { sql } from "drizzle-orm";
import {
  LATER_SUBJECT_COLUMN,
  LATER_SUBJECT_JOINED,
  laterReachedBy,
} from "../../later/later-store.js";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { ITEM_GATES } from "./scope-inbox.js";

export const laterRead = bindLiveRead(LATER_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [laterItemSync, inboxItemSync, ...ITEM_GATES],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  delta: WHOLE_ON_MOVE,
  statements: ({ userId }) => ({
    items: liveRowsStatement(
      LATER_READ.parts.items,
      {
        columns: {
          id: laterItem.id,
          subject: sql<LaterLiveRow["subject"]>`${LATER_SUBJECT_COLUMN}`,
        },
        instants: {
          savedAt: laterItem.savedAt,
          remindAt: laterItem.remindAt,
          completedAt: laterItem.completedAt,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(laterItem)
          .leftJoin(inboxMessage, LATER_SUBJECT_JOINED)
          .where(laterReachedBy(userId)),
    ),
  }),
});
