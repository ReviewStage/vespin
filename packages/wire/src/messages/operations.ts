import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { INBOX_BOUNDS } from "../inbox/inbox-wire.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import {
  managerChatReadingAnswerSchema,
  managerChatReadingQuerySchema,
} from "./manager-chat-reading-wire.js";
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
} from "./manager-chat-wire.js";
import { messagePreviewAnswerSchema } from "./message-preview-wire.js";
import {
  agentChatSendAnswerSchema,
  agentChatSendRequestSchema,
  agentMessageAnswerSchema,
  agentMessageRequestSchema,
  agentQueueAnswerSchema,
  agentQueueChangeSchema,
  agentVoiceLineAnswerSchema,
  agentVoiceLineRequestSchema,
  attachmentUploadAnswerSchema,
  attachmentUploadRequestSchema,
  VOICE_LINE_BOUNDS,
} from "./messages-wire.js";
import { MESSAGE_REFUSALS } from "./refusals.js";
import { sentTurnAnswerSchema } from "./sent-turn-wire.js";
import {
  agentNewestAnswerSchema,
  agentOlderAnswerSchema,
  agentPartAnswerSchema,
  transcriptNowAnswerSchema,
} from "./transcript-wire.js";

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

const ATTACHMENT_UPLOAD_BODY_BYTES = 1_024;

const ACCEPTED = 202;

const AGENT_PATH = `${AGENTS_PATH}/{id}` as const;

const MESSAGES_PATH = `${AGENT_PATH}/messages` as const;

const MESSAGE_PATH = `${MESSAGES_PATH}/{message}` as const;

const CHAT_MESSAGES_PATH = `${AGENT_PATH}/chat-messages` as const;

const CHAT_MESSAGE_PATH = `${CHAT_MESSAGES_PATH}/{message}` as const;

const WORKER_MESSAGES_PATH = `${AGENT_PATH}/subagents/{call}/messages` as const;

const queryValue = EffectSchema.optionalKey(EffectSchema.String);

const byId = { id: EffectSchema.String };

const byChatMessage = { id: EffectSchema.String, message: EffectSchema.String };

const byCall = { id: EffectSchema.String, call: EffectSchema.String };

const agentTranscriptQuery = { after: queryValue, wait: queryValue, parts: queryValue };

const byPart = { message: EffectSchema.String, index: EffectSchema.String };

const agentTranscriptAnswerSchema = EffectSchema.Struct({
  ...transcriptNowAnswerSchema.fields,
  holds: EffectSchema.optionalKey(EffectSchema.Boolean),
});

const holderQuery = { holderAgent: queryValue, holder: queryValue };

const newestQuery = { before: queryValue, parts: queryValue };

const newestAnswerSchema = EffectSchema.Union([agentNewestAnswerSchema, agentOlderAnswerSchema]);

const SINCE = 36;

export const messageOperations = [
  query({
    name: "messages.agent",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MESSAGES_PATH,
    input: EffectSchema.Struct({ ...byId, ...agentTranscriptQuery }),
    output: agentTranscriptAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "messages.send",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MESSAGES_PATH,
    input: exactBodyInput(EffectSchema.Struct(byId), agentMessageRequestSchema),
    output: agentMessageAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    successStatus: ACCEPTED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: MESSAGE_REFUSALS,
    expose: {
      agentTool: {
        name: "message_agent",
        description:
          'Send another agent of your workspace a message, by its id, on any task. It lands in that agent\'s conversation under your name, opening with your mention link and closing with how to answer you where it can reach you, and only the two of you see it: a running agent reads it at its next step, and an idle one starts a turn on it; an archived agent is refused: bring it back with unarchive_agent first. An agent whose task is done or canceled is refused, since a tool never reopens a task: move the task with update_task first. Hand it pictures by images: a picture a member put in your chat, by the attachment id its line names, or one show_media answered. The call answers once its session took it, without waiting for a reply. Every message wakes its receiver, so never send one that only acknowledges, such as "On it", "Got it", or "Thanks": react 👍 to the message with react_to_agent instead, which wakes no one.',
      },
      cli: {
        command: ["agent", "send"],
        description:
          "Message a coding agent or a Manager; it reads it at its next step, or starts a turn on it. A Manager answers in its chat, which `vespin agent chat` reads; --thread replies in one of its threads",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.text": { name: "file", description: "The message, from a file or - for stdin" },
        },
      },
    },
  }),
  call({
    name: "messages.attachmentUpload",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENTS_PATH}/attachment-uploads`,
    input: attachmentUploadRequestSchema,
    output: attachmentUploadAnswerSchema,
    bodyCapBytes: ATTACHMENT_UPLOAD_BODY_BYTES,
  }),
  mutation({
    name: "messages.chatSend",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: CHAT_MESSAGES_PATH,
    input: exactBodyInput(EffectSchema.Struct(byId), agentChatSendRequestSchema),
    output: agentChatSendAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    successStatus: ACCEPTED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: [...MESSAGE_REFUSALS, HOSTED_API_ERROR.ID_TAKEN],
  }),
  query({
    name: "messages.chatRead",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: CHAT_MESSAGES_PATH,
    input: EffectSchema.Struct({ ...byId, ...managerChatReadingQuerySchema.fields }),
    output: managerChatReadingAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.INVALID_REQUEST],
    expose: {
      agentTool: {
        name: "chat_read_messages",
        description:
          "Read your chat's messages, newest first. Detailed format includes thread info (reply count, latest reply). Use chat_read_thread with message_id to read thread replies. Use chat_search to search.",
      },
      cli: {
        command: ["agent", "chat"],
        description:
          "Read a Manager's chat, the newest first, or one of its threads with --thread; a message that asks you names its Inbox thread, which `vespin inbox answer` answers",
        flagByInput: {
          id: CLI_INPUT.AGENT,
          threadRoot: {
            name: "thread",
            description:
              "Read one thread, by the id of any of its messages: its root, then its replies",
          },
          cursor: {
            name: "cursor",
            description: "The nextCursor a previous read printed, for the page before it",
          },
          limit: { name: "limit", description: "How many messages, 1 to 100; 20 by default" },
        },
      },
    },
  }),
  mutation({
    name: "messages.chatReact",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CHAT_MESSAGE_PATH}/reactions`,
    input: exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatReactRequestSchema),
    output: managerChatReactAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      agentTool: {
        name: "chat_react",
        description:
          "Add a reaction to a message in your chat, or take yours off with `remove`. An acknowledgment with nothing new to add is a `thumbsup` reaction, never a message.",
      },
    },
  }),
  mutation({
    name: "messages.chatPin",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CHAT_MESSAGE_PATH}/pin`,
    input: exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatPinRequestSchema),
    output: managerChatPinAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  call({
    name: "messages.chatSuggest",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CHAT_MESSAGE_PATH}/suggestion`,
    input: exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatSuggestRequestSchema),
    output: managerChatSuggestAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    successStatus: ACCEPTED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "messages.chatEdit",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: CHAT_MESSAGE_PATH,
    input: exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatEditRequestSchema),
    output: managerChatEditAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: EDIT_BODY_BYTES,
    refuses: MESSAGE_REFUSALS,
    expose: {
      agentTool: {
        name: "chat_edit",
        description:
          'Correct a message you sent with chat_send or send_slack_message by editing it, never with a second "Correction:" message: a typo, a wrong link or chip, or a wrong fact. An edit mirrors to Slack too and shows (edited), but marks nothing unread and notifies no one, in Vespin or Slack. Never edit an acknowledgment into an outcome: a status outcome or result goes in a new chat_send message, with an ask where they must act. An edit changes only the words, even once its ask is answered or it has replies; the ask itself stays as sent, and changing it is a new ask with `replaces`. You edit only your own messages, and never a line spoken on a voice call.',
      },
    },
  }),
  query({
    name: "messages.chatVersions",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${CHAT_MESSAGE_PATH}/versions`,
    input: EffectSchema.Struct(byChatMessage),
    output: managerChatVersionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "messages.chatSent",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${CHAT_MESSAGE_PATH}/sent`,
    input: EffectSchema.Struct(byChatMessage),
    output: sentTurnAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "messages.chatThreadDelete",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${CHAT_MESSAGE_PATH}/thread`,
    input: exactBodyInput(EffectSchema.Struct(byChatMessage), managerChatThreadDeleteRequestSchema),
    output: managerChatThreadDeleteAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: MESSAGE_REFUSALS,
  }),
  mutation({
    name: "messages.queue",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/queue`,
    input: exactBodyInput(EffectSchema.Struct(byId), agentQueueChangeSchema),
    output: agentQueueAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MESSAGE_BODY_BYTES,
    refuses: MESSAGE_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "queue", "resume"],
        description:
          "Resume an agent's paused queue, which a Stop, a failed turn, or a refused hand-off pauses",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
        },
      },
    },
  }),
  mutation({
    name: "messages.recordVoiceLine",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/voice-lines`,
    input: exactBodyInput(EffectSchema.Struct(byId), agentVoiceLineRequestSchema),
    output: agentVoiceLineAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: VOICE_LINE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "messages.agentWorker",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKER_MESSAGES_PATH,
    input: EffectSchema.Struct({ ...byCall, ...agentTranscriptQuery }),
    output: agentTranscriptAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "messages.agentNewest",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${MESSAGES_PATH}/newest`,
    input: EffectSchema.Struct({ ...byId, ...newestQuery }),
    output: newestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["agent", "logs"],
        description:
          "Print an agent's transcript, or one of its workers' with --worker, or one call of it whole with --call; --follow streams the turn under way (with --json, the whole transcript once it ends)",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
    },
  }),
  query({
    name: "messages.agentWorkerNewest",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${WORKER_MESSAGES_PATH}/newest`,
    input: EffectSchema.Struct({ ...byCall, ...newestQuery }),
    output: newestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "messages.preview",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${MESSAGE_PATH}/preview`,
    input: EffectSchema.Struct({ ...byChatMessage, ...holderQuery }),
    output: messagePreviewAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "messages.agentPart",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${MESSAGE_PATH}/parts/{index}`,
    input: EffectSchema.Struct({ ...byId, ...byPart }),
    output: agentPartAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "messages.agentWorkerPart",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${WORKER_MESSAGES_PATH}/{message}/parts/{index}`,
    input: EffectSchema.Struct({ ...byCall, ...byPart }),
    output: agentPartAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
