import { SANDBOX_STATE, type SandboxState } from "@repo/features/terminal-wire";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, confirmOrYes } from "../output.js";
import { askService, session } from "../session.js";

const agentArgument = Argument.String("agent").pipe(Argument.withDescription("The agent's id"));

const SANDBOX_WORDS = {
  [SANDBOX_STATE.RUNNING]: "The agent's sandbox is running.",
  [SANDBOX_STATE.STOPPED]: "The agent's sandbox is still stopped.",
  [SANDBOX_STATE.STARTING]: "The agent's sandbox opens on its first command.",
} as const satisfies Record<SandboxState, string>;

export const rewindCommand = Command.make(
  "rewind",
  {
    agent: agentArgument,
    message: Argument.String("message").pipe(
      Argument.withDescription(
        "The line to go back to just before, by its message id (vespin agent logs <id> --json)",
      ),
    ),
  },
  ({ agent: id, message }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;

      const { agent } = yield* askService(hosted.agents.rewind, {
        params: { id },
        body: { messageId: message },
      });

      yield* answer({
        json: agent,
        lines: [`Rewound agent ${agent.id} to just before that line.`],
        ids: [agent.id],
      });
    }),
).pipe(
  Command.withDescription(
    "Take an agent back to just before one of the lines sent to it, stopping it first; its checkout stays",
  ),
  Command.withExamples([
    {
      command: "vespin agent rewind <id> <message-id>",
      description: "Drop that line and everything after it",
    },
  ]),
);

export const deleteCommand = Command.make(
  "delete",
  {
    agent: agentArgument,
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Delete without asking; needed where there is no terminal to ask"),
    ),
  },
  ({ agent: id, yes }) =>
    Effect.gen(function* () {
      yield* confirmOrYes(`Delete agent ${id} for good?`, yes);
      const { hosted } = yield* session;
      yield* askService(hosted.agents.delete, { id });
      yield* answer({ json: { id, deleted: true }, lines: [`Deleted agent ${id}.`], ids: [id] });
    }),
).pipe(
  Command.withDescription(
    "Delete an agent for good, stopping it first; its branch and pull request on GitHub stay",
  ),
  Command.withExamples([
    { command: "vespin agent delete <id>", description: "Asks before it deletes" },
    { command: "vespin agent delete <id> --yes", description: "From a script" },
  ]),
);

export const wakeCommand = Command.make("wake", { agent: agentArgument }, ({ agent: id }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const { sandbox } = yield* askService(hosted.agents.sandboxResume, { id });
    yield* askService(hosted.agents.warm, { id });
    yield* answer({ json: { id, sandbox }, lines: [SANDBOX_WORDS[sandbox]], ids: [id] });
  }),
).pipe(
  Command.withDescription(
    "Resume an agent's stopped cloud sandbox and start its runner, so it answers at once",
  ),
  Command.withExamples([{ command: "vespin agent wake <id>", description: "Wake it up" }]),
);
