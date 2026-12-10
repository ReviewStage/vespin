import type { InboxAnyHolder, InboxListed } from "@repo/features/inbox-list-model";
import type { Kept } from "../act.js";
import type { MarkSaying } from "./use-inbox-read-marks.js";

export type InboxListMark = (
  listed: InboxListed<InboxAnyHolder>,
  unread: boolean,
  saying?: MarkSaying,
) => Promise<Kept>;
