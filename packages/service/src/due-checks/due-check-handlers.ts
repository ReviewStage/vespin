import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { attachmentBlobPurgeDueCheck } from "../storage/attachment-blob-purge.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.ATTACHMENT_BLOB_PURGE]: attachmentBlobPurgeDueCheck,
};
