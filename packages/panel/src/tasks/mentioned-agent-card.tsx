import type { AgentSummary } from "@repo/features/agent-wire";
import {
  LINK_DESTINATION,
  linkOf,
  type NumberedAddress,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { agentMarkedPullRequest } from "@repo/features/task-agents-model";
import { listedPullRequestOf } from "@repo/ui/pull-request-link";
import { type ReactNode, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { tabCard } from "../desktop/tab-card.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { type AgentSubject, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { type CardFoot, taskFoot } from "./agent-tab-card.js";
import { agentOf, UNLISTED, useListedAgent } from "./listed-agent.js";
import { linkChip } from "./mention-chip.js";
import { type MentionedAgentsPlace, useMentionedPlace } from "./mentioned-place.js";
import { TAB_KIND } from "./tab-look.js";
import { useMentionDoors } from "./task-mentions.js";
import { pullRequestAt, useAgentListedPullRequests } from "./use-agent-pull-request.js";
import type { AgentsControl } from "./use-agents.js";
import { useKnownNames } from "./use-known-names.js";
import { useOpenPlace } from "./use-open-link.js";

const TASK_WORDS = {
  UNKNOWN: "On another task",
} as const;

const NO_PULL_REQUESTS: AgentsControl["pullRequests"] = new Map();

function useListedModel(agentId: string): string | undefined {
  return useTaskListRow(useTaskListCollections().agents, agentId)?.model;
}

type ModelDrawer = (model: string | undefined) => ReactNode;

export function ReadAgentModel({
  agentId,
  children,
}: {
  agentId: string;
  children: ModelDrawer;
}): ReactNode {
  return children(useListedModel(agentId));
}

const TASK_LEAD = "On";

function TaskChipLine({ taskId, name }: { taskId: string; name: string }): React.JSX.Element {
  const doors = useMentionDoors();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const task = useTaskListRow(useTaskListCollections().tasks, taskId);

  const workspace = workspaces?.find((each) => each.id === task?.workspaceId);
  const step = workspace?.slug ?? workspace?.id ?? doors.place.workspace;
  const href = step === "" ? undefined : linkOf({ kind: LINK_DESTINATION.TASK, taskId }, step);
  const chip = href === undefined ? undefined : linkChip(href, name, doors);

  return (
    <span className="inline-flex min-w-0 items-center gap-tight-gap">
      {TASK_LEAD}
      {chip ?? name}
    </span>
  );
}

export function taskChipFoot(taskId: string, name: string): CardFoot {
  return { glyph: undefined, words: <TaskChipLine taskId={taskId} name={name} /> };
}

function useTaskFoot(agent: AgentSummary | undefined): CardFoot | undefined {
  const tasks = useKnownNames().tasks;

  if (agent === undefined) return undefined;
  const known = agent.taskId === null ? undefined : tasks.get(agent.taskId);

  return agent.taskId === null || known === undefined
    ? taskFoot(TASK_WORDS.UNKNOWN)
    : taskChipFoot(agent.taskId, known);
}

export function listedSubject(
  agentId: string,
  agent: AgentSummary | undefined,
  place: MentionedAgentsPlace,
): AgentSubject {
  return agentSubject(
    {
      agents: agent === undefined ? undefined : [agent],
      archived: undefined,
      models: place.models,
      me: place.me,
      pullRequests: NO_PULL_REQUESTS,
    },
    agentId,
    NOTHING_HELD,
    false,
  );
}

export function MentionedAgentCard({
  agentId,
  reading,
  fallback,
}: {
  agentId: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const place = useMentionedPlace();
  const listed = useListedAgent(agentId);
  const agent = agentOf(listed);
  const foot = useTaskFoot(agent);

  if (listed === UNLISTED.READING) return reading;

  if (agent === undefined) return fallback;

  return tabCard({
    kind: TAB_KIND.AGENT,
    subject: listedSubject(agentId, agent, place),
    models: place.models,
    foot,
  });
}

interface OwnedPullRequest {
  readonly agentId: string;
  readonly taskId: string | undefined;
  readonly address: NumberedAddress | undefined;
}

function useOwnedPullRequest(url: string): OwnedPullRequest | undefined {
  const { taskPullRequests } = useTaskListCollections();
  const held = useRef<OwnedPullRequest | undefined>(undefined);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = taskPullRequests.subscribeChanges(heard, {
        includeInitialState: false,
      });

      return () => subscription.unsubscribe();
    },
    [taskPullRequests],
  );

  const read = (): OwnedPullRequest | undefined => {
    const listed = listedPullRequestOf(url, taskPullRequests.values());
    const was = held.current;

    const owned =
      listed?.agentId === undefined
        ? undefined
        : was?.agentId === listed.agentId && was.taskId === listed.taskId
          ? was
          : { agentId: listed.agentId, taskId: listed.taskId, address: undefined };

    held.current = owned;

    return owned;
  };

  const owned = useSyncExternalStore(subscribe, read, read);

  return useMemo(
    () => (owned === undefined ? undefined : { ...owned, address: pullRequestAddressOf(url) }),
    [owned, url],
  );
}

function OwnedPullRequestCard({
  owned,
  reading,
  fallback,
}: {
  owned: OwnedPullRequest;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const place = useMentionedPlace();
  const openPlace = useOpenPlace();
  const { agentId, taskId, address } = owned;
  const listed = useListedAgent(agentId);
  const pullRequests = useAgentListedPullRequests(agentId);

  const pullRequest =
    address === undefined
      ? agentMarkedPullRequest(pullRequests)
      : pullRequestAt(pullRequests, address);

  if (listed === UNLISTED.READING) return reading;
  const agent = agentOf(listed);

  if (agent === undefined || pullRequest === undefined) return fallback;

  const card = tabCard({
    kind: TAB_KIND.CHANGES,
    subject: listedSubject(agentId, agent, place),
    models: place.models,
    pullRequest,
    people: undefined,
    onOpenAgent: () =>
      openPlace?.({
        kind: LINK_DESTINATION.AGENT,
        ...(taskId === undefined ? undefined : { taskId: taskId }),
        agentId,
      }),
  });

  return card ?? fallback;
}

export function PullRequestChipCard({
  url,
  reading,
  fallback,
}: {
  url: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const owned = useOwnedPullRequest(url);

  if (owned === undefined) return fallback;

  return <OwnedPullRequestCard owned={owned} reading={reading} fallback={fallback} />;
}

export function AgentPullRequestChipCard({
  agentId,
  taskId,
  reading,
  fallback,
}: {
  agentId: string;
  taskId: string | undefined;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  return (
    <OwnedPullRequestCard
      owned={{ agentId, taskId, address: undefined }}
      reading={reading}
      fallback={fallback}
    />
  );
}
