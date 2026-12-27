import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { INBOX_BOUNDS } from "../inbox/inbox-wire.js";
import { HTTP_METHOD } from "../json.js";
import {
  managerChatPinRequestSchema,
  managerChatReactRequestSchema,
} from "../messages/manager-chat-wire.js";
import { MESSAGE_REFUSALS } from "../messages/refusals.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  threadEditRequestSchema,
  threadMessageChangedSchema,
  threadMessagesAnswerSchema,
  threadMessagesQuerySchema,
  threadPostedSchema,
  threadPostRequestSchema,
  threadReadAnswerSchema,
  threadReadRequestSchema,
  threadsForAnswerSchema,
  threadsForQuerySchema,
} from "./thread-wire.js";

const SMALL_BODY_BYTES = 1_024;

const MESSAGE_BODY_BYTES =
  6 *
    (AGENT_BOUNDS.MAX_MESSAGE_CHARS +
      INBOX_BOUNDS.MAX_FIELDS *
        (INBOX_BOUNDS.MAX_LABEL_CHARS + INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS) +
      INBOX_BOUNDS.MAX_OPTIONS * INBOX_BOUNDS.MAX_LABEL_CHARS) +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  2_048;

const THREADS_PATH = "/api/threads";

const THREAD_PATH = `${THREADS_PATH}/{id}` as const;

const THREAD_MESSAGES_PATH = `${THREAD_PATH}/messages` as const;

const THREAD_MESSAGE_PATH = `${THREAD_MESSAGES_PATH}/{message}` as const;

const threadParamsSchema = EffectSchema.Struct({ id: wireUuidSchema });

const messageParamsSchema = EffectSchema.Struct({ id: wireUuidSchema, message: wireUuidSchema });

const SINCE = 40;

const WRITE_REFUSALS = [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED] as const;

export const threadOperations = [
  query({
    name: "threads.for",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: THREADS_PATH,
    input: exactInput(threadsForQuerySchema),
    output: threadsForAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "thread.messages",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: THREAD_MESSAGES_PATH,
    input: exactInput(threadMessagesQuerySchema),
    output: threadMessagesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "threads.post",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: THREAD_MESSAGES_PATH,
    input: exactBodyInput(threadParamsSchema, threadPostRequestSchema),
    output: threadPostedSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: [...MESSAGE_REFUSALS, HOSTED_API_ERROR.ID_TAKEN],
  }),
  mutation({
    name: "threads.edit",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: THREAD_MESSAGE_PATH,
    input: exactBodyInput(messageParamsSchema, threadEditRequestSchema),
    output: threadMessageChangedSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: MESSAGE_REFUSALS,
  }),
  mutation({
    name: "threads.remove",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: THREAD_MESSAGE_PATH,
    input: messageParamsSchema,
    output: threadMessageChangedSchema,
    refuses: WRITE_REFUSALS,
  }),
  mutation({
    name: "threads.react",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${THREAD_MESSAGE_PATH}/reactions`,
    input: exactBodyInput(messageParamsSchema, managerChatReactRequestSchema),
    output: threadMessageChangedSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: WRITE_REFUSALS,
  }),
  mutation({
    name: "threads.pin",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${THREAD_MESSAGE_PATH}/pin`,
    input: exactBodyInput(messageParamsSchema, managerChatPinRequestSchema),
    output: threadMessageChangedSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: WRITE_REFUSALS,
  }),
  mutation({
    name: "threads.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${THREAD_PATH}/read`,
    input: exactBodyInput(threadParamsSchema, threadReadRequestSchema),
    output: threadReadAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
