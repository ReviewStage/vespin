import { CLI_EXIT } from "@repo/features/cli-exit";
import { cliRemindAt } from "@repo/features/cli-remind";
import { readerZone } from "@repo/features/date-mention";
import {
  LATER_FILTER,
  type LaterFilter,
  laterFilterOf,
  laterList,
  laterShown,
} from "@repo/features/later-model";
import { LATER_SUBJECT, type LaterRow, type LaterSubject } from "@repo/features/later-wire";
import { Clock, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, CommandFailed } from "../output.js";
import { askService, session } from "../session.js";

const STANDING_WORD = {
  [LATER_FILTER.OVERDUE]: "Overdue",
  [LATER_FILTER.UPCOMING]: "Due",
  [LATER_FILTER.NO_REMINDER]: "Saved",
  [LATER_FILTER.COMPLETED]: "Completed",
} as const satisfies Record<LaterFilter, string>;

const messageArgument = Argument.String("message").pipe(
  Argument.withDescription("The message's id, as inbox view prints it"),
);

const itemArgument = Argument.String("item").pipe(
  Argument.withDescription("The Later item's id, as later list prints it"),
);

const placeFlags = {
  thread: Flag.String("thread").pipe(
    Flag.optional,
    Flag.withDescription("The inbox thread the message is in"),
  ),
  agent: Flag.String("agent").pipe(
    Flag.optional,
    Flag.withDescription("The Manager whose chat holds the message"),
  ),
};

const subjectOf = Effect.fnUntraced(function* (
  message: string,
  thread: Option.Option<string>,
  agent: Option.Option<string>,
) {
  if (Option.isSome(thread) && Option.isNone(agent)) {
    return { kind: LATER_SUBJECT.MESSAGE, itemId: thread.value, messageId: message } as const;
  }

  if (Option.isSome(agent) && Option.isNone(thread)) {
    return { kind: LATER_SUBJECT.MESSAGE, agentId: agent.value, chatId: message } as const;
  }

  return yield* new CommandFailed({
    exit: CLI_EXIT.USAGE,
    message: "Name the message's --thread, or its Manager's --agent, and not both.",
  });
});

function isOf(subject: LaterSubject) {
  return (row: LaterRow): boolean => {
    if (row.subject.kind !== LATER_SUBJECT.MESSAGE) return false;

    return "chatId" in subject
      ? row.subject.agentId === subject.agentId && row.subject.chatId === subject.chatId
      : row.subject.itemId === subject.itemId && row.subject.messageId === subject.messageId;
  };
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? "";
}

function itemLine(row: LaterRow, now: number): string {
  const standing = laterFilterOf(row, now);
  const due = row.remindAt === null ? "" : ` ${new Date(row.remindAt).toLocaleString()}`;
  const head = `${row.id}  ${STANDING_WORD[standing]}${due}`;

  if (row.subject.kind !== LATER_SUBJECT.MESSAGE)
    return `${head}  (an item this version cannot show)`;
  const { title, authorName, preview } = row.subject;

  return `${head}  ${title ?? ""}  ${authorName ?? ""}: ${firstLine(preview)}`;
}

const laterRows = Effect.gen(function* () {
  const { hosted } = yield* session;
  const { items } = yield* askService(hosted.later.list, undefined);

  return items;
});

const writtenItem = Effect.fnUntraced(function* (item: LaterRow, line: string) {
  const now = yield* Clock.currentTimeMillis;
  yield* answer({ json: { item }, lines: [line, itemLine(item, now)], ids: [item.id] });
});

const listCommand = Command.make(
  "list",
  {
    filter: Flag.Literals("filter", Object.values(LATER_FILTER)).pipe(
      Flag.optional,
      Flag.withDescription("Only the items that stand so; every item not completed where none"),
    ),
  },
  ({ filter }) =>
    Effect.gen(function* () {
      const rows = yield* laterRows;
      const now = yield* Clock.currentTimeMillis;
      const items = laterShown(rows, Option.getOrUndefined(filter), now);
      const { counts } = laterList(rows, LATER_FILTER.OVERDUE, now);

      yield* answer({
        json: { items, counts },
        lines: items.length === 0 ? ["Nothing in Later."] : items.map((row) => itemLine(row, now)),
        ids: items.map(({ id }) => id),
      });
    }),
).pipe(
  Command.withDescription("List the messages you saved or set a reminder on, overdue first"),
  Command.withExamples([
    { command: "vespin later list", description: "Everything not completed" },
    { command: "vespin later list --filter overdue -q", description: "The ids of the due ones" },
  ]),
);

const remindCommand = Command.make(
  "remind",
  {
    message: messageArgument,
    when: Argument.String("when").pipe(
      Argument.variadic(),
      Argument.withDescription(
        "When it comes due, such as tomorrow, fri 3pm, or nov 12 9:30am; a day alone at 9 AM",
      ),
    ),
    ...placeFlags,
    clear: Flag.Boolean("clear").pipe(
      Flag.withDefault(false),
      Flag.withDescription("End the reminder instead, keeping the message saved"),
    ),
  },
  ({ message, when, thread, agent, clear }) =>
    Effect.gen(function* () {
      if (clear === when.length > 0) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "Name when it comes due, or --clear to end its reminder.",
        });
      }

      const subject = yield* subjectOf(message, thread, agent);
      const now = yield* Clock.currentTimeMillis;
      const remind = clear ? { at: null } : cliRemindAt(when.join(" "), now, readerZone());

      if ("refusal" in remind) {
        return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: remind.refusal });
      }

      const { hosted } = yield* session;
      const standing = remind.at === null ? (yield* laterRows).find(isOf(subject)) : undefined;

      const written =
        standing === undefined
          ? yield* askService(hosted.later.put, { subject, remindAt: remind.at })
          : yield* askService(hosted.later.change, {
              params: { id: standing.id },
              body: { remindAt: null },
            });

      yield* writtenItem(
        written.item,
        remind.at === null
          ? "Reminder ended."
          : `Reminder set for ${new Date(remind.at).toLocaleString()}.`,
      );
    }),
).pipe(
  Command.withDescription("Set a reminder on a message, which stays overdue until you complete it"),
  Command.withExamples([
    {
      command: "vespin later remind <message> --thread <thread> tomorrow",
      description: "Due tomorrow at 9 AM",
    },
    {
      command: "vespin later remind <message> --agent <manager> fri 3pm",
      description: "A Manager's chat message, due Friday at 3 PM",
    },
    {
      command: "vespin later remind <message> --thread <thread> --clear",
      description: "End its reminder",
    },
  ]),
);

const saveCommand = Command.make(
  "save",
  { message: messageArgument, ...placeFlags },
  ({ message, thread, agent }) =>
    Effect.gen(function* () {
      const subject = yield* subjectOf(message, thread, agent);
      const standing = (yield* laterRows).find(isOf(subject));

      if (standing !== undefined) return yield* writtenItem(standing, "Already in Later.");
      const { hosted } = yield* session;
      const put = yield* askService(hosted.later.put, { subject, remindAt: null });

      yield* writtenItem(put.item, "Saved for later.");
    }),
).pipe(
  Command.withDescription("Save a message for later, with no reminder"),
  Command.withExamples([
    { command: "vespin later save <message> --thread <thread>", description: "Save it" },
  ]),
);

const doneCommand = Command.make(
  "done",
  {
    item: itemArgument,
    undo: Flag.Boolean("undo").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Move it back from completed instead"),
    ),
  },
  ({ item, undo }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;

      const changed = yield* askService(hosted.later.change, {
        params: { id: item },
        body: { completed: !undo },
      });

      yield* writtenItem(changed.item, undo ? "Moved back." : "Completed.");
    }),
).pipe(
  Command.withDescription("Mark a Later item complete"),
  Command.withExamples([
    { command: "vespin later done <item>", description: "Complete it" },
    { command: "vespin later done <item> --undo", description: "Move it back" },
  ]),
);

const removeCommand = Command.make("remove", { item: itemArgument }, ({ item }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const removed = yield* askService(hosted.later.remove, { id: item });

    yield* answer({ json: removed, lines: ["Removed from Later."], ids: [removed.id] });
  }),
).pipe(
  Command.withDescription("Take an item out of Later, its reminder with it"),
  Command.withExamples([{ command: "vespin later remove <item>", description: "Remove it" }]),
);

export const laterCommand = Command.make("later").pipe(
  Command.withDescription("The messages you saved for later or set a reminder on"),
  Command.withSubcommands([listCommand, remindCommand, saveCommand, doneCommand, removeCommand]),
  Command.withExamples([
    { command: "vespin later list --filter overdue", description: "What has come due" },
  ]),
);
