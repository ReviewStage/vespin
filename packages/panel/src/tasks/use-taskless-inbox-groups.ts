import type { AgentPageAnswerView } from "@repo/features/agent-view";
import { type ListedAgent, listedAgentOfPage } from "@repo/features/agent-wire";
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
import type { CatalogModel } from "@repo/features/models-wire";
import type { AppInboxItems } from "@repo/host/app-state";
import { inboxWithOlder } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import { agentPageQueryOptions } from "./agent-reads.js";
import { type ManagerNameOf, useManagerNameOf } from "./manager-name.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

const NO_GROUPS: readonly InboxGroup<InboxAgentHolder>[] = [];

const NO_AGENTS: Readonly<Record<string, readonly InboxItem[]>> = {};

type NamedSource = Pick<
  ListedAgent,
  "id" | "workspaceId" | "repository" | "face" | "isPrivate" | "managerRole"
> &
  Parameters<ManagerNameOf>[0];

const NO_LISTED: readonly NamedSource[] = [];

function sameSource(a: NamedSource, b: NamedSource | undefined): boolean {
  return (
    b !== undefined &&
    a.id === b.id &&
    a.workspaceId === b.workspaceId &&
    a.repository === b.repository &&
    a.title === b.title &&
    a.personalName === b.personalName &&
    a.model === b.model &&
    a.automationName === b.automationName &&
    a.isPrivate === b.isPrivate &&
    a.managerRole === b.managerRole &&
    sameManagerFace(a.face, b.face)
  );
}

function sameListed(a: readonly NamedSource[], b: readonly NamedSource[]): boolean {
  return a.length === b.length && a.every((source, index) => sameSource(source, b[index]));
}

function useListedAgents(ids: readonly string[], carried: boolean): readonly NamedSource[] {
  const { agents } = useTaskListCollections();
  const kept = useRef(NO_LISTED);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = useCallback(() => {
    const now = carried
      ? ids.flatMap((id) => {
          const agent = agents.get(id);

          if (agent === undefined) return [];

          const {
            workspaceId,
            repository,
            title,
            personalName,
            model,
            face,
            isPrivate,
            managerRole,
            automationName,
          } = agent;

          const source: NamedSource = {
            id,
            workspaceId,
            repository,
            title,
            personalName,
            model,
            ...(face === undefined ? undefined : { face }),
            ...(isPrivate === true ? { isPrivate } : undefined),
            ...(managerRole === undefined ? undefined : { managerRole }),
            ...(automationName === undefined ? undefined : { automationName }),
          };

          return [source];
        })
      : NO_LISTED;

    if (!sameListed(kept.current, now)) kept.current = now;

    return kept.current;
  }, [agents, ids, carried]);

  return useSyncExternalStore(subscribe, read, read);
}

function answeredAgents(
  reads: readonly { readonly data?: AgentPageAnswerView | undefined }[],
): readonly NamedSource[] {
  return reads.flatMap(({ data }) =>
    data === undefined || "failure" in data ? [] : [listedAgentOfPage(data.agent)],
  );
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
    a.isPrivate === b.isPrivate &&
    a.managerRole === b.managerRole &&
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
  const feed = useInboxItems(INBOX_ITEMS_REACH.WHOLE);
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
  const listed = useListedAgents(ids, carried);

  const byId = useMemo(
    () => new Map(listed.map((source) => [source.id, source] as const)),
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

  const nameOf = useManagerNameOf();

  const groupsOf = useCallback(
    (held: Readonly<Record<string, readonly InboxItem[]>> | undefined) => {
      if (held === undefined) return NO_GROUPS;

      return Object.entries(held).flatMap(([agentId, items]) => {
        const source = sources.get(agentId);

        if (source === undefined) return [];

        if (workspaceId !== undefined && source.workspaceId !== workspaceId) return [];

        const named: InboxHolderAgent = {
          id: agentId,
          name: nameOf(source, models),
          model: source.model,
          workspaceId: source.workspaceId,
          repository: source.repository,
          ...(source.face === undefined ? undefined : { face: source.face }),
          ...(source.isPrivate === true ? { isPrivate: true } : undefined),
          ...(source.managerRole === undefined ? undefined : { managerRole: source.managerRole }),
        };

        const was = kept.current.get(agentId);
        const agent = was !== undefined && sameAgent(was, named) ? was : named;
        kept.current.set(agentId, agent);

        return [inboxGroup(agentHolder(agent), inboxRowsOf(items))];
      });
    },
    [workspaceId, sources, models, nameOf],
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
