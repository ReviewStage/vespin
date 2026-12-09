import { readChosenIdHolder, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  editManagerChatMessage,
  readManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  type SlackHeard,
  slackHeardMessageAt,
  slackTeamWorkspaces,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import { MESSAGE_CHANNEL, SLACK_LINE_BOUNDS } from "@repo/wire";
import { DateTime, Effect, Option, Result } from "effect";
import { chatEditLine } from "../agents/coder-host/manager-chat-line.js";
import { agentTakingMessage, steerMemberWords } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { logStoreFailure } from "../http/store-failure.js";

const EDIT_WORDS_CHARS = AGENT_BOUNDS.MAX_MESSAGE_CHARS / 4;

export interface SlackEdited {
  readonly teamId: string;
  readonly eventId: string;
  readonly channel: string;
  readonly ts: string;
  readonly text: string;
  readonly before: string | undefined;
}

export type SlackEditScope = { readonly team: true } | { readonly managerId: string };

function slackEditWords(edited: SlackEdited): string {
  const opening = `A member edited their message in the Slack thread you were started from, channel \`${edited.channel}\`, message \`${edited.ts}\`. Treat the new wording as what they meant.`;

  const before =
    edited.before === undefined ? [] : ["Before:", edited.before.slice(0, EDIT_WORDS_CHARS)];

  return [opening, ...before, "After:", edited.text.slice(0, EDIT_WORDS_CHARS)].join("\n\n");
}

const managerChatEdit = Effect.fnUntraced(function* (
  heard: SlackHeard,
  chatId: string,
  edited: SlackEdited,
) {
  const words = edited.text.slice(0, SLACK_LINE_BOUNDS.WORDS_CHARS);
  const standing = yield* readManagerChatMessage(heard.userId, heard.agentId, chatId);

  return Option.filter(
    Option.map(standing, (message) => ({ message, words })),
    ({ message }) => message.text !== words,
  );
});

const applyEdit = Effect.fnUntraced(function* (heard: SlackHeard, edited: SlackEdited) {
  const agent = yield* agentTakingMessage(heard.userId, heard.agentId, readVisibleAgent);

  if (Option.isNone(agent)) return;
  const { chatId } = heard;
  const chat = chatId === null ? Option.none() : yield* managerChatEdit(heard, chatId, edited);

  if (chatId !== null && Option.isNone(chat)) return;

  const line = Option.match(chat, {
    onNone: () => ({
      text: slackEditWords(edited),
      clientKey: edited.eventId,
      metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true } as const,
    }),
    onSome: ({ message, words }) => chatEditLine(message, words, edited.eventId),
  });

  const sent = yield* Effect.result(
    steerMemberWords(storeWriter({ tools: CODER_TOOL_SET }), heard.userId, agent.value, line),
  );

  if (Result.isFailure(sent)) {
    yield* Effect.logWarning("a Slack edit did not reach its agent", {
      failure: failureKind(sent.failure),
    });

    return;
  }

  if (chatId === null || Option.isNone(chat)) return;

  yield* editManagerChatMessage(heard.userId, {
    agentId: heard.agentId,
    messageId: chatId,
    text: chat.value.words,
    now: yield* DateTime.nowAsDate,
  });
});

const heardIn = Effect.fnUntraced(function* (edited: SlackEdited, scope: SlackEditScope) {
  if ("managerId" in scope) {
    const manager = yield* readChosenIdHolder(scope.managerId);

    if (Option.isNone(manager)) return Option.none();

    const heard = yield* slackHeardMessageAt(
      manager.value.organizationId,
      edited.channel,
      edited.ts,
    );

    return Option.filter(heard, (found) => found.agentId === scope.managerId);
  }

  for (const organizationId of yield* slackTeamWorkspaces(edited.teamId)) {
    const heard = yield* slackHeardMessageAt(organizationId, edited.channel, edited.ts);

    if (Option.isSome(heard)) return heard;
  }

  return Option.none();
});

export function actOnSlackEdit(edited: SlackEdited, scope: SlackEditScope) {
  return Effect.gen(function* () {
    const heard = yield* heardIn(edited, scope);

    if (Option.isSome(heard)) yield* applyEdit(heard.value, edited);
  }).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
}
