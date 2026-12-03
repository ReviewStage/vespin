import {
  type KeptUndelivered,
  keptUndelivered,
  keptUndeliveredSchema,
  type UndeliveredReply,
  undeliveredFromKept,
} from "@repo/features/inbox-undelivered";
import { keptLines } from "../composer-drafts.js";

const STORAGE_KEY = "app.inboxUndelivered";

export const undeliveredReplies = keptLines<UndeliveredReply, KeptUndelivered>({
  key: STORAGE_KEY,
  kept: keptUndeliveredSchema,
  toKept: keptUndelivered,
  fromKept: undeliveredFromKept,
  idOf: (kept) => kept.key,
});
