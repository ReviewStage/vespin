import { HOSTED_API_ERROR } from "@repo/features";
import { closedToSome } from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import { agentServerNamed } from "@repo/features/integration-wire";
import type {
  ManagerMembersAnswer,
  ManagerServersAnswer,
} from "@repo/features/manager-members-wire";
import { everyoneIn } from "@repo/features/skills-settings-words";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { yesFlag } from "../flags.js";
import { memberNamed } from "../members.js";
import { answer, CommandFailed, columns, confirmOrYes, usage } from "../output.js";
import { askService, session } from "../session.js";

const OWNER_WORD = "owner";

const MEMBER_WORD = "member";

export const OWN_SETTINGS_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.NOT_FOUND]: "No Manager you can open has that id, or it has none of its own.",
} as const;

const ADD_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.NOT_FOUND]:
    "No Manager you can open has that id, or that person is not in its workspace.",
} as const;

const MANAGER_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.NOT_FOUND]: "No Manager you can open has that id.",
} as const;

const OWNER_STAYS_WORDS =
  "The Manager's owner can't be removed; they can hand it over in its Sharing settings.";

const REMOVE_REFUSAL_WORDS = {
  ...MANAGER_REFUSAL_WORDS,
  [HOSTED_API_ERROR.NOT_PERMITTED]: OWNER_STAYS_WORDS,
} as const;

const LIMIT_REFUSAL_WORDS = {
  ...MANAGER_REFUSAL_WORDS,
  [HOSTED_API_ERROR.NOT_PERMITTED]:
    "A Manager whose owner left the workspace can't have its access limited.",
} as const;

const ALLOW_REFUSAL_WORDS = {
  ...OWN_SETTINGS_REFUSAL_WORDS,
  [HOSTED_API_ERROR.NOT_PERMITTED]: "Only the Manager's owner changes the MCP servers it may use.",
} as const;

export const managerArgument = Argument.String("manager").pipe(
  Argument.withDescription("The Manager's id"),
);

const memberArgument = Argument.String("member").pipe(
  Argument.withDescription("The member, by email, name, or account id"),
);

const managerAccess = Effect.fnUntraced(function* (id: string) {
  const { hosted } = yield* session;

  const { agent } = yield* askService(
    hosted.agents.read,
    { id },
    HOSTED_DEADLINE.USUAL,
    MANAGER_REFUSAL_WORDS,
  );

  const { members } = yield* askService(hosted.workspaces.members, {
    workspaceId: agent.workspaceId,
  });

  if (closedToSome(agent)) return { people: members, everyone: undefined };
  const { workspaces } = yield* askService(hosted.workspaces.list, undefined);
  const workspace = workspaces.find((each) => each.id === agent.workspaceId);

  if (workspace === undefined) {
    return yield* Effect.die(new Error(`Workspace ${agent.workspaceId} is not listed`));
  }

  return { people: members, everyone: everyoneIn(workspace) };
});

function shownAs(people: readonly WorkspaceMember[], userId: string): string {
  const person = people.find((each) => each.userId === userId);

  return person === undefined ? userId : `${person.name} <${person.email}>`;
}

function membersAnswer(
  { agentId, members }: ManagerMembersAnswer,
  {
    people,
    everyone,
  }: {
    readonly people: readonly WorkspaceMember[];
    readonly everyone: string | undefined;
  },
  said: readonly string[],
) {
  return answer({
    json: {
      agentId,
      everyone: everyone !== undefined,
      members: members.map(({ userId, owner }) => {
        const person = people.find((each) => each.userId === userId);

        return { userId, name: person?.name ?? null, email: person?.email ?? null, owner };
      }),
    },
    lines: [
      ...said,
      ...columns([
        ...(everyone === undefined ? [] : [["everyone", MEMBER_WORD, everyone]]),
        ...members.map(({ userId, owner }) => [
          userId,
          owner ? OWNER_WORD : MEMBER_WORD,
          shownAs(people, userId),
        ]),
      ]),
    ],
    ids: members.map(({ userId }) => userId),
  });
}

const limitAccess = <const Name extends string>(name: Name) =>
  Command.make(
    name,
    {
      manager: managerArgument,
      yes: yesFlag("Limit access"),
    },
    ({ manager: id, yes }) =>
      Effect.gen(function* () {
        const access = yield* managerAccess(id);
        yield* confirmOrYes(
          "Limit access to this Manager? Only its owner, the people added to it (vespin manager members), and you can open it and its tasks.",
          yes,
          "Nothing was changed.",
        );
        const { hosted } = yield* session;

        const made = yield* askService(
          hosted.managerMembers.makePrivate,
          { id },
          HOSTED_DEADLINE.USUAL,
          LIMIT_REFUSAL_WORDS,
        );

        yield* membersAnswer(made, { ...access, everyone: undefined }, [
          `Manager ${made.agentId} has limited access:`,
        ]);
      }),
  ).pipe(
    Command.withDescription(
      "Limit a Manager's access to its owner, the people added to it, and you",
    ),
    Command.withExamples([
      { command: `vespin manager ${name} <id>`, description: "After you confirm" },
      { command: `vespin manager ${name} <id> --yes`, description: "From a script" },
    ]),
  );

export const limitAccessCommand = limitAccess("limit-access");

export const privateAliasCommand = limitAccess("make-private").pipe(Command.unlisted);

const addCommand = Command.make(
  "add",
  { manager: managerArgument, member: memberArgument },
  ({ manager: id, member }) =>
    Effect.gen(function* () {
      const access = yield* managerAccess(id);
      const userId = yield* memberNamed(access.people, member);
      const { hosted } = yield* session;

      const changed = yield* askService(
        hosted.managerMembers.add,
        { params: { id }, body: { userId } },
        HOSTED_DEADLINE.USUAL,
        ADD_REFUSAL_WORDS,
      );

      yield* membersAnswer(changed, access, [`Added ${shownAs(access.people, userId)}.`]);
    }),
).pipe(
  Command.withDescription(
    "Add a member of the workspace to a Manager, so they can open it whether or not everyone can",
  ),
  Command.withExamples([
    { command: "vespin manager members add <id> ada@example.com", description: "Let Ada open it" },
  ]),
);

const removeCommand = Command.make(
  "remove",
  {
    manager: managerArgument,
    member: memberArgument,
    yes: yesFlag("Remove"),
  },
  ({ manager: id, member, yes }) =>
    Effect.gen(function* () {
      const access = yield* managerAccess(id);
      const userId = yield* memberNamed(access.people, member);
      const { hosted } = yield* session;

      const { members } = yield* askService(
        hosted.managerMembers.list,
        { id },
        HOSTED_DEADLINE.USUAL,
        MANAGER_REFUSAL_WORDS,
      );

      const removed = members.find((each) => each.userId === userId);

      if (removed === undefined) {
        return yield* usage(`${shownAs(access.people, userId)} is not a member of that Manager.`);
      }

      if (removed.owner) {
        return yield* new CommandFailed({ exit: CLI_EXIT.REFUSED, message: OWNER_STAYS_WORDS });
      }

      yield* confirmOrYes(
        `Remove ${shownAs(access.people, userId)}? They can no longer open the Manager or its tasks, and their agents under it stop.`,
        yes,
        "Nobody was removed.",
      );

      const changed = yield* askService(
        hosted.managerMembers.remove,
        { id, userId },
        HOSTED_DEADLINE.USUAL,
        REMOVE_REFUSAL_WORDS,
      );

      yield* membersAnswer(changed, access, [`Removed ${shownAs(access.people, userId)}.`]);
    }),
).pipe(
  Command.withDescription(
    "Remove someone added to a Manager, or leave it yourself; its owner can't be removed",
  ),
  Command.withExamples([
    {
      command: "vespin manager members remove <id> ada@example.com",
      description: "After you confirm",
    },
    {
      command: "vespin manager members remove <id> ada@example.com --yes",
      description: "From a script",
    },
  ]),
);

export const membersCommand = Command.make(
  "members",
  { manager: managerArgument },
  ({ manager: id }) =>
    Effect.gen(function* () {
      const access = yield* managerAccess(id);
      const { hosted } = yield* session;

      const listed = yield* askService(
        hosted.managerMembers.list,
        { id },
        HOSTED_DEADLINE.USUAL,
        MANAGER_REFUSAL_WORDS,
      );

      yield* membersAnswer(listed, access, []);
    }),
).pipe(
  Command.withDescription(
    "List who can open a Manager: everyone in the workspace, its owner, and the people added to it; and add or remove one",
  ),
  Command.withSubcommands([addCommand, removeCommand]),
  Command.withExamples([
    { command: "vespin manager members <id>", description: "Who can open it" },
    { command: "vespin manager members <id> -q", description: "Their account ids alone" },
  ]),
);

function serversAnswer(agentId: string, { allowedServers }: ManagerServersAnswer) {
  return answer({
    json: { agentId, allowedServers },
    lines: allowedServers.length === 0 ? ["No MCP server is allowed."] : allowedServers,
    ids: allowedServers,
  });
}

const setServersCommand = Command.make(
  "set",
  {
    manager: managerArgument,
    servers: Argument.String("servers").pipe(
      Argument.withDescription(
        'The MCP servers it may use, comma-separated, replacing the list: your connections as `vespin integrations list` prints them, or your custom servers\' names; "" allows none',
      ),
    ),
  },
  ({ manager: id, servers }) =>
    Effect.gen(function* () {
      const allowedServers = servers
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "");

      const invalid = allowedServers.find((name) => !agentServerNamed(name));

      if (invalid !== undefined) {
        return yield* usage(
          `${invalid} is not a valid server name: use lowercase letters, digits, and hyphens, such as notion or notion-2.`,
        );
      }

      const { hosted } = yield* session;

      const changed = yield* askService(
        hosted.managerMembers.allowServers,
        { params: { id }, body: { allowedServers } },
        HOSTED_DEADLINE.USUAL,
        ALLOW_REFUSAL_WORDS,
      );

      yield* serversAnswer(id, changed);
    }),
).pipe(
  Command.withDescription("Set which of your MCP servers a Manager may use (owner only)"),
  Command.withExamples([
    { command: "vespin manager servers set <id> linear,notion", description: "Allow two alone" },
    { command: 'vespin manager servers set <id> ""', description: "Allow none" },
  ]),
);

export const serversCommand = Command.make(
  "servers",
  { manager: managerArgument },
  ({ manager: id }) =>
    Effect.gen(function* () {
      const { hosted } = yield* session;

      const allowed = yield* askService(
        hosted.managerMembers.servers,
        { id },
        HOSTED_DEADLINE.USUAL,
        OWN_SETTINGS_REFUSAL_WORDS,
      );

      yield* serversAnswer(id, allowed);
    }),
).pipe(
  Command.withDescription("List which of its owner's MCP servers a Manager may use, and set them"),
  Command.withSubcommands([setServersCommand]),
  Command.withExamples([
    { command: "vespin manager servers <id>", description: "The servers it may use" },
  ]),
);
