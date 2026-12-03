/**
 * messages.ts -- the held message reads and the writes beside them on the same paths, as procedures.
 *
 * Every read here is held open by the service while nothing it reads has
 * moved (`packages/service/src/http/held-read.ts`, `coder-host/transcript.ts`),
 * and answers once it has or once the hold ends: a long-held JSON read, not
 * an event iterator, so the wire is the one released desktops read. The
 * client asks each under the held deadline (`HOSTED_DEADLINE.HELD`).
 *
 * A read's query is taken loosely and checked by its handler, as the old
 * groups checked it, so a cursor that is none is refused as it was, and a
 * key no read names is ignored as it was. A write's body is exact
 * (`exactBodyInput`). The outputs are the wire schemas flipped
 * (`packages/service/src/orpc/base.ts`). Beside them, one part of a
 * transcript's message read whole, at once, for a part a page carried cut.
 *
 * Every procedure declares its own refusals (`declaredProcedure`): a read
 * refuses an agent, a worker, or a part not found, and a message or a
 * change of the queue refuses as the one steer path does
 * (`MESSAGE_REFUSALS`).
 */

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
  MAXIMUM_ATTACHMENTS_BODY_BYTES,
  VOICE_LINE_BOUNDS,
} from "../agent-wire.js";
import { transcriptNowAnswerSchema } from "../live-wire.js";
import {
  managerChatEditAnswerSchema,
  managerChatEditRequestSchema,
  managerChatReactAnswerSchema,
  managerChatReactRequestSchema,
} from "../manager-chat-live.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

/** A message is its words, its files, and a key: the bound's characters at JSON's widest escape, the files, and room for the keys around them. */
const MESSAGE_BODY_BYTES =
  6 * AGENT_BOUNDS.MAX_MESSAGE_CHARS + MAXIMUM_ATTACHMENTS_BODY_BYTES + 1_024;

/** An edit of a chat message is its words, at JSON's widest escape, and room for its key and the keys around them. */
const EDIT_BODY_BYTES = 6 * AGENT_BOUNDS.MAX_MESSAGE_CHARS + 1_024;

/** A line of a call is its words, at JSON's widest escape, and room for its ids and the keys around them. */
const VOICE_LINE_BODY_BYTES = 6 * VOICE_LINE_BOUNDS.TEXT_CHARS + 1_024;

/** The status a message handed to an agent is answered with: taken, its turn yet to read it. */
const ACCEPTED = 202;

/**
 * What a message to an agent refuses, and a change of its queue, which may
 * steer a queued message into it (`coder-host/steer.ts`'s
 * `steerAgentWritten`, `messages-procedures.ts`): the agent not found or not
 * the caller's to write to, words past the bound, a session still coming up,
 * a repository its checkout no longer reaches, a credential missing or
 * unreadable, and why its session would not take the words
 * (`runtime-sessions.ts`'s `failedCallRefusal`): a plan that cannot pay, its
 * session ended, its harness not reached from here, its device removed or
 * away. GitHub unanswered is let through by the steer and declared all the
 * same, as the client has always read it as its own failure. A queue full or
 * out of order is an invalid request.
 */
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
] as const;

/** A read of an agent's or a worker's transcript, or of one of its parts, refuses one not found: an agent the caller does not reach, a call or an index that names none. A cursor that is none is an invalid request. */
const readProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.NOT_FOUND));

/** A message to an agent, or a change of its queue. */
const messageProcedure = declaredProcedure.errors(refuses(...MESSAGE_REFUSALS));

/** A line of a call recorded refuses an agent not found or not the caller's to write to; a line its id names already under another speaker or call is an invalid request. */
const voiceLineProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED),
);

/** A member's reaction on a Manager's chat refuses an agent not found or not the caller's to write to, or a message the chat holds none of. */
const reactionProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED),
);

/** A query value as the handler reads it, checked there rather than here. */
const queryValue = EffectSchema.optionalKey(EffectSchema.String);

/** One agent, by the id its path names. */
const byId = { id: EffectSchema.String };

/** One message of a Manager's chat, by the Manager's id and the message's. */
const byChatMessage = { id: EffectSchema.String, message: EffectSchema.String };

/** One worker, by its parent's id and the delegation call that started it. */
const byCall = { id: EffectSchema.String, call: EffectSchema.String };

/** A transcript read past a cursor. */
const transcriptQuery = { after: queryValue };

/** An agent's or a worker's transcript, read past a cursor, held, or at once where `wait=none` asks (`TRANSCRIPT_NOW_QUERY`), its heavy parts cut where `parts=cut` asks (`TRANSCRIPT_PARTS_QUERY`). */
const agentTranscriptQuery = { ...transcriptQuery, wait: queryValue, parts: queryValue };

/** One part of a transcript's message, by the message's id and the part's index, each a path segment the handler checks. */
const byPart = { message: EffectSchema.String, index: EffectSchema.String };

/** A page of an agent's or a worker's transcript, with whether the held read would have held on it, and how soon the clock alone may end that, where it was read at once (`transcriptNowAnswerSchema`). */
const agentTranscriptAnswerSchema = EffectSchema.Struct({
  ...transcriptNowAnswerSchema.fields,
  holds: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** An agent's or a worker's transcript read back from its end: the newest page, or the page below `before`. */
/** A transcript read back from its end, below `before` where it names one, its heavy parts cut where `parts=cut` asks. */
const newestQuery = { before: queryValue, parts: queryValue };

/** The newest page with all it carries, or an older page, as the read named `before` or not. */
const newestAnswerSchema = EffectSchema.Union([agentNewestAnswerSchema, agentOlderAnswerSchema]);

export const messagesContract = {
  /** One agent's transcript past the cursor, held while it runs, or read at once where `wait=none` asks. */
  agent: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/messages" }))
    .input(EffectSchema.Struct({ ...byId, ...agentTranscriptQuery }))
    .output(EffectSchema.flip(agentTranscriptAnswerSchema)),
  /** One message handed to an agent, answering the agent as it then stands. */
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
  /** One person's message to a Manager's chat, written to the chat and handed to the Manager as the message above, answering it as it does and the message's id. */
  chatSend: messageProcedure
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
  /** One member's reaction given a message of a Manager's chat, or taken off it, as they ask; it opens no turn. */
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
  /** One member's edit of their own message of a Manager's chat, its words changed in place and marked edited; where they changed, the Manager is told in a line of its own, which steers its turn or opens one as a message does, and nothing of the chat is dropped. */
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
  /** One change of an agent's queue of messages waiting behind its turn, answering the queue as it then stands. */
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
  /** One line of a call into an agent, recorded as it stands: written once under its id, and grown in place after. */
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
  /** One agent's worker's transcript past the cursor, held while it runs, or read at once where `wait=none` asks. */
  agentWorker: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/subagents/{call}/messages" }))
    .input(EffectSchema.Struct({ ...byCall, ...agentTranscriptQuery }))
    .output(EffectSchema.flip(agentTranscriptAnswerSchema)),
  /** One agent's transcript read back from its end, at once: its newest page, or, with `before`, the page below it. */
  agentNewest: readProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: "/api/agents/{id}/messages/newest" }))
    .input(EffectSchema.Struct({ ...byId, ...newestQuery }))
    .output(EffectSchema.flip(newestAnswerSchema)),
  /** One agent's worker's transcript read back from its end, at once: its newest page, or, with `before`, the page below it. */
  agentWorkerNewest: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/subagents/{call}/messages/newest",
      }),
    )
    .input(EffectSchema.Struct({ ...byCall, ...newestQuery }))
    .output(EffectSchema.flip(newestAnswerSchema)),
  /** One part of a message of an agent's transcript, whole, read at once: what a page carried cut. */
  agentPart: readProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: "/api/agents/{id}/messages/{message}/parts/{index}",
      }),
    )
    .input(EffectSchema.Struct({ ...byId, ...byPart }))
    .output(EffectSchema.flip(agentPartAnswerSchema)),
  /** One part of a message of an agent's worker's transcript, whole, read at once. */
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
