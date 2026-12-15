import { HOSTED_API_ERROR } from "@repo/features";
import { CLI_EXIT } from "@repo/features/cli-exit";
import {
  MANAGER_CHAT_READING_BOUNDS,
  type ManagerChatReadingMessage,
  managerChatReadingQueryOf,
} from "@repo/features/manager-chat-reading-wire";
import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { agentArgument } from "../flags.js";
import { answer, CommandFailed } from "../output.js";
import { askService, session } from "../session.js";

const CHAT_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.NOT_FOUND]:
    "No Manager you can see has that id, or its chat holds no message of that --thread id.",
  [HOSTED_API_ERROR.INVALID_REQUEST]: `--cursor is a nextCursor a read printed, and --limit runs 1 to ${MANAGER_CHAT_READING_BOUNDS.MAX_LIMIT}.`,
};

const C0_END = 0x20;
const DEL = 0x7f;
const C1_END = 0xa0;
const TAB = 0x09;

function isTerminalControl(point: number): boolean {
  return (point < C0_END && point !== TAB) || (point >= DEL && point < C1_END);
}

export function terminalSafe(text: string): string {
  return Array.from(text, (character) => {
    const point = character.codePointAt(0) ?? 0;

    return isTerminalControl(point) ? `\\u{${point.toString(16)}}` : character;
  }).join("");
}

function askWords(ask: NonNullable<ManagerChatReadingMessage["ask"]>): string {
  if (!ask.open) {
    return ask.answeredBy === undefined
      ? "asked"
      : `asked, answered by ${terminalSafe(ask.answeredBy)}`;
  }

  if (ask.waitsOnYou === false) {
    return ask.waitsOn === undefined ? "asks a teammate" : `asks ${terminalSafe(ask.waitsOn)}`;
  }

  return "asks you";
}

function messageLines(message: ManagerChatReadingMessage): string[] {
  const replies =
    message.replyCount === undefined || message.replyCount === 0
      ? ""
      : ` · ${message.replyCount} ${message.replyCount === 1 ? "reply" : "replies"}`;

  const ask =
    message.ask === undefined ? "" : ` · ${askWords(message.ask)} (thread ${message.ask.threadId})`;

  const answer = message.answer ?? message.ask?.answer;

  return [
    `${terminalSafe(message.id)} · ${terminalSafe(message.from)} · ${message.at}${replies}${ask}`,
    ...message.text.split("\n").map((line) => `  ${terminalSafe(line)}`),
    ...(answer === undefined ? [] : [`  ↳ ${terminalSafe(answer)}`]),
    "",
  ];
}

export const chatCommand = Command.make(
  "chat",
  {
    agent: agentArgument,
    thread: Flag.String("thread").pipe(
      Flag.optional,
      Flag.withDescription(
        "Read one thread, by the id of any of its messages: its root, then its replies",
      ),
    ),
    cursor: Flag.String("cursor").pipe(
      Flag.optional,
      Flag.withDescription("The nextCursor a previous read printed, for the page before it"),
    ),
    limit: Flag.Int("limit").pipe(
      Flag.optional,
      Flag.withDescription(
        `How many messages, 1 to ${MANAGER_CHAT_READING_BOUNDS.MAX_LIMIT}; ${MANAGER_CHAT_READING_BOUNDS.DEFAULT_LIMIT} by default`,
      ),
    ),
  },
  ({ agent: id, thread, cursor, limit }) =>
    Effect.gen(function* () {
      const asked = {
        ...Option.match(thread, { onNone: () => ({}), onSome: (threadRoot) => ({ threadRoot }) }),
        ...Option.match(cursor, { onNone: () => ({}), onSome: (at) => ({ cursor: at }) }),
        ...Option.match(limit, { onNone: () => ({}), onSome: (count) => ({ limit: count }) }),
      };

      if (
        asked.limit !== undefined &&
        (asked.limit < 1 || asked.limit > MANAGER_CHAT_READING_BOUNDS.MAX_LIMIT)
      ) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: CHAT_REFUSAL_WORDS[HOSTED_API_ERROR.INVALID_REQUEST],
        });
      }

      const { hosted } = yield* session;

      const read = yield* askService(
        hosted.messages.chatRead,
        { id, ...managerChatReadingQueryOf(asked) },
        undefined,
        CHAT_REFUSAL_WORDS,
      );

      yield* answer({
        json: read,
        lines: [
          ...(read.root === undefined
            ? []
            : [...messageLines(read.root), "Replies, newest first:", ""]),
          ...(read.messages.length === 0 ? ["No messages."] : read.messages.flatMap(messageLines)),
          ...(read.nextCursor === undefined ? [] : [`Older: --cursor ${read.nextCursor}`]),
        ],
        ids: [
          ...(read.root === undefined ? [] : [read.root.id]),
          ...read.messages.map((message) => message.id),
        ],
      });
    }),
).pipe(
  Command.withDescription(
    "Read a Manager's chat, the newest first, or one of its threads with --thread; a message that asks you names its Inbox thread, which `vespin inbox answer` answers",
  ),
  Command.withExamples([
    { command: "vespin agent chat <id>", description: "The Manager's latest messages" },
    { command: "vespin agent chat <id> --thread <messageId>", description: "One thread" },
  ]),
);
