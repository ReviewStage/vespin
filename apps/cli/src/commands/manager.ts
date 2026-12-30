import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_LIST_KIND, AGENT_MACHINE, type AgentRunsOnRequest } from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import { managerCreateRequestSchema } from "@repo/features/manager-wire";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option, Result, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { memberNamed } from "../members.js";
import { answer, CommandFailed, readInput, usage } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";
import { cloudFlag, onFlag, runsOnOf } from "./agent.js";
import { agentListFilterFlags, listWorkspaceAgents } from "./agent-list.js";
import { managerEnvCommand } from "./manager-env.js";
import {
  limitAccessCommand,
  membersCommand,
  privateAliasCommand,
  serversCommand,
} from "./manager-members.js";

const readModelChoice = Schema.decodeUnknownOption(modelChoiceSchema);

const admitCreate = Schema.decodeUnknownResult(managerCreateRequestSchema);

const CREATE_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.INVALID_REQUEST]:
    "You are not offered that model and effort, or no credential of yours pays for it; vespin models lists the choices.",
  [HOSTED_API_ERROR.NOT_FOUND]: "You are not a member of that workspace.",
};

const { words: _wordsFlag, ...managerListFlags } = agentListFilterFlags;

const listCommand = Command.make(
  "list",
  {
    words: Argument.String("words").pipe(
      Argument.optional,
      Argument.withDescription(
        "Only the Managers whose name or instructions hold each of these words, such as a project's name",
      ),
    ),
    ...managerListFlags,
  },
  (filters) =>
    listWorkspaceAgents({
      ...filters,
      kind: Option.some(AGENT_LIST_KIND.MANAGER),
      taskStatus: Option.none(),
      pr: Option.none(),
    }),
).pipe(
  Command.withDescription(
    "Find the workspace's Managers before you make one: those not archived, newest first, a page at a time",
  ),
  Command.withExamples([
    { command: "vespin manager list billing", description: "The Managers that own billing" },
    { command: "vespin manager list --started-by me", description: "The Managers you made" },
  ]),
);

const modelChoiceOf = Effect.fnUntraced(function* (
  model: Option.Option<string>,
  effort: Option.Option<string>,
) {
  if (Option.isSome(model) && Option.isSome(effort)) {
    return { model: model.value, effort: effort.value } satisfies ModelChoice;
  }

  if (Option.isSome(model) || Option.isSome(effort)) {
    return yield* usage("Name --model and --effort together, or neither for your default.");
  }

  const { hosted } = yield* session;
  const preferences = yield* askService(hosted.account.preferences, undefined);
  const chosen = readModelChoice(preferences.agent);

  if (Option.isSome(chosen)) return { model: chosen.value.model, effort: chosen.value.effort };

  return yield* new CommandFailed({
    exit: CLI_EXIT.UNAVAILABLE,
    message: "The service did not answer with your default model; name --model and --effort.",
  });
});

interface ManagerAsked {
  readonly name: Option.Option<string>;
  readonly template: Option.Option<ManagerTemplate>;
  readonly instructions: Option.Option<string>;
}

function draftOf(asked: ManagerAsked) {
  const template = Option.map(asked.template, (named) => MANAGER_TEMPLATE_DRAFT[named]);

  return {
    name: Option.orElse(asked.name, () => Option.map(template, (draft) => draft.name)),
    face: Option.map(template, (draft) => draft.face),
    instructions: Option.orElse(asked.instructions, () =>
      Option.map(template, (draft) => draft.instructions),
    ),
  };
}

const privateToOf = Effect.fnUntraced(function* (
  workspaceId: string,
  limited: boolean,
  named: readonly string[],
) {
  if (!limited && named.length > 0) {
    return yield* usage(
      "--member names who else can open a Manager with limited access; pass --limited with it.",
    );
  }

  if (!limited) return undefined;

  if (named.length === 0) return [];
  const { hosted } = yield* session;
  const { members } = yield* askService(hosted.workspaces.members, { workspaceId });
  const ids = yield* Effect.forEach(named, (each) => memberNamed(members, each));

  return [...new Set(ids)];
});

const createCommand = Command.make(
  "create",
  {
    name: Argument.String("name").pipe(
      Argument.optional,
      Argument.withDescription("Its name, its title from the start (default: the template's)"),
    ),
    personalName: Flag.String("personal-name").pipe(
      Flag.optional,
      Flag.withDescription("A personal name for it, such as Ada, beside its name"),
    ),
    template: Flag.Literals("template", MANAGER_TEMPLATES).pipe(
      Flag.optional,
      Flag.withDescription(
        "A starter template, which fills in its name, face, and instructions where you name none",
      ),
    ),
    instructions: Flag.String("instructions").pipe(
      Flag.withAlias("F"),
      Flag.optional,
      Flag.withDescription(
        "Its standing instructions, from a file or - for stdin: what it owns and how it works, its first line saying what it owns",
      ),
    ),
    model: Flag.String("model").pipe(
      Flag.optional,
      Flag.withDescription("The model it runs on, with --effort (default: your default)"),
    ),
    effort: Flag.String("effort").pipe(
      Flag.optional,
      Flag.withDescription("The reasoning effort, with --model"),
    ),
    limited: Flag.Boolean("limited").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Limited access: only you, and each --member, can open it and its tasks",
      ),
    ),
    private: Flag.Boolean("private").pipe(Flag.withDefault(false), Flag.withHidden),
    member: Flag.String("member").pipe(
      Flag.atLeast(0),
      Flag.withDescription(
        "Someone else who can open it, by email, name, or account id, with --limited; again for each",
      ),
    ),
    cloud: cloudFlag,
    on: onFlag,
  },
  ({
    name,
    personalName,
    template,
    instructions: source,
    model,
    effort,
    limited: limitedFlag,
    private: privateAlias,
    member,
    cloud,
    on,
  }) =>
    Effect.gen(function* () {
      const instructions = Option.isSome(source)
        ? Option.some(yield* readInput(source.value))
        : Option.none<string>();

      const draft = draftOf({ name, template, instructions });

      if (Option.isNone(draft.name)) {
        return yield* usage("Name the Manager, or pass --template for the template's name.");
      }

      const { workspace } = yield* resolveWorkspace;
      const limited = limitedFlag || privateAlias;
      const privateTo = yield* privateToOf(workspace.id, limited, member);
      const choice = yield* modelChoiceOf(model, effort);

      const runsOn: AgentRunsOnRequest = (yield* runsOnOf(cloud, on)) ?? {
        machine: AGENT_MACHINE.VERCEL,
      };

      const request = admitCreate({
        idempotencyKey: crypto.randomUUID(),
        workspaceId: workspace.id,
        name: draft.name.value,
        runsOn,
        ...choice,
        ...(privateTo === undefined ? undefined : { privateTo }),
        ...Option.match(personalName, {
          onNone: () => ({}),
          onSome: (named) => ({ personalName: named }),
        }),
        ...Option.match(draft.face, { onNone: () => ({}), onSome: (face) => ({ face }) }),
        ...Option.match(draft.instructions, {
          onNone: () => ({}),
          onSome: (words) => ({ instructions: words }),
        }),
      });

      if (Result.isFailure(request)) {
        return yield* usage(
          "The name or the instructions are empty or too long, the personal name is too long, the model or effort is not valid, or --member names too many people.",
        );
      }

      const { hosted } = yield* session;

      const made = yield* askService(
        hosted.agents.createManager,
        request.success,
        HOSTED_DEADLINE.START,
        CREATE_REFUSAL_WORDS,
      );

      const { agent } = made.body;

      yield* answer({
        json: agent,
        lines: [
          `Made Manager ${agent.id} (${agent.title ?? draft.name.value})${limited ? " with limited access" : ""} on ${agent.model} (${agent.effort}).`,
          `Hand it work with vespin agent send ${agent.id} -F -, then vespin agent wait ${agent.id} and vespin agent chat ${agent.id}.`,
        ],
        ids: [agent.id],
      });
    }),
).pipe(
  Command.withDescription(
    `Make a ${PRODUCT_NAME} Manager in the workspace, owned by you, as the app's New Manager does; it introduces itself in its chat. Run \`vespin manager list\` first and reuse one that owns the area. Each call makes another`,
  ),
  Command.withExamples([
    {
      command:
        'echo "You own billing: invoices, Stripe, and the plans page." | vespin manager create Billing -F -',
      description: "A Manager from a name and its instructions",
    },
    {
      command: "vespin manager create --template backend",
      description: "A Manager from a starter template",
    },
    {
      command: "vespin manager create Payroll --limited --member ada@example.com",
      description: "A Manager only you and Ada can open",
    },
  ]),
);

export const managerCommand = Command.make("manager").pipe(
  Command.withDescription(
    `Find and make ${PRODUCT_NAME}'s Managers, and set who can open one with limited access, its MCP servers, and its variables; message one and read its chat with vespin agent send and vespin agent chat`,
  ),
  Command.withSubcommands([
    listCommand,
    createCommand,
    limitAccessCommand,
    privateAliasCommand,
    membersCommand,
    serversCommand,
    managerEnvCommand,
  ]),
  Command.withExamples([
    { command: "vespin manager list billing", description: "Find the Manager that owns billing" },
    { command: "vespin manager create Billing -F charter.md", description: "Make one" },
  ]),
);
