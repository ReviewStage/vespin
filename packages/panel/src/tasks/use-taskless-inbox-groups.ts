import type { AgentPageAnswerView } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { inboxRowsOf } from "@repo/features/inbox-digest";
import {
  agentHolder,
  type InboxAgentHolder,
  type InboxGroup,
  type InboxHolderAgent,
  inboxGroup,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { sameManagerFace } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import type { CatalogModel } from "@repo/features/models-wire";
import type { AppInboxItems } from "@repo/host/app-state";
import { inboxWithOlder } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { inArray, useLiveQuery } from "@tanstack/react-db";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useMemo, useRef } from "react";
import { inboxItemsQuery, useHeld } from "../live-reads.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { agentPageQueryOptions } from "./agent-reads.js";

const NO_GROUPS: readonly InboxGroup<InboxAgentHolder>[] = [];

const NO_AGENTS: Readonly<Record<string, readonly unknown[]>> = {};

type NamedSource = Pick<ListedAgent, "id" | "workspaceId" | "repository" | "face"> &
  Parameters<typeof agentName>[0];

function answeredAgents(
  reads: readonly { readonly data?: AgentPageAnswerView | undefined }[],
): readonly NamedSource[] {
  return reads.flatMap(({ data }) => (data === undefined || "failure" in data ? [] : [data.agent]));
}

function anyPending(reads: readonly { readonly isPending: boolean }[]): boolean {
  return reads.some((read) => read.isPending);
}

function sameAgent(a: InboxHolderAgent, b: InboxHolderAgent): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.model === b.model &&
    a.workspaceId === b.workspaceId &&
    a.repository === b.repository &&
    sameManagerFace(a.face, b.face)
  );
}

export interface TasklessInboxGroups {
  readonly groups: readonly InboxGroup<InboxAgentHolder>[];
  readonly whole: Readonly<Record<string, readonly InboxItem[]>> | undefined;
  readonly listed: readonly InboxGroup<InboxAgentHolder>[];
  readonly listedWhole: Readonly<Record<string, readonly InboxItem[]>> | undefined;
  readonly pending: boolean;
  readonly failed: boolean;
}

export function useTasklessInboxGroups(
  workspaceId: string | undefined,
  carried: boolean,
  models: readonly CatalogModel[] | undefined,
  older?: AppInboxItems | undefined,
): TasklessInboxGroups {
  const feed = useHeld(inboxItemsQuery());
  const feedData = heldValue(feed);
  const fed = feedData?.agents;

  const all = useMemo(
    () =>
      feedData === undefined || older === undefined
        ? undefined
        : inboxWithOlder(feedData, older).agents,
    [feedData, older],
  );

  const ids = useMemo(() => Object.keys(all ?? fed ?? NO_AGENTS), [all, fed]);
  const { agents } = useTaskListCollections();

  const { data: listed } = useLiveQuery((q) =>
    carried
      ? q
          .from({ agent: agents })
          .where(({ agent }) => inArray(agent.id, ids))
          .select(({ agent }) => ({
            id: agent.id,
            workspaceId: agent.workspaceId,
            repository: agent.repository,
            face: agent.face,
            title: agent.title,
            automationName: agent.automationName,
            model: agent.model,
          }))
      : undefined,
  );

  const byId = useMemo(
    () =>
      new Map(
        (listed ?? []).map(
          ({ id, workspaceId, repository, title, model, face, automationName }) => {
            const source: NamedSource = {
              id,
              workspaceId,
              repository,
              title,
              model,
              ...(face === undefined ? undefined : { face }),
              ...(automationName === undefined ? undefined : { automationName }),
            };

            return [id, source] as const;
          },
        ),
      ),
    [listed],
  );

  const unlisted = ids.filter((id) => !byId.has(id));

  const pages = useQueries({
    queries: unlisted.map((agentId) => agentPageQueryOptions(agentId)),
    combine: answeredAgents,
  });

  const naming = useQueries({
    queries: unlisted.map((agentId) => agentPageQueryOptions(agentId)),
    combine: anyPending,
  });

  const kept = useRef(new Map<string, InboxHolderAgent>());

  const sources = useMemo(() => {
    const named = new Map<string, NamedSource>(byId);

    for (const page of pages) if (!named.has(page.id)) named.set(page.id, page);

    return named;
  }, [byId, pages]);

  const groupsOf = useCallback(
    (held: Readonly<Record<string, readonly InboxItem[]>> | undefined) => {
      if (held === undefined) return NO_GROUPS;

      return Object.entries(held).flatMap(([agentId, items]) => {
        const source = sources.get(agentId);

        if (source === undefined) return [];

        if (workspaceId !== undefined && source.workspaceId !== workspaceId) return [];

        const named: InboxHolderAgent = {
          id: agentId,
          name: agentName(source, models),
          model: source.model,
          workspaceId: source.workspaceId,
          repository: source.repository,
          ...(source.face === undefined ? undefined : { face: source.face }),
        };

        const was = kept.current.get(agentId);
        const agent = was !== undefined && sameAgent(was, named) ? was : named;
        kept.current.set(agentId, agent);

        return [inboxGroup(agentHolder(agent), inboxRowsOf(items))];
      });
    },
    [workspaceId, sources, models],
  );

  const groups = useMemo(() => groupsOf(fed), [groupsOf, fed]);

  const withOlder = useMemo(
    () => (all === undefined ? groups : groupsOf(all)),
    [groupsOf, all, groups],
  );

  return {
    groups,
    whole: fed,
    listed: withOlder,
    listedWhole: all ?? fed,
    pending: feed.standing === HELD_STANDING.NEVER || naming,
    failed: feed.standing === HELD_STANDING.NEVER_FAILED,
  };
}
