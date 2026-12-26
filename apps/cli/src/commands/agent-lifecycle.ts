import { AGENT_KIND, closedToSome } from "@repo/features/agent-wire";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import { tasksOpenedLine } from "@repo/features/tasks-model";
import { SANDBOX_STATE, type SandboxState } from "@repo/features/terminal-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { agentArgument } from "../flags.js";
import { answer, confirmOrYes } from "../output.js";
import { askService, session } from "../session.js";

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
        "The line to go back to the moment before, by its message id (vespin agent logs <id> --json)",
      ),
    ),
  },
  ({ agent: id, message }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;

      const { agent } = yield* askService(
        hosted.agents.rewind,
        {
          params: { id },
          body: { messageId: message },
        },
        HOSTED_DEADLINE.STEER,
      );

      yield* answer({
        json: agent,
        lines: [`Rewound agent ${agent.id} to just before that line.`],
        ids: [agent.id],
      });
    }),
).pipe(
  Command.withDescription(
    "Take an agent back to the moment before one of the lines sent to it, stopping it first; its checkout stays",
  ),
  Command.withExamples([
    {
      command: "vespin agent rewind <id> <message-id>",
      description: "Drop that line and everything after it",
    },
  ]),
);

const tasksOpenedBy = Effect.fnUntraced(function* (id: string) {
  const { hosted } = yield* session;
  const { agent } = yield* askService(hosted.agents.read, { id });

  if (agent.kind !== AGENT_KIND.MANAGER || !closedToSome(agent) || isChiefOfStaff(agent)) {
    return undefined;
  }

  const { taskCount } = yield* askService(hosted.managerMembers.list, { id });

  return tasksOpenedLine({ taskCount, workspace: undefined });
});

export const deleteCommand = Command.make(
  "delete",
  {
    agent: agentArgument,
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Delete without asking; required when stdin is not a terminal"),
    ),
  },
  ({ agent: id, yes }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;
      const opened = yes ? undefined : yield* tasksOpenedBy(id);
      yield* confirmOrYes(
        [`Delete agent ${id} for good?`, opened].filter((each) => each !== undefined).join(" "),
        yes,
      );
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
