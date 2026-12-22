import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { confirmOrYes, readSecret } from "../output.js";
import { askService, session } from "../session.js";
import { NAME_ARGUMENT, namesAnswer, variableName } from "./env.js";
import { managerArgument, PRIVATE_MANAGER_REFUSAL_WORDS } from "./manager-members.js";

const setCommand = Command.make(
  "set",
  { manager: managerArgument, name: NAME_ARGUMENT },
  ({ manager: id, name }) =>
    Effect.gen(function* () {
      const checked = yield* variableName(name);
      const value = yield* readSecret(`Value of ${checked} (not shown):`);
      const { hosted } = yield* session;

      const found = yield* askService(
        hosted.agentEnvironment.save,
        { params: { id }, body: { secret: true, variables: [{ name: checked, value }] } },
        HOSTED_DEADLINE.USUAL,
        PRIVATE_MANAGER_REFUSAL_WORDS,
      );

      yield* namesAnswer({ agentId: id }, found, [`Set ${checked}.`]);
    }),
).pipe(
  Command.withDescription(
    "Set a variable a private Manager alone is handed in its sandbox, and not where it runs directly on a device; its value is read from stdin and never shown again",
  ),
  Command.withExamples([
    {
      command: "vespin manager env set <id> BANK_TOKEN",
      description: "Type the value; it is not echoed",
    },
    {
      command: 'printf %s "$TOKEN" | vespin manager env set <id> BANK_TOKEN',
      description: "Pipe it from a script",
    },
  ]),
);

const deleteCommand = Command.make(
  "delete",
  {
    manager: managerArgument,
    name: NAME_ARGUMENT,
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Delete without asking; required when stdin is not a terminal"),
    ),
  },
  ({ manager: id, name, yes }) =>
    Effect.gen(function* () {
      const checked = yield* variableName(name);
      yield* confirmOrYes(`Delete ${checked} from this Manager? Its value is gone for good.`, yes);
      const { hosted } = yield* session;

      const found = yield* askService(
        hosted.agentEnvironment.delete,
        { id, name: checked },
        HOSTED_DEADLINE.USUAL,
        PRIVATE_MANAGER_REFUSAL_WORDS,
      );

      yield* namesAnswer({ agentId: id }, found, [`Deleted ${checked}.`]);
    }),
).pipe(
  Command.withDescription("Delete one of a private Manager's own variables"),
  Command.withExamples([
    {
      command: "vespin manager env delete <id> BANK_TOKEN",
      description: "Delete it, after you confirm",
    },
    {
      command: "vespin manager env delete <id> BANK_TOKEN --yes",
      description: "The same, from a script",
    },
  ]),
);

export const managerEnvCommand = Command.make(
  "env",
  { manager: managerArgument },
  ({ manager: id }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;

      const found = yield* askService(
        hosted.agentEnvironment.list,
        { id },
        HOSTED_DEADLINE.USUAL,
        PRIVATE_MANAGER_REFUSAL_WORDS,
      );

      yield* namesAnswer({ agentId: id }, found, []);
    }),
).pipe(
  Command.withDescription(
    "List a private Manager's own environment variables by name, with when each was last set; never a value",
  ),
  Command.withSubcommands([setCommand, deleteCommand]),
  Command.withExamples([
    { command: "vespin manager env <id>", description: "The variables' names" },
  ]),
);
