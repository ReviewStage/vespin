import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readAgentHeaderOfConversation } from "@repo/database/models/agent-store";
import { MACHINE_LISTENER_FRESH_MS } from "@repo/database/models/device-store";
import {
  claimMachineCommand,
  claimMachineCommands,
  machineCommandResult,
  machineCommandsWaiting,
  macListeningSince,
  markMachineListening,
  queueMachineCommand,
  withdrawMachineCommand,
} from "@repo/database/models/machine-command-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type ComputerPermission,
  MACHINE_COMMAND_BOUNDS,
  MACHINE_COMMAND_KIND,
  MACHINE_REFUSAL,
  type MacComputerAction,
  type MacComputerResult,
  type MachineCommand,
  type MachineCommandKind,
  type MachineCommandResult,
  type MachineRefusal,
  type MachineUnreached,
  type MacShellResult,
  machineAskSeconds,
  machineCommandSchema,
} from "@repo/features/machine-command-wire";
import { MACHINE_REFUSAL_NEXT } from "@repo/features/machine-refusal-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EXCESS_KEYS, type UnparsedWireValue } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Clock, Duration, Effect, Option, Result, Schema } from "effect";
import { heldUntil } from "../http/held-read.js";
import { logStoreFailure } from "../http/store-failure.js";
import { readMachineRecording } from "../storage/machine-recordings.js";
import { COMMAND_DESCRIPTION } from "./command-description.js";
import {
  MACHINE_ROUTE,
  type MachinePerson,
  type MachineRoute,
  type RoutedMachine,
  routeOf,
} from "./machine-routing.js";
import { heardSlackTeammateOrUnread, SLACK_TEAMMATE } from "./slack-teammate-turn.js";

const MACHINE_LISTENER_FRESH = Duration.millis(MACHINE_LISTENER_FRESH_MS);

const MACHINE_COMMAND_SERVICE = {
  HOLD: Duration.seconds(20),
  POLL: Duration.millis(500),
  LISTENER_FRESH: MACHINE_LISTENER_FRESH,
  CLAIM_WINDOW: Duration.seconds(60),
  ANSWER_GRACE: Duration.seconds(65),
} as const;

export const MACHINE_COMMAND_STATUS = {
  RAN: "ran",
  NOT_RUN: "not-run",
} as const;

const MACHINE_COMMAND_REFUSAL = {
  NO_MAC:
    `Not run: ${PRODUCT_NAME} is not running on the developer's Mac, or they switched off ` +
    `Settings › Let agents run commands on this Mac. ${MACHINE_REFUSAL_NEXT.LATER}`,
  NO_ANSWER:
    "No answer: the developer's Mac did not say what the command did in time. " +
    MACHINE_REFUSAL_NEXT.SHELL_UNHEARD,
  UNAVAILABLE: "Not run: the command could not be queued. The call may be made again.",
  UNREADABLE:
    "Not run: `command` must be one non-empty shell command of at most " +
    `${MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS} characters, and \`timeout_seconds\` a whole ` +
    `number from 1 to ${MACHINE_COMMAND_BOUNDS.MAX_TIMEOUT_SECONDS}.`,
  NO_COMPUTER:
    `Not run: ${PRODUCT_NAME} is not running on the developer's Mac, or that Mac cannot use ` +
    `apps for agents; updating it there may let it. ${MACHINE_REFUSAL_NEXT.LATER}`,
  COMPUTER_NO_ANSWER:
    "No answer: the developer's Mac did not say what the action did in time. " +
    MACHINE_REFUSAL_NEXT.ACTION_UNHEARD,
  COMPUTER_UNREADABLE:
    "Not run: the action does not read; name the app, and only the fields its action takes.",
} as const;

function commandTooLong(length: number): string {
  return (
    `Not run: \`command\` is ${length} characters, and one call takes at most ` +
    `${MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS}. Split it over several calls.`
  );
}

export const SLACK_TEAMMATE_MACHINE_REFUSAL = {
  [SLACK_TEAMMATE.NO_ACCOUNT]:
    "Not run: someone with no account in this workspace wrote on this turn from Slack, and " +
    "their words never reach a member's Mac. Ask the Manager's owner to run it on a turn of their own.",
  [SLACK_TEAMMATE.COLLEAGUE]:
    "Not run: a colleague of your owner wrote on this turn from Slack, and " +
    "their words never reach a member's Mac. Ask your owner to run it on a turn of their own.",
} as const;

type AgentCommandKind = MachineCommandAsk["kind"];

const MACHINE_COMMAND_KIND_REFUSAL = {
  [MACHINE_COMMAND_KIND.SHELL]: {
    NO_MAC: MACHINE_COMMAND_REFUSAL.NO_MAC,
    UNREADABLE: MACHINE_COMMAND_REFUSAL.UNREADABLE,
    NO_ANSWER: MACHINE_COMMAND_REFUSAL.NO_ANSWER,
  },
  [MACHINE_COMMAND_KIND.COMPUTER]: {
    NO_MAC: MACHINE_COMMAND_REFUSAL.NO_COMPUTER,
    UNREADABLE: MACHINE_COMMAND_REFUSAL.COMPUTER_UNREADABLE,
    NO_ANSWER: MACHINE_COMMAND_REFUSAL.COMPUTER_NO_ANSWER,
  },
} as const satisfies Record<
  AgentCommandKind,
  { readonly NO_MAC: string; readonly UNREADABLE: string; readonly NO_ANSWER: string }
>;

export type MachineCommandAnswer = (
  | ({ readonly status: typeof MACHINE_COMMAND_STATUS.RAN } & MacShellResult)
  | ({ readonly status: typeof MACHINE_COMMAND_STATUS.RAN } & MacComputerResult)
  | {
      readonly status: typeof MACHINE_COMMAND_STATUS.NOT_RUN;
      readonly reason: string;
      readonly missingPermissions?: readonly ComputerPermission[];
      readonly outcome?: MachineRefusal;
      readonly why?: MachineUnreached;
      readonly others?: readonly RoutedMachine[];
      readonly owner?: MachinePerson;
    }
) & {
  readonly machine?: RoutedMachine;
};

export type MachineCommandAsk =
  | {
      readonly kind: typeof MACHINE_COMMAND_KIND.SHELL;
      readonly command: string;
      readonly agentId?: string;
      readonly timeoutSeconds?: number;
    }
  | {
      readonly kind: typeof MACHINE_COMMAND_KIND.COMPUTER;
      readonly conversationId: string;
      readonly agentId?: string;
      readonly action: MacComputerAction;
      readonly timeoutSeconds?: number;
    };

const readMachineCommand = readEither(machineCommandSchema);

export const MACHINE_INPUT = describeWire(
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  "The machine to run on, by its id or its name, where the conversation asks for one other " +
    "than where your calls go by default: this agent's machine a member picked in its composer, " +
    "else the Mac you run on, else the default Mac of your task's assignee. list_machines " +
    "lists those you may use, and a call refused for its machine lists the ones that can take " +
    "it. Leave it out for the default.",
);

const RUN_ON_MAC_INPUT = Schema.Struct({
  command: describeWire(
    Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS),
    ),
    "One shell command, run in the developer's login shell from their home folder on their Mac, " +
      'such as "git -C ~/code/app status", "ls ~/code", or "node --version". At most ' +
      `${MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS} characters.`,
  ),
  description: COMMAND_DESCRIPTION,
  machine: Schema.optionalKey(MACHINE_INPUT),
  timeout_seconds: Schema.optionalKey(
    describeWire(
      Schema.Int.check(
        Schema.isBetween({ minimum: 1, maximum: MACHINE_COMMAND_BOUNDS.MAX_TIMEOUT_SECONDS }),
      ),
      `Seconds before the command is killed; ${MACHINE_COMMAND_BOUNDS.DEFAULT_TIMEOUT_SECONDS} when ` +
        `left out, at most ${MACHINE_COMMAND_BOUNDS.MAX_TIMEOUT_SECONDS}. Ask for longer only for a ` +
        "command that needs it, such as a test suite or a build.",
    ),
  ),
});

const readInput = readEither(RUN_ON_MAC_INPUT);

const readLongCommand = readEither(
  Schema.Struct({
    command: Schema.String.check(Schema.isMinLength(MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS + 1)),
  }),
  { excess: EXCESS_KEYS.DROP },
);

function unreadableInput(input: UnparsedWireValue): string {
  return Result.match(readLongCommand(input), {
    onFailure: () => MACHINE_COMMAND_REFUSAL.UNREADABLE,
    onSuccess: ({ command }) => commandTooLong(command.length),
  });
}

export const RUN_ON_MAC_TOOL = {
  name: AGENT_TOOL.RUN_ON_MAC,
  description:
    "Run one shell command on the developer's own Mac, the Mac of your task's assignee or, on a " +
    "task assigned to no one or to a member who left, of the member who started " +
    "you, in their login shell from their home " +
    "folder, and read what it printed. It runs on this agent's machine a member picked in its " +
    "composer, else the Mac you run on, else that default Mac. Name another in " +
    "`machine`, by the id or name list_machines gives it. The developer's Mac may ask them first, and they may " +
    "decline, which answers `not-run`. It reaches whatever their account on the Mac reaches. Never walk the whole home folder, as " +
    "`find ~`, `du ~`, or `grep -r ~` do, which makes macOS ask the developer for their Music, " +
    "Photos, Desktop, and Documents; find a checkout with Spotlight, such as " +
    "`mdfind -name <folder>`, or ask the developer where it is. Use it for what only the Mac has; " +
    "read the task's repository where you have it. Nothing reads stdin, so a command that asks for input fails. Answers the exit " +
    `code, stdout, and stderr, each cut to ${MACHINE_COMMAND_BOUNDS.MAX_OUTPUT_CHARS} characters.`,
  inputSchema: RUN_ON_MAC_INPUT,
} as const;

export function machineCommandNotRun(reason: string): MachineCommandAnswer {
  return { status: MACHINE_COMMAND_STATUS.NOT_RUN, reason };
}

function macListening(userId: string): TaskStoreEffect<boolean> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    macListeningSince(
      userId,
      new Date(now - Duration.toMillis(MACHINE_COMMAND_SERVICE.LISTENER_FRESH)),
    ),
  );
}

function answered(result: MachineCommandResult): MachineCommandAnswer {
  if ("appIcon" in result) return machineCommandNotRun(MACHINE_COMMAND_REFUSAL.UNAVAILABLE);

  if ("refused" in result) {
    const { refused, missingPermissions, outcome } = result;

    return {
      status: MACHINE_COMMAND_STATUS.NOT_RUN,
      reason: refused,
      ...(missingPermissions === undefined ? undefined : { missingPermissions }),
      ...(outcome === undefined ? undefined : { outcome }),
    };
  }

  return { status: MACHINE_COMMAND_STATUS.RAN, ...result };
}

function commandTopics(userId: string): readonly SyncTopic[] {
  return [[TOPIC.ACCOUNT, userId]];
}

function awaitedResult(
  userId: string,
  queued: MachineCommand,
): TaskStoreEffect<Option.Option<MachineCommandResult>> {
  const deadline = Duration.sum(
    Duration.seconds(queued.timeoutSeconds + machineAskSeconds(queued.timeoutSeconds)),
    MACHINE_COMMAND_SERVICE.ANSWER_GRACE,
  );

  return Effect.map(
    heldUntil(
      machineCommandResult(userId, queued.id),
      Option.isSome,
      commandTopics(userId),
      MACHINE_COMMAND_SERVICE.POLL,
      deadline,
    ),
    (held) => Option.flatMap(held, ({ read }) => read),
  );
}

export function askMacWithin(
  userId: string,
  command: MachineCommand,
  wait: Duration.Duration,
): Effect.Effect<Option.Option<MachineCommandResult>, never, DatabaseServices> {
  const run = Effect.gen(function* () {
    if (!(yield* macListening(userId))) return Option.none();

    return yield* Effect.gen(function* () {
      if (!(yield* queueMachineCommand(userId, command))) return Option.none();

      const held = yield* heldUntil(
        machineCommandResult(userId, command.id),
        Option.isSome,
        commandTopics(userId),
        MACHINE_COMMAND_SERVICE.POLL,
        wait,
      );

      return Option.flatMap(held, ({ read }) => read);
    }).pipe(
      Effect.ensuring(
        withdrawMachineCommand(userId, command.id).pipe(
          Effect.tapError(logStoreFailure),
          Effect.ignore,
        ),
      ),
    );
  });

  return Effect.catch(Effect.tapError(run, logStoreFailure), () => Effect.succeed(Option.none()));
}

export interface MachineCommandHeard {
  readonly answer: MachineCommandAnswer;
  readonly recording?: Uint8Array;
}

function isRecorded(result: MachineCommandResult): boolean {
  return "computer" in result && "recorded" in result.computer;
}

function askMacHeard(
  userId: string,
  ask: MachineCommandAsk,
  deviceId: string,
): Effect.Effect<MachineCommandHeard, never, DatabaseServices> {
  const refusal = MACHINE_COMMAND_KIND_REFUSAL[ask.kind];

  const notRun = (reason: string): MachineCommandHeard => ({
    answer: machineCommandNotRun(reason),
  });

  const { agentId, ...wire } = ask;

  const asked = readMachineCommand({
    ...(ask.kind === MACHINE_COMMAND_KIND.COMPUTER ? ask : wire),
    id: randomUUID(),
    timeoutSeconds: ask.timeoutSeconds ?? MACHINE_COMMAND_BOUNDS.DEFAULT_TIMEOUT_SECONDS,
  });

  if (Result.isFailure(asked)) return Effect.succeed(notRun(refusal.UNREADABLE));
  const queued = asked.success;

  const run = Effect.gen(function* () {
    const heard = yield* Effect.gen(function* () {
      if (!(yield* queueMachineCommand(userId, queued, deviceId, agentId))) return undefined;
      const result = yield* awaitedResult(userId, queued);

      if (Option.isSome(result) && isRecorded(result.value)) {
        const recording = yield* readMachineRecording(userId, queued.id).pipe(
          Effect.catchTag("BlobStoreFailure", (failure) =>
            Effect.as(logStoreFailure(failure), Option.none<Uint8Array>()),
          ),
        );

        return Option.some({ result: result.value, recording: Option.getOrUndefined(recording) });
      }

      return Option.map(result, (each) => ({ result: each, recording: undefined }));
    }).pipe(
      Effect.ensuring(
        withdrawMachineCommand(userId, queued.id).pipe(
          Effect.tapError(logStoreFailure),
          Effect.ignore,
        ),
      ),
    );

    if (heard === undefined) return notRun(MACHINE_COMMAND_REFUSAL.UNAVAILABLE);

    if (Option.isNone(heard)) {
      return {
        answer: {
          ...machineCommandNotRun(refusal.NO_ANSWER),
          outcome: MACHINE_REFUSAL.NO_ANSWER,
        },
      };
    }

    const { result, recording } = heard.value;
    const answer = answered(result);

    return recording === undefined ? { answer } : { answer, recording };
  });

  return Effect.catch(Effect.tapError(run, logStoreFailure), () =>
    Effect.succeed(notRun(MACHINE_COMMAND_REFUSAL.UNAVAILABLE)),
  );
}

export function routedCall(
  target: ConversationTarget,
  kind: AgentCommandKind,
  machine: string | undefined,
): TaskStoreEffect<MachineRoute> {
  return routeOf(target, {
    kind,
    machine,
    noMachine: MACHINE_COMMAND_KIND_REFUSAL[kind].NO_MAC,
  });
}

export function askMachine(
  route: MachineRoute,
  ask: MachineCommandAsk,
): Effect.Effect<MachineCommandHeard, never, DatabaseServices> {
  if (route.kind === MACHINE_ROUTE.REFUSED) {
    const { reason, why, others, owner } = route;

    const refused: MachineCommandAnswer = {
      status: MACHINE_COMMAND_STATUS.NOT_RUN,
      reason,
      why,
      others,
      ...(owner === undefined ? undefined : { owner }),
    };

    return Effect.succeed({
      answer: route.machine === undefined ? refused : { ...refused, machine: route.machine },
    });
  }

  const { machine } = route;

  return Effect.map(askMacHeard(machine.owner.userId, ask, machine.id), (heard) => ({
    ...heard,
    answer: { ...heard.answer, machine },
  }));
}

export function runOnMacTool(
  target: ConversationTarget,
  input: UnparsedWireValue,
): Effect.Effect<MachineCommandAnswer, never, DatabaseServices> {
  const read = readInput(input);

  if (Result.isFailure(read)) return Effect.succeed(machineCommandNotRun(unreadableInput(input)));
  const { command, timeout_seconds, machine } = read.success;
  const kind = MACHINE_COMMAND_KIND.SHELL;

  const ask: MachineCommandAsk =
    timeout_seconds === undefined
      ? { kind, command }
      : { kind, command, timeoutSeconds: timeout_seconds };

  return Effect.gen(function* () {
    const teammate = yield* heardSlackTeammateOrUnread(target);

    if (teammate !== undefined) {
      return machineCommandNotRun(SLACK_TEAMMATE_MACHINE_REFUSAL[teammate]);
    }

    const route = yield* Effect.result(
      Effect.tapError(routedCall(target, kind, machine), logStoreFailure),
    );

    if (Result.isFailure(route)) return machineCommandNotRun(MACHINE_COMMAND_REFUSAL.UNAVAILABLE);

    const agent = yield* Effect.option(
      readAgentHeaderOfConversation(target.userId, target.conversationId).pipe(
        Effect.tapError(logStoreFailure),
      ),
    );

    const agentId = Option.getOrUndefined(Option.flatten(agent))?.id;

    return (yield* askMachine(route.success, agentId === undefined ? ask : { ...ask, agentId }))
      .answer;
  });
}

export function claimedMachineCommand(
  db: MemberDatabase,
  id: string,
  deviceId?: string,
): TaskStoreEffect<Option.Option<MachineCommand>> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    claimMachineCommand(
      db,
      id,
      new Date(now - Duration.toMillis(MACHINE_COMMAND_SERVICE.CLAIM_WINDOW)),
      Object.values(MACHINE_COMMAND_KIND),
      deviceId,
    ),
  );
}

export function machineCommandsFor(
  db: MemberDatabase,
  kinds: readonly MachineCommandKind[],
): TaskStoreEffect<readonly MachineCommand[]> {
  const queuedSince = Effect.map(
    Clock.currentTimeMillis,
    (now) => new Date(now - Duration.toMillis(MACHINE_COMMAND_SERVICE.CLAIM_WINDOW)),
  );

  return markMachineListening(db).pipe(
    Effect.andThen(
      heldUntil(
        Effect.flatMap(queuedSince, (since) => machineCommandsWaiting(db, since, kinds)),
        (any) => any,
        commandTopics(db.userId),
        MACHINE_COMMAND_SERVICE.POLL,
        MACHINE_COMMAND_SERVICE.HOLD,
      ),
    ),
    Effect.andThen(Effect.flatMap(queuedSince, (since) => claimMachineCommands(db, since, kinds))),
  );
}
