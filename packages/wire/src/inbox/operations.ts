import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { MESSAGE_REFUSALS } from "../messages/refusals.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import { TASKS_PATH } from "../tasks/paths.js";
import { ACCOUNT_INBOX_REPOSITORYLESS, accountInboxAnswerSchema } from "./account-inbox-wire.js";
import {
  INBOX_BOUNDS,
  inboxAcknowledgeRequestSchema,
  inboxAnsweredSchema,
  inboxAnswerSchema,
  inboxCloseRequestSchema,
  inboxCursorSchema,
  inboxHandOffRequestSchema,
  inboxItemHomeSchema,
  inboxItemRemindRequestSchema,
  inboxMessagedSchema,
  inboxMessageRequestSchema,
  inboxRankNowRequestSchema,
  inboxRankNowSchema,
  inboxReadAllRequestSchema,
  inboxReadAllSchema,
  inboxReadMarkRequestSchema,
  inboxReadStateSchema,
  inboxStartRequestSchema,
  inboxTakeBackRequestSchema,
  inboxTakenBackSchema,
} from "./inbox-wire.js";
import { INBOX_PATH } from "./paths.js";

const SMALL_BODY_BYTES = 1_024;

const CLOSE_BODY_BYTES =
  6 * INBOX_BOUNDS.MAX_MESSAGE_CHARS + MAXIMUM_ATTACHMENTS_BODY_BYTES + 2_048;

const MESSAGE_BODY_BYTES =
  6 *
    (INBOX_BOUNDS.MAX_MESSAGE_CHARS +
      INBOX_BOUNDS.MAX_FIELDS *
        (INBOX_BOUNDS.MAX_LABEL_CHARS + INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS) +
      INBOX_BOUNDS.MAX_OPTIONS * INBOX_BOUNDS.MAX_LABEL_CHARS) +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  2_048;

const START_BODY_BYTES =
  6 * (INBOX_BOUNDS.MAX_TITLE_CHARS + INBOX_BOUNDS.MAX_MESSAGE_CHARS) +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  2_048;

const THREAD_MESSAGE_REFUSALS = [...MESSAGE_REFUSALS, HOSTED_API_ERROR.ID_TAKEN] as const;

const SETTLE_REFUSALS = [...MESSAGE_REFUSALS, HOSTED_API_ERROR.ALREADY_WRITTEN] as const;

const CLOSE_REFUSALS = [...SETTLE_REFUSALS, HOSTED_API_ERROR.ID_TAKEN] as const;

const READ_STATE_REFUSALS = [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN] as const;

const INBOX_ITEM_PATH = `${INBOX_PATH}/{id}` as const;

const pathIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

const pastCursorSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  after: EffectSchema.optionalKey(inboxCursorSchema),
});

const accountQuerySchema = EffectSchema.Struct({
  after: EffectSchema.optionalKey(inboxCursorSchema),
  archived: EffectSchema.optionalKey(EffectSchema.String),
  [ACCOUNT_INBOX_REPOSITORYLESS.QUERY]: EffectSchema.optionalKey(
    EffectSchema.Literal(ACCOUNT_INBOX_REPOSITORYLESS.INCLUDE),
  ),
});

const SINCE = 36;

export const inboxOperations = [
  query({
    name: "inbox.account",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INBOX_PATH,
    input: accountQuerySchema,
    output: accountInboxAnswerSchema,
  }),
  query({
    name: "inbox.task",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASKS_PATH}/{id}/inbox`,
    input: pastCursorSchema,
    output: inboxAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "inbox.agent",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/inbox`,
    input: pastCursorSchema,
    output: inboxAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "inbox.home",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INBOX_ITEM_PATH,
    input: pathIdSchema,
    output: inboxItemHomeSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "inbox.answer",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: INBOX_ITEM_PATH,
    input: exactBodyInput(pathIdSchema, inboxAcknowledgeRequestSchema),
    output: inboxAnsweredSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: SETTLE_REFUSALS,
  }),
  mutation({
    name: "inbox.close",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INBOX_ITEM_PATH}/close`,
    input: exactBodyInput(pathIdSchema, inboxCloseRequestSchema),
    output: inboxAnsweredSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CLOSE_BODY_BYTES,
    refuses: CLOSE_REFUSALS,
  }),
  mutation({
    name: "inbox.takeBack",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INBOX_ITEM_PATH}/take-back`,
    input: exactBodyInput(pathIdSchema, inboxTakeBackRequestSchema),
    output: inboxTakenBackSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: SETTLE_REFUSALS,
  }),
  mutation({
    name: "inbox.handOff",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INBOX_ITEM_PATH}/hand-off`,
    input: exactBodyInput(pathIdSchema, inboxHandOffRequestSchema),
    output: inboxAnsweredSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: SETTLE_REFUSALS,
  }),
  mutation({
    name: "inbox.message",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INBOX_ITEM_PATH}/messages`,
    input: exactBodyInput(pathIdSchema, inboxMessageRequestSchema),
    output: inboxMessagedSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: THREAD_MESSAGE_REFUSALS,
  }),
  mutation({
    name: "inbox.start",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: INBOX_PATH,
    input: exactInput(inboxStartRequestSchema),
    output: inboxMessagedSchema,
    bodyCapBytes: START_BODY_BYTES,
    refuses: THREAD_MESSAGE_REFUSALS,
  }),
  mutation({
    name: "inbox.markItemRead",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_ITEM_PATH}/read`,
    input: pathIdSchema,
    output: inboxReadStateSchema,
    refuses: READ_STATE_REFUSALS,
  }),
  mutation({
    name: "inbox.markItemUnread",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${INBOX_ITEM_PATH}/read`,
    input: pathIdSchema,
    output: inboxReadStateSchema,
    refuses: READ_STATE_REFUSALS,
  }),
  mutation({
    name: "inbox.markItemReadMark",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_ITEM_PATH}/read-mark`,
    input: exactBodyInput(pathIdSchema, inboxReadMarkRequestSchema),
    output: inboxReadStateSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: READ_STATE_REFUSALS,
  }),
  mutation({
    name: "inbox.remindItem",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_ITEM_PATH}/remind`,
    input: exactBodyInput(pathIdSchema, inboxItemRemindRequestSchema),
    output: inboxReadStateSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: READ_STATE_REFUSALS,
  }),
  mutation({
    name: "inbox.snoozeItem",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_ITEM_PATH}/snooze`,
    input: exactBodyInput(pathIdSchema, inboxItemRemindRequestSchema),
    output: inboxReadStateSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: READ_STATE_REFUSALS,
  }),
  mutation({
    name: "inbox.markAllRead",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_PATH}/read`,
    input: exactInput(inboxReadAllRequestSchema),
    output: inboxReadAllSchema,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
  call({
    name: "inbox.rankNow",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${INBOX_PATH}/rank`,
    input: exactInput(inboxRankNowRequestSchema),
    output: inboxRankNowSchema,
    bodyCapBytes: SMALL_BODY_BYTES,
  }),
] as const;
