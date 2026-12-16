import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { ACCOUNT_INBOX_REPOSITORYLESS, accountInboxAnswerSchema } from "../account-inbox-wire.js";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agent-wire.js";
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
} from "../inbox-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";
import { MESSAGE_REFUSALS } from "./messages.js";

const NOD_BODY_BYTES = 1_024;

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

const READ_ALL_BODY_BYTES = 1_024;

const RANK_NOW_BODY_BYTES = 1_024;

const TAKE_BACK_BODY_BYTES = 1_024;

const HAND_OFF_BODY_BYTES = 1_024;

const REMIND_BODY_BYTES = 1_024;

const READ_MARK_BODY_BYTES = 1_024;

const THREAD_REFUSALS = MESSAGE_REFUSALS;

const threadMessageProcedure = declaredProcedure.errors(
  refuses(...THREAD_REFUSALS, HOSTED_API_ERROR.ID_TAKEN),
);

const settleProcedure = declaredProcedure.errors(
  refuses(...THREAD_REFUSALS, HOSTED_API_ERROR.ALREADY_WRITTEN),
);

const closeProcedure = declaredProcedure.errors(
  refuses(...THREAD_REFUSALS, HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.ID_TAKEN),
);

const homeProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.NOT_FOUND));

const readStateProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN),
);

const readAllProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.ALREADY_WRITTEN));

const INBOX_PROCEDURE_PATH = {
  TASK: "/api/tasks/{id}/inbox",
  AGENT: "/api/agents/{id}/inbox",
  ITEM: "/api/inbox/{id}",
  ITEM_CLOSE: "/api/inbox/{id}/close",
  ITEM_TAKE_BACK: "/api/inbox/{id}/take-back",
  ITEM_HAND_OFF: "/api/inbox/{id}/hand-off",
  ITEM_MESSAGES: "/api/inbox/{id}/messages",
  ITEM_READ: "/api/inbox/{id}/read",
  ITEM_READ_MARK: "/api/inbox/{id}/read-mark",
  ITEM_REMIND: "/api/inbox/{id}/remind",
  ITEM_SNOOZE: "/api/inbox/{id}/snooze",
} as const;

const pathIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

const pastCursorSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  after: EffectSchema.optionalKey(inboxCursorSchema),
});

export const inboxContract = {
  account: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.INBOX }))
    .input(
      EffectSchema.Struct({
        after: EffectSchema.optionalKey(inboxCursorSchema),
        archived: EffectSchema.optionalKey(EffectSchema.String),
        [ACCOUNT_INBOX_REPOSITORYLESS.QUERY]: EffectSchema.optionalKey(
          EffectSchema.Literal(ACCOUNT_INBOX_REPOSITORYLESS.INCLUDE),
        ),
      }),
    )
    .output(EffectSchema.flip(accountInboxAnswerSchema)),
  task: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: INBOX_PROCEDURE_PATH.TASK }))
    .input(pastCursorSchema)
    .output(EffectSchema.flip(inboxAnswerSchema)),
  agent: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: INBOX_PROCEDURE_PATH.AGENT }))
    .input(pastCursorSchema)
    .output(EffectSchema.flip(inboxAnswerSchema)),
  home: homeProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: INBOX_PROCEDURE_PATH.ITEM }))
    .input(pathIdSchema)
    .output(EffectSchema.flip(inboxItemHomeSchema)),
  answer: settleProcedure
    .meta(bodyCap(NOD_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: INBOX_PROCEDURE_PATH.ITEM,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxAcknowledgeRequestSchema))
    .output(EffectSchema.flip(inboxAnsweredSchema)),
  close: closeProcedure
    .meta(bodyCap(CLOSE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: INBOX_PROCEDURE_PATH.ITEM_CLOSE,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxCloseRequestSchema))
    .output(EffectSchema.flip(inboxAnsweredSchema)),
  takeBack: settleProcedure
    .meta(bodyCap(TAKE_BACK_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: INBOX_PROCEDURE_PATH.ITEM_TAKE_BACK,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxTakeBackRequestSchema))
    .output(EffectSchema.flip(inboxTakenBackSchema)),
  handOff: settleProcedure
    .meta(bodyCap(HAND_OFF_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: INBOX_PROCEDURE_PATH.ITEM_HAND_OFF,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxHandOffRequestSchema))
    .output(EffectSchema.flip(inboxAnsweredSchema)),
  message: threadMessageProcedure
    .meta(bodyCap(MESSAGE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: INBOX_PROCEDURE_PATH.ITEM_MESSAGES,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxMessageRequestSchema))
    .output(EffectSchema.flip(inboxMessagedSchema)),
  start: threadMessageProcedure
    .meta(bodyCap(START_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.INBOX }))
    .input(exactInput(inboxStartRequestSchema))
    .output(EffectSchema.flip(inboxMessagedSchema)),
  markItemRead: readStateProcedure
    .meta(openapi({ method: HTTP_METHOD.PUT, path: INBOX_PROCEDURE_PATH.ITEM_READ }))
    .input(pathIdSchema)
    .output(EffectSchema.flip(inboxReadStateSchema)),
  markItemUnread: readStateProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: INBOX_PROCEDURE_PATH.ITEM_READ }))
    .input(pathIdSchema)
    .output(EffectSchema.flip(inboxReadStateSchema)),
  markItemReadMark: readStateProcedure
    .meta(bodyCap(READ_MARK_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: INBOX_PROCEDURE_PATH.ITEM_READ_MARK,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxReadMarkRequestSchema))
    .output(EffectSchema.flip(inboxReadStateSchema)),
  remindItem: readStateProcedure
    .meta(bodyCap(REMIND_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: INBOX_PROCEDURE_PATH.ITEM_REMIND,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxItemRemindRequestSchema))
    .output(EffectSchema.flip(inboxReadStateSchema)),
  snoozeItem: readStateProcedure
    .meta(bodyCap(REMIND_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: INBOX_PROCEDURE_PATH.ITEM_SNOOZE,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(pathIdSchema, inboxItemRemindRequestSchema))
    .output(EffectSchema.flip(inboxReadStateSchema)),
  markAllRead: readAllProcedure
    .meta(bodyCap(READ_ALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.INBOX_READ }))
    .input(exactInput(inboxReadAllRequestSchema))
    .output(EffectSchema.flip(inboxReadAllSchema)),
  rankNow: declaredProcedure
    .meta(bodyCap(RANK_NOW_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.INBOX_RANK }))
    .input(exactInput(inboxRankNowRequestSchema))
    .output(EffectSchema.flip(inboxRankNowSchema)),
};
