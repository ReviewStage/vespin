import { INBOX_STATUS } from "@repo/features/inbox-wire";
import type { inboxItem } from "../schemas/inbox.js";

type InboxItemColumns = typeof inboxItem.$inferInsert;

type Asking = Required<Pick<InboxItemColumns, "needsReply" | "openAskMessageId" | "askMessageId">>;

type Settling = Required<
  Pick<
    InboxItemColumns,
    | "status"
    | "answerKey"
    | "answeredBy"
    | "closedReason"
    | "closedBy"
    | "settledAt"
    | "openAskMessageId"
  >
>;

export function askingItem(askMessageId: string | null): Asking {
  return {
    needsReply: askMessageId !== null,
    openAskMessageId: askMessageId,
    askMessageId,
  };
}

export function openItem(askMessageId: string | null): Settling & Asking {
  return {
    status: INBOX_STATUS.OPEN,
    answerKey: null,
    answeredBy: null,
    closedReason: null,
    closedBy: null,
    settledAt: null,
    ...askingItem(askMessageId),
  };
}

export function answeredItem(answer: {
  readonly by: string;
  readonly key: string;
  readonly at: Date;
}): Settling {
  return {
    status: INBOX_STATUS.ANSWERED,
    answerKey: answer.key,
    answeredBy: answer.by,
    closedReason: null,
    closedBy: null,
    settledAt: answer.at,
    openAskMessageId: null,
  };
}

type Closer =
  | { readonly reason: string }
  | { readonly by: string; readonly key: string; readonly reason?: string };

export function closedItem(close: Closer & { readonly at: Date }): Settling {
  const member = "by" in close ? close : undefined;

  return {
    status: INBOX_STATUS.CLOSED,
    answerKey: member?.key ?? null,
    answeredBy: null,
    closedReason: close.reason ?? null,
    closedBy: member?.by ?? null,
    settledAt: close.at,
    openAskMessageId: null,
  };
}
