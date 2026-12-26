export {
  ACCOUNT_INBOX_REPOSITORYLESS,
  type AccountFailedRun,
  type AccountInboxAnswer,
  type AccountInboxEntry,
  type AccountInboxTask,
  accountFailedRunSchema,
  accountInboxAnswerSchema,
  accountInboxAutomationSchema,
  accountInboxEntrySchema,
  accountInboxTaskSchema,
  accountTasklessEntrySchema,
} from "@repo/wire/inbox";

export const ACCOUNT_INBOX_OUTSIDE = {
  QUERY: "outside",
  CARRY: "carry",
} as const;
