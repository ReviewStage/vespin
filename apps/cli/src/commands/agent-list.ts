import {
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_LIST_ARCHIVED,
  AGENT_LIST_KIND,
  type AgentListKind,
  type AgentSummary,
  closedToSome,
} from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { cliPullRequestRefOf } from "@repo/features/cli-pull-request-ref";
import { TASK_STATUS_ORDER, type TaskStatus } from "@repo/features/task-wire";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { taskArgument } from "../flags.js";
import { memberNamed } from "../members.js";
import { answer, CommandFailed, columns } from "../output.js";
import { askService, session } from "../session.js";
import { resolveTaskId, signedInMemberId } from "../tasks.js";
import { resolveWorkspace } from "../workspace.js";

const MEMBER_ME = "me";

const MANAGER_WORD = "Manager";

const PRIVATE_MANAGER_WORD = "Manager (private)";

export interface AgentListFilters {
  readonly kind: Option.Option<AgentListKind>;
  readonly words: Option.Option<string>;
  readonly repo: Option.Option<string>;
  readonly startedBy: Option.Option<string>;
  readonly taskStatus: Option.Option<TaskStatus>;
  readonly pr: Option.Option<string>;
  readonly archived: boolean;
  readonly offset: Option.Option<number>;
}

export const agentListFilterFlags = {
  words: Flag.String("words").pipe(
    Flag.optional,
    Flag.withDescription(
      "Only the agents whose title, task's name, repository, or (for a Manager) instructions hold each of these words",
    ),
  ),
  repo: Flag.String("repo").pipe(
    Flag.withAlias("R"),
    Flag.optional,
    Flag.withDescription("Only the agents working in this repository, owner/name"),
  ),
  startedBy: Flag.String("started-by").pipe(
    Flag.optional,
    Flag.withDescription("Only the agents this member started: me, or their email, name, or id"),
  ),
  archived: Flag.Boolean("archived").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Count archived agents in as well"),
  ),
  offset: Flag.Int("offset").pipe(
    Flag.filter(
      (offset) => offset >= 0,
      () => "--offset is a whole number from 0",
    ),
    Flag.optional,
    Flag.withDescription("How many matching agents to pass over: the nextOffset a list printed"),
  ),
};

function narrowed(filters: AgentListFilters): boolean {
  const { archived, offset, ...named } = filters;

  return archived || Option.isSome(offset) || Object.values(named).some(Option.isSome);
}

const pullRequestOf = Effect.fnUntraced(function* (named: Option.Option<string>) {
  if (Option.isNone(named)) return undefined;
  const ref = cliPullRequestRefOf(named.value);

  if (ref !== undefined && ref.number <= AGENT_BOUNDS.MAX_PULL_REQUEST_NUMBER) return ref;

  return yield* new CommandFailed({
    exit: CLI_EXIT.USAGE,
    message: `--pr ${named.value} names no pull request; name one as owner/name#number or by its page on GitHub.`,
  });
});

const starterOf = Effect.fnUntraced(function* (workspaceId: string, named: Option.Option<string>) {
  if (Option.isNone(named)) return undefined;

  if (named.value === MEMBER_ME) return yield* signedInMemberId;
  const { hosted } = yield* session;
  const { members } = yield* askService(hosted.workspaces.members, { workspaceId });

  return yield* memberNamed(members, named.value);
});

function present<A>(key: string, value: Option.Option<A>) {
  return Option.match(value, { onNone: () => ({}), onSome: (found) => ({ [key]: found }) });
}

function kindWord(agent: AgentSummary): string {
  if (agent.kind !== AGENT_KIND.MANAGER) return "";

  return closedToSome(agent) ? PRIVATE_MANAGER_WORD : MANAGER_WORD;
}

function listedLines(agents: readonly (AgentSummary & { readonly owns?: string })[]): string[] {
  return columns(
    agents.map((agent) => [
      agent.id,
      agent.status,
      kindWord(agent),
      agent.title ?? agent.model,
      agent.owns ?? "",
    ]),
  );
}

function moreWords(workspace: string, nextOffset: number): string {
  return `More results: run the same command again with -w ${workspace} --offset ${nextOffset}`;
}

export const listWorkspaceAgents = Effect.fnUntraced(function* (filters: AgentListFilters) {
  const { workspace } = yield* resolveWorkspace;
  const { hosted } = yield* session;
  const pullRequest = yield* pullRequestOf(filters.pr);
  const startedBy = yield* starterOf(workspace.id, filters.startedBy);

  const listed = yield* askService(hosted.agents.listOfWorkspace, {
    workspaceId: workspace.id,
    ...present("kind", filters.kind),
    ...present("words", filters.words),
    ...present("repository", filters.repo),
    ...present("taskStatus", filters.taskStatus),
    ...present("offset", Option.map(filters.offset, String)),
    ...(startedBy === undefined ? undefined : { startedBy }),
    ...(pullRequest === undefined
      ? undefined
      : {
          pullRequestRepository: pullRequest.repository,
          pullRequestNumber: String(pullRequest.number),
        }),
    ...(filters.archived ? { archived: AGENT_LIST_ARCHIVED.INCLUDE } : undefined),
  });

  const { agents } = listed;
  const nextOffset = listed.nextOffset ?? null;

  yield* answer({
    json: { agents, nextOffset },
    lines: [
      ...(agents.length === 0 ? ["No agents."] : listedLines(agents)),
      ...(nextOffset === null ? [] : ["", moreWords(workspace.slug ?? workspace.id, nextOffset)]),
    ],
    ids: agents.map((agent) => agent.id),
  });
});

export const listCommand = Command.make(
  "list",
  {
    task: taskArgument.pipe(Argument.optional),
    kind: Flag.Literals("kind", Object.values(AGENT_LIST_KIND)).pipe(
      Flag.optional,
      Flag.withDescription("Only the Managers, or only the coding agents"),
    ),
    taskStatus: Flag.Literals("task-status", TASK_STATUS_ORDER).pipe(
      Flag.optional,
      Flag.withDescription("Only the agents on a task that stands here"),
    ),
    pr: Flag.String("pr").pipe(
      Flag.optional,
      Flag.withDescription(
        "Only the agents behind this pull request, as owner/name#number or its page on GitHub",
      ),
    ),
    ...agentListFilterFlags,
  },
  ({ task, ...filters }) =>
    Effect.gen(function* () {
      if (Option.isNone(task)) return yield* listWorkspaceAgents(filters);

      if (narrowed(filters)) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message:
            "A task's agents come on one page, unfiltered; the filters narrow the workspace's.",
        });
      }

      const { hosted } = yield* session;

      const { agents } = yield* askService(hosted.agents.listOfTask, {
        id: yield* resolveTaskId(task.value),
      });

      yield* answer({
        json: { agents, nextOffset: null },
        lines: agents.length === 0 ? ["No agents."] : listedLines(agents),
        ids: agents.map((agent) => agent.id),
      });
    }),
).pipe(
  Command.withDescription(
    "List a task's agents, or the workspace's coding agents and Managers a page at a time, newest first (with --words, Managers first), narrowed by the filters",
  ),
  Command.withExamples([
    { command: "vespin agent list ACME-42", description: "One task's agents" },
    { command: "vespin agent list -q", description: "The workspace's agents' ids" },
    {
      command: "vespin agent list --kind manager --words billing",
      description: "The Managers whose name or instructions mention billing",
    },
    {
      command: "vespin agent list --pr acme/app#42",
      description: "The agents behind a pull request",
    },
    {
      command: "vespin agent list --started-by me --task-status in-progress",
      description: "Your agents on tasks in progress",
    },
    {
      command: "vespin agent list --offset 50",
      description: "The workspace's next page, from the nextOffset a list printed",
    },
  ]),
);
