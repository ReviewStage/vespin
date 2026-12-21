import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  AGENT_BOUNDS,
  agentChatSendAnswerSchema,
  agentChatSendRequestSchema,
  agentMessageAnswerSchema,
  agentMessageRequestSchema,
  agentNewestAnswerSchema,
  agentOlderAnswerSchema,
  agentPartAnswerSchema,
  agentQueueAnswerSchema,
  agentQueueChangeSchema,
  agentVoiceLineAnswerSchema,
  agentVoiceLineRequestSchema,
  attachmentUploadAnswerSchema,
  attachmentUploadRequestSchema,
  MAXIMUM_ATTACHMENTS_BODY_BYTES,
  VOICE_LINE_BOUNDS,
} from "../agent-wire.js";
import { INBOX_BOUNDS } from "../inbox-wire.js";
import { transcriptNowAnswerSchema } from "../live-wire.js";
import {
  managerChatEditAnswerSchema,
  managerChatEditRequestSchema,
  managerChatPinAnswerSchema,
  managerChatPinRequestSchema,
  managerChatReactAnswerSchema,
  managerChatReactRequestSchema,
  managerChatSuggestAnswerSchema,
  managerChatSuggestRequestSchema,
  managerChatThreadDeleteAnswerSchema,
  managerChatThreadDeleteRequestSchema,
  managerChatVersionsAnswerSchema,
} from "../manager-chat-live.js";
import {
  managerChatReadingAnswerSchema,
  managerChatReadingQuerySchema,
} from "../manager-chat-reading-wire.js";
import { messagePreviewAnswerSchema } from "../message-preview-wire.js";
import { sentTurnAnswerSchema } from "../sent-turn-wire.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const MESSAGE_BODY_BYTES =
  6 * AGENT_BOUNDS.MAX_MESSAGE_CHARS + MAXIMUM_ATTACHMENTS_BODY_BYTES + 1_024;

const EDIT_BODY_BYTES =
  6 *
    (AGENT_BOUNDS.MAX_MESSAGE_CHARS +
      INBOX_BOUNDS.MAX_FIELDS *
        (INBOX_BOUNDS.MAX_LABEL_CHARS + INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS) +
      INBOX_BOUNDS.MAX_OPTIONS * INBOX_BOUNDS.MAX_LABEL_CHARS) +
  2_048;

const VOICE_LINE_BODY_BYTES = 6 * VOICE_LINE_BOUNDS.TEXT_CHARS + 1_024;

const ACCEPTED = 202;

export const MESSAGE_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.MESSAGE_TOO_LONG,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
  HOSTED_API_ERROR.GITHUB_UNANSWERED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT,
  HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE,
  HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED,
  HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE,
  HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
  HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
  HOSTED_API_ERROR.UPLOAD_NOT_KEPT,
] as const;

const readProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.NOT_FOUND));

const messageProcedure = declaredProcedure.errors(refuses(...MESSAGE_REFUSALS));

const chatSendProcedure = declaredProcedure.errors(
  refuses(...MESSAGE_REFUSALS, HOSTED_API_ERROR.ID_TAKEN),
);

const voiceLineProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED),
);

const reactionProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED),
);

const pinProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.NOT_FOUND));

const ATTACHMENT_UPLOAD_BODY_BYTES = 1_024;

const queryValue = EffectSchema.optionalKey(EffectSchema.String);

const byId = { id: EffectSchema.String };

const byChatMessage = { id: EffectSchema.String, message: EffectSchema.String };

const byCall = { id: EffectSchema.String, call: EffectSchema.String };

const transcriptQuery = { after: queryValue };

const agentTranscriptQuery = { ...transcriptQuery, wait: queryValue, parts: queryValue };

const byPart = { message: EffectSchema.String, index: EffectSchema.String };

const agentTranscriptAnswerSchema = EffectSchema.Struct({
  ...transcriptNowAnswerSchema.fields,
  holds: EffectSchema.optionalKey(EffectSchema.Boolean),
});

const holderQuery = { holderAgent: queryValue, holder: queryValue };

const newestQuery = { before: queryValue, parts: queryValue };

const newestAnswerSchema = EffectSchema.Union([agentNewestAnswerSchema, agentOlderAnswerSchema]);

export const messagesContract = {
  agent: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/messages" }))
    .input(EffectSchema.Struct({ ...byId, ...agentTranscriptQuery }))
    .output(EffectSchema.flip(agentTranscriptAnswerSchema)),
  send: messageProcedure
    .meta(bodyCap(MESSAGE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/messages",
        successStatus: ACCEPTED,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byId), agentMessageRequestSchema))
    .output(EffectSchema.flip(agentMessageAnswerSchema)),
  attachmentUpload: declaredProcedure
    .meta(bodyCap(ATTACHMENT_UPLOAD_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: "/api/agents/attachment-uploads" }))
    .input(attachmentUploadRequestSchema)
    .output(EffectSchema.flip(attachmentUploadAnswerSchema)),
  chatSend: chatSendProcedure
    .meta(bodyCap(MESSAGE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/chat-messages",
        successStatus: ACCEPTED,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byId), agentChatSendRequestSchema))
    .output(EffectSchema.flip(agentChatSendAnswerSchema)),
  chatRead: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.INVALID_REQUEST))
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/chat-messages" }))
    .input(EffectSchema.Struct({ ...byId, ...managerChatReadingQuerySchema.fields }))
    .output(EffectSchema.flip(managerChatReadingAnswerSchema)),
  chatReact: reactionProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/chat-messages/{message}/reactions",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatReactRequestSchema))
    .output(EffectSchema.flip(managerChatReactAnswerSchema)),
  chatPin: pinProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/chat-messages/{message}/pin",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatPinRequestSchema))
    .output(EffectSchema.flip(managerChatPinAnswerSchema)),
  chatSuggest: pinProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/chat-messages/{message}/suggestion",
        successStatus: ACCEPTED,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatSuggestRequestSchema))
    .output(EffectSchema.flip(managerChatSuggestAnswerSchema)),
  chatEdit: messageProcedure
    .meta(bodyCap(EDIT_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PATCH,
        path: "/api/agents/{id}/chat-messages/{message}",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatEditRequestSchema))
    .output(EffectSchema.flip(managerChatEditAnswerSchema)),
  chatVersions: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/chat-messages/{message}/versions",
      }),
    )
    .input(EffectSchema.Struct(byChatMessage))
    .output(EffectSchema.flip(managerChatVersionsAnswerSchema)),
  chatSent: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/chat-messages/{message}/sent",
      }),
    )
    .input(EffectSchema.Struct(byChatMessage))
    .output(EffectSchema.flip(sentTurnAnswerSchema)),
  chatThreadDelete: messageProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: "/api/agents/{id}/chat-messages/{message}/thread",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatThreadDeleteRequestSchema))
    .output(EffectSchema.flip(managerChatThreadDeleteAnswerSchema)),
  queue: messageProcedure
    .meta(bodyCap(MESSAGE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/queue",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byId), agentQueueChangeSchema))
    .output(EffectSchema.flip(agentQueueAnswerSchema)),
  recordVoiceLine: voiceLineProcedure
    .meta(bodyCap(VOICE_LINE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/agents/{id}/voice-lines",
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(byId), agentVoiceLineRequestSchema))
    .output(EffectSchema.flip(agentVoiceLineAnswerSchema)),
  agentWorker: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/subagents/{call}/messages" }))
    .input(EffectSchema.Struct({ ...byCall, ...agentTranscriptQuery }))
    .output(EffectSchema.flip(agentTranscriptAnswerSchema)),
  agentNewest: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/messages/newest" }))
    .input(EffectSchema.Struct({ ...byId, ...newestQuery }))
    .output(EffectSchema.flip(newestAnswerSchema)),
  agentWorkerNewest: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/subagents/{call}/messages/newest",
      }),
    )
    .input(EffectSchema.Struct({ ...byCall, ...newestQuery }))
    .output(EffectSchema.flip(newestAnswerSchema)),
  preview: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/messages/{message}/preview",
      }),
    )
    .input(EffectSchema.Struct({ ...byChatMessage, ...holderQuery }))
    .output(EffectSchema.flip(messagePreviewAnswerSchema)),
  agentPart: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/messages/{message}/parts/{index}",
      }),
    )
    .input(EffectSchema.Struct({ ...byId, ...byPart }))
    .output(EffectSchema.flip(agentPartAnswerSchema)),
  agentWorkerPart: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/subagents/{call}/messages/{message}/parts/{index}",
      }),
    )
    .input(EffectSchema.Struct({ ...byCall, ...byPart }))
    .output(EffectSchema.flip(agentPartAnswerSchema)),
};
