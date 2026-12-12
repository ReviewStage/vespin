import { CLI_EXIT } from "@repo/features/cli-exit";
import { RUN_ACTION_OUTPUT, SANDBOX_STATE } from "@repo/features/terminal-wire";
import { Duration, Effect, Schedule } from "effect";
import { Argument, Command } from "effect/cli";
import { answer, CommandFailed, columns, note } from "../output.js";
import { askService, session } from "../session.js";

const FOLLOW_EVERY = Duration.seconds(1);

const EXIT_READS = 3;

const READ_RETRY = { FIRST: Duration.millis(500), TIMES: 5 } as const;

const READING = { GOING: "going", READER_GONE: "reader-gone" } as const;

type Reading = (typeof READING)[keyof typeof READING];

function written(bytes: Uint8Array) {
  return Effect.callback<Reading>((resume) => {
    const drained = () => settle(READING.GOING);
    const failed = () => settle(READING.READER_GONE);

    function settle(reading: Reading) {
      process.stdout.off("drain", drained);
      process.stdout.off("error", failed);
      resume(Effect.succeed(reading));
    }

    process.stdout.once("error", failed);

    if (process.stdout.write(bytes)) settle(READING.GOING);
    else process.stdout.once("drain", drained);

    return Effect.sync(() => {
      process.stdout.off("drain", drained);
      process.stdout.off("error", failed);
    });
  });
}

function followed(agentId: string, actionId: string) {
  return Effect.gen(function* () {
    const { hosted } = yield* session;
    let at: number | undefined;
    let run: string | undefined;
    let unrecorded = 0;

    for (;;) {
      const read = yield* askService(hosted.agents.runActionOutput, {
        id: agentId,
        action: actionId,
        ...(at === undefined ? undefined : { at: String(at) }),
      }).pipe(
        Effect.retry({
          while: (failure) => failure.exit === CLI_EXIT.UNAVAILABLE,
          times: READ_RETRY.TIMES,
          schedule: Schedule.exponential(READ_RETRY.FIRST),
        }),
      );

      if (run !== undefined && read.run !== run) {
        yield* note("\nThe run action started again.");
        run = read.run;
        at = undefined;
        unrecorded = 0;
        continue;
      }

      run = read.run;
      at = read.next;

      if ((yield* written(Buffer.from(read.data, "base64"))) === READING.READER_GONE) {
        return READING.READER_GONE;
      }

      if (read.more) continue;

      if (!read.running && (read.exited !== undefined || unrecorded >= EXIT_READS)) {
        return read.exited;
      }

      if (!read.running) unrecorded += 1;
      yield* Effect.sleep(FOLLOW_EVERY);
    }
  });
}

function exitWords(exited: { readonly code: number } | { readonly signal: number } | undefined) {
  if (exited === undefined) return "\nThe run action ended.";

  return "code" in exited
    ? `\nThe run action exited (${exited.code}).`
    : `\nThe run action was ended by signal ${exited.signal}.`;
}

const agentArgument = Argument.String("agent").pipe(Argument.withDescription("The agent's id"));

export const shellCommand = Command.make(
  "shell",
  {
    agent: agentArgument,
    shell: Argument.String("shell").pipe(
      Argument.withDescription("The shell's id, from vespin agent shells"),
    ),
  },
  ({ agent: agentId, shell: terminalId }) =>
    Effect.gen(function* () {
      const { terminals } = yield* askService((yield* session).hosted.agents.terminals, {
        id: agentId,
      });

      if (!terminals.some((each) => each.id === terminalId && each.runAction !== undefined)) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.REFUSED,
          message: `No run action shell ${terminalId} in this agent's sandbox; vespin agent shells ${agentId} lists them.`,
        });
      }

      yield* note(
        `Following run action ${terminalId}'s output from its last ${RUN_ACTION_OUTPUT.TAIL_BYTES / 1024} KB. Ctrl-C stops following and leaves it running.`,
      );
      const ended = yield* followed(agentId, terminalId);

      if (ended !== READING.READER_GONE) yield* note(exitWords(ended));
    }),
).pipe(
  Command.withDescription(
    "Follow the output of one of an agent's run actions in its sandbox until it ends; Ctrl-C stops following",
  ),
  Command.withExamples([
    {
      command: "vespin agent shell <id> <shell>",
      description: "Follow a run action's output, from vespin agent shells",
    },
  ]),
);

export const shellsCommand = Command.make("shells", { agent: agentArgument }, ({ agent: id }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const listed = yield* askService(hosted.agents.terminals, { id });
    const { sandbox, terminals } = listed;
    yield* answer({
      json: listed,
      lines:
        sandbox !== SANDBOX_STATE.RUNNING
          ? [`The agent's sandbox is ${sandbox}; it has no shells.`]
          : terminals.length === 0
            ? ["No shells. vespin agent run <id> <action-id> starts one."]
            : columns(terminals.map((each) => [each.id, each.title, each.command, each.cwd])),
      ids: terminals.map((each) => each.id),
    });
  }),
).pipe(
  Command.withDescription("List an agent's run action shells, oldest first"),
  Command.withExamples([
    { command: "vespin agent shells <id>", description: "The shells to follow" },
  ]),
);
