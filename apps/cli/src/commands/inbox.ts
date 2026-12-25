import { randomUUID } from "node:crypto";
import type { AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { CLI_DO_ANSWER, cliInboxAnswer } from "@repo/features/cli-inbox-answer";
import { cliRemindAt } from "@repo/features/cli-remind";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { readerZone } from "@repo/features/date-mention";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import {
  INBOX_ASK,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  type InboxOption,
  type InboxOptionMedia,
  type InboxReadAsk,
  knownAsk,
  knownOptionMedia,
  openAskOf,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { countWords, TERM } from "@repo/features/words";
import { Clock, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { agentArgument } from "../flags.js";
import { answer, CommandFailed, readInput } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";

const threadArgument = Argument.String("thread").pipe(
  Argument.withDescription("The thread's id, as inbox list prints it"),
);

interface ListedThread {
  readonly id: string;
  readonly title: string;
  readonly unread: boolean;
  readonly asking: boolean;
  readonly agentId: string;
  readonly agent: string;
  readonly taskId: string;
  readonly task: string;
  readonly updatedAt: number;
}

function threadsOf(
  read: AccountInboxAnswer,
  tasks: ReadonlyMap<string, string>,
): readonly ListedThread[] {
  return read.items
    .flatMap((entry) => {
      const { taskId } = entry;
      const task = taskId === null ? undefined : tasks.get(taskId);

      if (taskId === null || task === undefined) return [];

      return [
        {
          id: entry.id,
          title: entry.title,
          unread: entry.unread === true,
          asking: entry.asking !== false,
          agentId: entry.agentId,
          agent: entry.agentTitle ?? entry.agentModel,
          taskId,
          task,
          updatedAt: entry.updatedAt,
        },
      ];
    })
    .sort((one, other) => other.updatedAt - one.updatedAt);
}

const threadRead = Effect.fnUntraced(function* (thread: string) {
  const { hosted } = yield* session;
  const home = yield* askService(hosted.inbox.home, { id: thread });
  const { items } = yield* askService(hosted.inbox.agent, { id: home.agentId });
  const item = items.find((each) => each.id === thread);

  if (item === undefined) {
    return yield* new CommandFailed({ exit: CLI_EXIT.REFUSED, message: `No thread ${thread}.` });
  }

  return item;
});

function authorOf(message: InboxMessage): string {
  if (message.author === INBOX_MESSAGE_AUTHOR.AGENT) return "Agent";

  return message.member?.name ?? "Member";
}

const MEDIA_WORD = {
  PICTURE: "Picture",
  RECORDING: "Recording",
  SOUND_CLIP: "Sound clip",
  PAGE: "Page",
  LINK: "Link",
} as const;

function mediaLine(piece: InboxOptionMedia, at: number): string {
  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE: {
      const word = isVideoType(piece.mediaType)
        ? MEDIA_WORD.RECORDING
        : isAudioType(piece.mediaType)
          ? MEDIA_WORD.SOUND_CLIP
          : MEDIA_WORD.PICTURE;

      return `      ${word}: ${piece.caption ?? `${at + 1}`}`;
    }

    case INBOX_OPTION_MEDIA.PAGE:
    case INBOX_OPTION_MEDIA.AGENT_PAGE:
      return `      ${MEDIA_WORD.PAGE}: ${piece.title} (page ${piece.pageId})`;
    case INBOX_OPTION_MEDIA.LINK:
      return `      ${MEDIA_WORD.LINK}: ${piece.label === undefined ? "" : `${piece.label} `}${piece.url}`;
  }
}

function mediaLines(option: InboxOption): readonly string[] {
  return knownOptionMedia(option).map(mediaLine);
}

function askLines(read: InboxReadAsk, thread: string): readonly string[] {
  const ask = knownAsk(read);

  if (ask === undefined) return ["An ask this version cannot show. Update vespin."];

  switch (ask.type) {
    case INBOX_ASK.DECIDE: {
      const recommended = new Set(recommendedLabels(ask));

      return [
        `Decide${ask.multiple === true ? " (pick one or more)" : ""}:`,
        ...ask.options.flatMap((option) => [
          [
            `  - ${option.label}`,
            recommended.has(option.label) ? " (recommended)" : "",
            option.detail === undefined ? "" : `: ${option.detail}`,
          ].join(""),
          ...mediaLines(option),
        ]),
        `Answer: vespin inbox answer ${thread} "<option>"`,
      ];
    }

    case INBOX_ASK.DO:
      return [
        "To do:",
        ...ask.steps.map((step, index) => `  ${index + 1}. ${step}`),
        `Answer: vespin inbox answer ${thread} ${CLI_DO_ANSWER.DONE} (or ${CLI_DO_ANSWER.NOT_DONE})`,
      ];
    case INBOX_ASK.ANSWER:
      if (ask.fields === undefined) {
        return ["Answer in your own words:", `Answer: vespin inbox answer ${thread} "<words>"`];
      }

      return [
        "Fill in:",
        ...ask.fields.map((field) =>
          [
            `  - ${field.label} (${field.type}`,
            field.required === true ? ", required" : "",
            field.options === undefined ? "" : `: ${field.options.join(", ")}`,
            ")",
          ].join(""),
        ),
        `Answer: vespin inbox answer ${thread} -F values.json, with {"<field>": <value>, ...}`,
      ];
    case INBOX_ASK.SETUP:
      return [`Set up: ${ask.title}`, "Answer it on its card in the app."];
  }
}

function threadLines(item: InboxItem): readonly string[] {
  const asking = openAskOf(item.thread ?? []);

  return [
    `${item.title}  [${item.status}]`,
    "",
    ...(item.thread ?? []).flatMap((message) => [
      `${authorOf(message)} (${message.id}):`,
      ...message.text.split("\n").map((line) => `  ${line}`),
      "",
    ]),
    ...(asking === undefined ? [] : askLines(asking.ask, item.id)),
  ];
}

function clientKey(): string {
  return randomUUID();
}

function changedFirst(thread: string): CommandFailed {
  return new CommandFailed({
    exit: CLI_EXIT.REFUSED,
    message: `The thread changed before this reached it. Read it again with vespin inbox view ${thread}.`,
  });
}

function settled(item: InboxItem): CommandFailed {
  return new CommandFailed({ exit: CLI_EXIT.REFUSED, message: `The thread is ${item.status}.` });
}

function written(item: InboxItem, line: string) {
  return answer({ json: { item }, lines: [line], ids: [item.id] });
}

const listCommand = Command.make(
  "list",
  {
    unread: Flag.Boolean("unread").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only the threads you have not read"),
    ),
  },
  ({ unread }) =>
    Effect.gen(function* () {
      const { workspace } = yield* resolveWorkspace;
      const { hosted } = yield* session;
      const read = yield* askService(hosted.inbox.account, {});
      const { tasks: plans } = yield* askService(hosted.tasks.list, {});

      const tasks = new Map(
        plans
          .filter((task) => task.workspaceId === workspace.id)
          .map((task) => [task.id, task.name]),
      );

      const threads = threadsOf(read, tasks).filter((thread) => !unread || thread.unread);
      yield* answer({
        json: { workspace: { id: workspace.id, slug: workspace.slug }, threads },
        lines:
          threads.length === 0
            ? ["No open threads."]
            : threads.map(
                (thread) =>
                  `${thread.unread ? "●" : " "} ${thread.id}  ${thread.title}  (${thread.task})${thread.asking ? "  asks" : ""}`,
              ),
        ids: threads.map(({ id }) => id),
      });
    }),
).pipe(
  Command.withDescription("List the open threads of the workspace, unread marked ●"),
  Command.withExamples([
    { command: "vespin inbox list", description: "Every open thread" },
    { command: "vespin inbox list --unread -q", description: "The ids of the unread ones" },
  ]),
);

const viewCommand = Command.make("view", { thread: threadArgument }, ({ thread }) =>
  Effect.gen(function* () {
    const item = yield* threadRead(thread);
    const asking = openAskOf(item.thread ?? []);
    yield* answer({
      json: {
        item,
        openAsk: asking === undefined ? null : { message: asking.message.id, ...asking.ask },
      },
      lines: threadLines(item),
      ids: [item.id],
    });
  }),
).pipe(
  Command.withDescription("Show a thread: its messages and its open ask"),
  Command.withExamples([
    { command: "vespin inbox view <thread>", description: "Read a thread and what it asks" },
  ]),
);

const answerCommand = Command.make(
  "answer",
  {
    thread: threadArgument,
    words: Argument.String("answer").pipe(
      Argument.variadic(),
      Argument.withDescription(
        `A decide's option, ${CLI_DO_ANSWER.DONE} or ${CLI_DO_ANSWER.NOT_DONE} for a to-do, or your words`,
      ),
    ),
    input: Flag.String("input").pipe(
      Flag.withAlias("F"),
      Flag.optional,
      Flag.withDescription(
        "A form's values as a JSON object by field, or your words, from a file or - for stdin",
      ),
    ),
  },
  ({ thread, words, input }) =>
    Effect.gen(function* () {
      const item = yield* threadRead(thread);

      if (item.status !== INBOX_STATUS.OPEN) return yield* settled(item);
      const { hosted } = yield* session;
      const asking = openAskOf(item.thread ?? []);

      if (asking === undefined && words.length === 0 && Option.isNone(input)) {
        const nodded = yield* askService(
          hosted.inbox.answer,
          {
            params: { id: thread },
            body: {
              revision: item.revision,
              reply: INBOX_REPLY.ACKNOWLEDGED,
              clientKey: clientKey(),
            },
          },
          HOSTED_DEADLINE.STEER,
        );

        if (!nodded.taken) return yield* changedFirst(thread);

        return yield* written(nodded.item, "Acknowledged.");
      }

      const given = Option.isSome(input) ? yield* readInput(input.value) : undefined;
      const made = cliInboxAnswer(asking, { words, input: given });

      if ("refusal" in made) {
        return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: made.refusal });
      }

      const sent = yield* askService(
        hosted.inbox.message,
        {
          params: { id: thread },
          body: { text: made.text, answers: made.answers, clientKey: clientKey() },
        },
        HOSTED_DEADLINE.STEER,
      );

      yield* written(sent.item, "Answered.");
    }),
).pipe(
  Command.withDescription("Answer a thread's open ask, or acknowledge a thread that asks nothing"),
  Command.withExamples([
    { command: "vespin inbox answer <thread> Approve", description: "Pick a decide's option" },
    {
      command: `vespin inbox answer <thread> ${CLI_DO_ANSWER.DONE}`,
      description: "Mark a to-do done",
    },
    {
      command: `echo '{"Region":"us-east-1"}' | vespin inbox answer <thread> -F -`,
      description: "Fill in a form from stdin",
    },
  ]),
);

const replyCommand = Command.make(
  "reply",
  {
    thread: threadArgument,
    input: Flag.String("input").pipe(
      Flag.withAlias("F"),
      Flag.withDescription("The message, from a file or - for stdin"),
    ),
  },
  ({ thread, input }) =>
    Effect.gen(function* () {
      const text = (yield* readInput(input)).trim();

      if (text === "") {
        return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: "The message is empty." });
      }

      const { hosted } = yield* session;

      const sent = yield* askService(
        hosted.inbox.message,
        {
          params: { id: thread },
          body: { text, clientKey: clientKey() },
        },
        HOSTED_DEADLINE.STEER,
      );

      yield* written(sent.item, "Sent.");
    }),
).pipe(
  Command.withDescription("Write a message on a thread, which reaches its agent"),
  Command.withExamples([
    {
      command: 'echo "Use the staging database." | vespin inbox reply <thread> -F -',
      description: "Reply from stdin",
    },
  ]),
);

const closeCommand = Command.make(
  "close",
  {
    thread: threadArgument,
    input: Flag.String("input").pipe(
      Flag.withAlias("F"),
      Flag.optional,
      Flag.withDescription("A note saying why, from a file or - for stdin"),
    ),
  },
  ({ thread, input }) =>
    Effect.gen(function* () {
      const item = yield* threadRead(thread);

      if (item.status !== INBOX_STATUS.OPEN) return yield* settled(item);
      const note = Option.isSome(input) ? (yield* readInput(input.value)).trim() : "";
      const { hosted } = yield* session;

      const closed = yield* askService(
        hosted.inbox.close,
        {
          params: { id: thread },
          body: {
            revision: item.revision,
            clientKey: clientKey(),
            ...(note === "" ? undefined : { text: note }),
          },
        },
        HOSTED_DEADLINE.STEER,
      );

      if (!closed.taken) return yield* changedFirst(thread);
      yield* written(closed.item, "Closed.");
    }),
).pipe(
  Command.withDescription("Close a thread without answering it"),
  Command.withExamples([{ command: "vespin inbox close <thread>", description: "Close a thread" }]),
);

function readLine(unread: boolean): string {
  return unread ? "Marked unread." : "Marked read.";
}

const readCommand = Command.make("read", { thread: threadArgument }, ({ thread }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const marked = yield* askService(hosted.inbox.markItemRead, { id: thread });
    yield* answer({ json: marked, lines: [readLine(marked.unread)], ids: [marked.id] });
  }),
).pipe(
  Command.withDescription("Mark a thread read for you"),
  Command.withExamples([{ command: "vespin inbox read <thread>", description: "Mark it read" }]),
);

const unreadCommand = Command.make("unread", { thread: threadArgument }, ({ thread }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const marked = yield* askService(hosted.inbox.markItemUnread, { id: thread });
    yield* answer({ json: marked, lines: [readLine(marked.unread)], ids: [marked.id] });
  }),
).pipe(
  Command.withDescription("Mark a thread unread for you, until you read it again"),
  Command.withExamples([
    { command: "vespin inbox unread <thread>", description: "Mark it unread" },
  ]),
);

const readAllCommand = Command.make("read-all", {}, () =>
  Effect.gen(function* () {
    const { workspace } = yield* resolveWorkspace;
    const { hosted } = yield* session;
    const { marked } = yield* askService(hosted.inbox.markAllRead, { workspaceId: workspace.id });
    yield* answer({
      json: { workspace: { id: workspace.id, slug: workspace.slug }, marked },
      lines: [`Marked ${countWords(marked, TERM.THREAD)} read.`],
    });
  }),
).pipe(
  Command.withDescription("Mark every thread of the workspace read for you"),
  Command.withExamples([
    { command: "vespin inbox read-all", description: "Clear the workspace's unread marks" },
  ]),
);

const remindCommand = Command.make(
  "remind",
  {
    thread: threadArgument,
    when: Argument.String("when").pipe(
      Argument.variadic(),
      Argument.withDescription(
        "When it comes back, such as tomorrow, fri 3pm, or nov 12 9:30am; a day alone at 9 AM",
      ),
    ),
    clear: Flag.Boolean("clear").pipe(
      Flag.withDefault(false),
      Flag.withDescription("End the reminder instead"),
    ),
  },
  ({ thread, when, clear }) =>
    Effect.gen(function* () {
      if (clear === when.length > 0) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "Name when it comes back, or --clear to end its reminder.",
        });
      }

      const now = yield* Clock.currentTimeMillis;
      const remind = clear ? { at: null } : cliRemindAt(when.join(" "), now, readerZone());

      if ("refusal" in remind) {
        return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: remind.refusal });
      }

      const { hosted } = yield* session;

      const marked = yield* askService(hosted.inbox.remindItem, {
        params: { id: thread },
        body: { until: remind.at },
      });

      const line =
        remind.at === null
          ? "Reminder ended."
          : `Out of your inbox until ${new Date(remind.at).toLocaleString()}.`;

      yield* answer({
        json: { ...marked, remindAt: remind.at },
        lines: [line],
        ids: [marked.id],
      });
    }),
).pipe(
  Command.withAlias("snooze"),
  Command.withDescription("Keep a thread out of your inbox until a time, then bring it back"),
  Command.withExamples([
    { command: "vespin inbox remind <thread> tomorrow", description: "Back tomorrow at 9 AM" },
    { command: "vespin inbox snooze <thread> fri 3pm", description: "Back Friday at 3 PM" },
    { command: "vespin inbox remind <thread> --clear", description: "End its reminder" },
  ]),
);

const startCommand = Command.make(
  "start",
  {
    agent: agentArgument,
    title: Flag.String("title").pipe(
      Flag.withAlias("t"),
      Flag.optional,
      Flag.withDescription("The thread's subject; titled from the message where none is named"),
    ),
    input: Flag.String("input").pipe(
      Flag.withAlias("F"),
      Flag.withDescription("The first message, from a file or - for stdin"),
    ),
  },
  ({ agent, title, input }) =>
    Effect.gen(function* () {
      const text = (yield* readInput(input)).trim();

      if (text === "") {
        return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: "The message is empty." });
      }

      const { hosted } = yield* session;
      const subject = Option.getOrUndefined(title)?.trim();

      const sent = yield* askService(
        hosted.inbox.start,
        {
          agentId: agent,
          text,
          clientKey: clientKey(),
          ...(subject === undefined || subject === "" ? undefined : { title: subject }),
        },
        HOSTED_DEADLINE.STEER,
      );

      yield* written(sent.item, `Started ${sent.item.id}.`);
    }),
).pipe(
  Command.withDescription("Start a thread with an agent, which reaches it as a message"),
  Command.withExamples([
    {
      command:
        'echo "Can you check the flaky test?" | vespin inbox start <agent> -t "Flaky test" -F -',
      description: "Start a thread from stdin",
    },
  ]),
);

export const inboxCommand = Command.make("inbox").pipe(
  Command.withDescription("Read and answer the threads agents posted for you"),
  Command.withSubcommands([
    listCommand,
    viewCommand,
    answerCommand,
    replyCommand,
    closeCommand,
    readCommand,
    unreadCommand,
    readAllCommand,
    remindCommand,
    startCommand,
  ]),
  Command.withExamples([
    { command: "vespin inbox list --unread", description: "The threads you have not read" },
  ]),
);
