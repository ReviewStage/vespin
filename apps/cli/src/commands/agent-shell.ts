import { HOSTED_API_ERROR } from "@repo/features";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { RUN_ACTION_OUTPUT, SANDBOX_STATE } from "@repo/features/terminal-wire";
import { Duration, Effect, Option, Result } from "effect";
import { Argument, Command } from "effect/cli";
import { Base64 } from "effect/encoding";
import { answer, CommandFailed, columns, note } from "../output.js";
import { askService, askServiceOrNone, session } from "../session.js";

const FOLLOW_EVERY = Duration.seconds(1);

function written(bytes: Uint8Array) {
  return Effect.callback<void>((resume) => {
    if (process.stdout.write(bytes)) return resume(Effect.void);
    process.stdout.once("drain", () => resume(Effect.void));
  });
}

function followed(agentId: string, actionId: string) {
  return Effect.gen(function* () {
    const { hosted } = yield* session;
    let at: number | undefined;
    let run: string | undefined;

    for (;;) {
      const asked = yield* askServiceOrNone(
        hosted.agents.runActionOutput,
        { id: agentId, action: actionId, ...(at === undefined ? undefined : { at: String(at) }) },
        HOSTED_API_ERROR.NOT_FOUND,
      );

      if (Option.isNone(asked)) return undefined;
      const read = asked.value;

      if (run !== undefined && read.run !== run) {
        yield* note("\nThe run action started again.");
        run = read.run;
        at = undefined;
        continue;
      }

      const bytes = Base64.decode(read.data);

      if (Result.isFailure(bytes)) {
        yield* Effect.sleep(FOLLOW_EVERY);
        continue;
      }

      run = read.run;
      at = read.next;
      yield* written(bytes.success);

      if (read.more) continue;

      if (!read.running) return read.exited;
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
      yield* note(exitWords(yield* followed(agentId, terminalId)));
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
