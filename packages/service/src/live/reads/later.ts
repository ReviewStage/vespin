import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { TOPIC } from "@repo/database/sync/notification";
import { inboxItemSync, laterItemSync } from "@repo/database/sync/tables";
import { hostedOperations } from "@repo/features/contract";
import { LATER_READ, type LaterLiveRow } from "@repo/features/later-live";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import {
  LATER_SUBJECT_COLUMN,
  LATER_SUBJECT_JOINED,
  laterReachedBy,
} from "../../later/later-store.js";
import { liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { serve } from "../serve.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

export const laterServed = serve(
  hostedOperations["later.list"],
  LATER_READ,
  (db, { userId }) =>
    () => ({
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
          db
            .selectLaterItems(selection, laterReachedBy(userId))
            .leftJoin(inboxMessage, LATER_SUBJECT_JOINED),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.SELF },
    reads: [laterItemSync, inboxItemSync, ...TASK_ADMISSION_TABLES],
    topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
    delta: WHOLE_ON_MOVE,
    input: () => undefined,
    answer: ({ items }) => Effect.succeed({ items }),
  },
);

export const laterRead = laterServed.live;
