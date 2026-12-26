import type { FromMessage, ListedAgent } from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  type OriginAgent,
  type OriginTask,
  type OriginTrail,
  originTrailOf,
  taskOriginTrailOf,
} from "@repo/features/origin-trail-model";
import { heldValue } from "@repo/host/held-read";
import { windowRows } from "@repo/host/read-window";
import type { OriginMessageRead } from "@repo/ui-native";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useManagerChat, useManagerChatThread, useShownAgentRead } from "../agents/use-agent.js";
import { useTaskListCollections } from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

export interface HeldOriginTrail {
  readonly trail: OriginTrail;
  readonly workspaceId: string;
}

function sameTrail(a: OriginTrail, b: OriginTrail): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function useExtraAgents(
  extras: readonly (ListedAgent | undefined)[],
): ReadonlyMap<string, ListedAgent> {
  const [kept, setKept] = useState<ReadonlyMap<string, ListedAgent>>(() => new Map());

  useEffect(() => {
    const missing = extras.filter(
      (extra): extra is ListedAgent => extra !== undefined && kept.get(extra.id) !== extra,
    );

    if (missing.length === 0) return;

    setKept((was) => {
      const next = new Map(was);

      for (const agent of missing) next.set(agent.id, agent);

      return next;
    });
  }, [extras, kept]);

  return kept;
}

export function useAgentOriginTrail(openerId: string | undefined): HeldOriginTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldOriginTrail | undefined>(undefined);
  const [missingId, setMissingId] = useState<string | undefined>(undefined);
  const shownOpener = useShownAgentRead(openerId ?? "").agent;
  const shownMissing = useShownAgentRead(missingId ?? "").agent;
  const extras = useExtraAgents([shownOpener, shownMissing]);

  const rowOf = useCallback(
    (agentId: string): ListedAgent | undefined =>
      agents.get(agentId) ??
      (shownOpener?.id === agentId ? shownOpener : undefined) ??
      (shownMissing?.id === agentId ? shownMissing : undefined) ??
      extras.get(agentId),
    [agents, shownOpener, shownMissing, extras],
  );

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldOriginTrail | undefined => {
    if (openerId === undefined || openerId === "") return undefined;
    const opener = rowOf(openerId);

    if (opener === undefined) return undefined;
    const trail = originTrailOf(opener, (agentId): OriginAgent | undefined => rowOf(agentId));
    const kept = held.current;

    if (
      kept !== undefined &&
      kept.workspaceId === opener.workspaceId &&
      sameTrail(kept.trail, trail)
    ) {
      return kept;
    }

    held.current = { trail, workspaceId: opener.workspaceId };

    return held.current;
  };

  const shown = useSyncExternalStore(subscribe, read, read);
  const nextMissing = shown?.trail.missing;

  useEffect(() => {
    setMissingId(nextMissing);
  }, [nextMissing]);

  return shown;
}

export function useTaskOriginTrail(
  task: OriginTask & { readonly workspaceId: string },
): HeldOriginTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldOriginTrail | undefined>(undefined);
  const [missingId, setMissingId] = useState<string | undefined>(undefined);
  const shownMissing = useShownAgentRead(missingId ?? "").agent;
  const extras = useExtraAgents([shownMissing]);

  const rowOf = useCallback(
    (agentId: string): ListedAgent | undefined =>
      agents.get(agentId) ??
      (shownMissing?.id === agentId ? shownMissing : undefined) ??
      extras.get(agentId),
    [agents, shownMissing, extras],
  );

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldOriginTrail | undefined => {
    const trail = taskOriginTrailOf(task, (agentId): OriginAgent | undefined => rowOf(agentId));

    if (trail === undefined) return undefined;
    const workspaceId = rowOf(trail.opener)?.workspaceId ?? task.workspaceId;
    const kept = held.current;

    if (kept !== undefined && kept.workspaceId === workspaceId && sameTrail(kept.trail, trail)) {
      return kept;
    }

    held.current = { trail, workspaceId };

    return held.current;
  };

  const shown = useSyncExternalStore(subscribe, read, read);
  const nextMissing = shown?.trail.missing;

  useEffect(() => {
    setMissingId(nextMissing);
  }, [nextMissing]);

  return shown;
}

export function useListedPullRequestOpener(
  repository: string,
  number: number,
  enabled: boolean,
): string | undefined {
  const { agentPullRequests } = useTaskListCollections();

  const rows = windowRows(
    useWindow((q) =>
      enabled
        ? q.from({ listed: agentPullRequests }).select(({ listed }) => ({
            agentId: listed.agentId,
            pullRequests: listed.pullRequests,
          }))
        : undefined,
    ),
  );

  return rows.find((row) =>
    row.pullRequests.some(({ url }) => {
      const address = pullRequestAddressOf(url);

      return (
        address !== undefined &&
        address.number === number &&
        address.repository.toLowerCase() === repository.toLowerCase()
      );
    }),
  )?.agentId;
}

export function useOriginMessage(from: FromMessage | undefined): OriginMessageRead | undefined {
  const inThread = from?.threadRoot !== undefined;
  const chat = heldValue(useManagerChat(from?.agentId ?? "", from !== undefined && !inThread));
  const thread = heldValue(useManagerChatThread(from?.agentId ?? "", from?.threadRoot));

  if (from === undefined) return undefined;

  if (inThread) {
    return (
      thread?.messages.find((each) => each.id === from.chatId) ??
      (thread?.root?.id === from.chatId ? thread.root : undefined)
    );
  }

  return chat?.messages.find((each) => each.id === from.chatId);
}
