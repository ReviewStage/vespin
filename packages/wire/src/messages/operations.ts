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
    expose: {
      memberTool: {
        name: "wait_for_agent",
        description:
          "Wait on a coding agent or Manager the member can see, by its id, rather than polling read_agent: it holds up to 50 seconds and answers as soon as the agent's turn ends (outcome ended, whether it completed, failed, or was stopped) or it opens a new ask (outcome asked), else still_working. Without a cursor it answers at once where the agent is not at work or holds an open ask. Each answer says the agent's status and why where it failed, latest (one line of what it last said or did), its open asks (each with its threadId and askId, which answer_ask answers, but for a setup card, marked answerInApp, which the member settles in the app), and a cursor: call again with it to go on waiting. Where a Manager's turn wrote in its chat, reply is that turn's newest message, whole up to 16000 characters, with its id and, where it stands in a thread, its threadRoot, which message_agent takes to answer there. read_agent_transcript reads the whole of what it said, and read_manager_chat a Manager's chat. It only reads: the agent is not told.",
      },
    },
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
          'Send another agent of your workspace a message, by its id, on any task. It lands in that agent\'s conversation under your name, opening with your mention link and closing with how to answer you where it can reach you, and only the two of you see it: a running agent reads it at its next step, an idle one starts a turn on it, and an idle Manager first waits 30 seconds, so what reaches it meanwhile is read in the same turn, except from the Chief of Staff; an archived agent is refused: bring it back with unarchive_agent first. An agent whose task is done or canceled is refused, since a tool never reopens a task: move the task with update_task first. Hand it pictures by images: a picture a member put in your chat, by the attachment id its line names, or one show_media answered. The call answers once its session took it, without waiting for a reply. Every message wakes its receiver, so never send one that only acknowledges, such as "On it", "Got it", or "Thanks": react 👍 to the message with react_to_agent instead, which wakes no one.',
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
      memberTool: {
        name: "message_agent",
        description:
          "Send a coding agent or Manager the member can see a message, by its id, as the member's own words, as their composer would: it lands in the agent's conversation under the member's name, and in a Manager's chat as a new message of theirs, or, with threadRoot, as their reply in one of its threads, and a teammate's agent reads it under the member's label. A running agent reads it at its next step, and an idle one starts a turn on it. With queue true, a coding agent holds it behind its turn instead, and answers `accepted` with `delivery` `queued`, the queued message's `messageId`, which change_agent_queue takes, and how many messages stand `ahead` of it, or `handed-on` where the agent stood idle and it goes at once, unconfirmed, since a refusal puts it back and pauses the queue, with a `waitCursor` wait_for_agent takes to wait for the reply; and `paused` with why where the queue stands paused, which sends nothing until change_agent_queue resumes it. A Manager takes no queue: queue true posts to its chat as false does, and its answer's `note` says it was not queued.",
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
      memberTool: {
        name: "read_manager_chat",
        description:
          "Read a Manager's chat as the member sees it in the app, by the Manager's id: its messages, the newest first, a page at a time, with nextCursor where older ones stand. Each message has its id, whether the Manager wrote it (fromManager), who wrote it (the Manager by name, `you` for the member, or another member by name, with fromUserId), its words, when it was sent, how many files went with it, the answer a member's message carries, and on a message of the chat itself, how many replies its thread holds. A message that asks the member something carries ask: its Inbox threadId, whether it stands open, its askId while it does, and the ask itself, which answer_ask answers; waitsOnYou says whether it waits on the member or on the teammate waitsOn names, and a settled one carries its answer and who gave it. Pass threadRoot to read one thread: its root, then its replies, the newest first. message_agent writes to the chat, and with threadRoot in a thread. It only reads: the Manager is not told, and nothing is marked read.",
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
      memberTool: {
        name: "change_agent_queue",
        description:
          "Change the queue of a coding agent the member may message, by its id, as their queue controls would: the messages message_agent's queue left waiting behind its turn, each by the id message_agent answered as it queued it and read_agent lists. Resume a queue a Stop, a failed turn, or a refused hand-off paused; hold a message, so the queue stops at it, or let it go; edit its words; delete it; reorder the queue; or steer a message into the turn under way now, which takes it out of the queue. Any member who may message the agent changes any message in its queue, whoever queued it. Where the agent stands idle, every change but a delete hands the next message on at once, as a turn's end would, a steer starting a turn with its message. A change that hands a message on, a steer included, answers a waitCursor, which wait_for_agent takes to wait for the agent's reply to it.",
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
      memberTool: {
        name: "read_agent_transcript",
        description:
          "Read the whole transcript of a coding agent or Manager the member can see, by its id, or of one of its workers, page by page: a page of its whole transcript: each line sent to it under who sent it, what it said, and which tools it called on what, outputs left out, each entry cut to 4000 characters and the page to 16000, each of its own with the messageId of the message it stands in. The newest page comes first; pass the page's older as before to read back, its newer as after to read on, or from start for its first page. Each line sent to it also carries its lineId, and each call its callId. Name a worker by the callId of the call that started it to page through that worker's transcript instead; name a call by its messageId and callId to read that one call whole, its input and its output or its error, which a page leaves out, each cut on a line at 40000 characters with how many were left out. The pictures the agent showed on the agent's own page read, or by the call read come back after the answer as image content, the newest 4 at most and 2 MB together, each listed on pictures by its id and mediaType. What a Manager said to the member reads as its chat with read_manager_chat. It only reads: the agent is not told.",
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
