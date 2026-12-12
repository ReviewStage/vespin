import type { FromMessage } from "@repo/features/agent-wire";
import {
  type OriginAgent,
  type OriginTask,
  type OriginTrail,
  originTrailOf,
  taskOriginTrailOf,
} from "@repo/features/origin-trail-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectManagerChat, selectManagerChatThread } from "@repo/host/app-state-reads";
import type { OriginMessageRead } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { useShownAgentRead } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskListCollections } from "../host/host-provider.js";

export interface HeldOriginTrail {
  readonly trail: OriginTrail;
  readonly workspaceId: string;
}

function sameTrail(a: OriginTrail, b: OriginTrail): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function useLoadMissingAgent(missing: string | undefined): void {
  useShownAgentRead(missing ?? "");
}

export function useAgentOriginTrail(openerId: string | undefined): HeldOriginTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldOriginTrail | undefined>(undefined);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldOriginTrail | undefined => {
    if (openerId === undefined || openerId === "") return undefined;
    const opener = agents.get(openerId);

    if (opener === undefined) return undefined;
    const trail = originTrailOf(opener, (agentId): OriginAgent | undefined => agents.get(agentId));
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
  useLoadMissingAgent(shown?.trail.missing);

  return shown;
}

export function useTaskOriginTrail(
  task: OriginTask & { readonly workspaceId: string },
): HeldOriginTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldOriginTrail | undefined>(undefined);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldOriginTrail | undefined => {
    const trail = taskOriginTrailOf(task, (agentId): OriginAgent | undefined =>
      agents.get(agentId),
    );

    if (trail === undefined) return undefined;
    const workspaceId = agents.get(trail.opener)?.workspaceId ?? task.workspaceId;
    const kept = held.current;

    if (kept !== undefined && kept.workspaceId === workspaceId && sameTrail(kept.trail, trail)) {
      return kept;
    }

    held.current = { trail, workspaceId };

    return held.current;
  };

  const shown = useSyncExternalStore(subscribe, read, read);
  useLoadMissingAgent(shown?.trail.missing);

  return shown;
}

function noMessage(): OriginMessageRead | undefined {
  return undefined;
}

export function useOriginMessage(from: FromMessage | undefined): OriginMessageRead | undefined {
  const select = useMemo(() => {
    if (from === undefined) return noMessage;
    const inThread = from.threadRoot !== undefined;
    const readChat = selectManagerChat(from.agentId);

    const readThread =
      from.threadRoot === undefined
        ? undefined
        : selectManagerChatThread(from.agentId, from.threadRoot);

    return (state: AppStateSnapshot): OriginMessageRead | undefined => {
      if (inThread && readThread !== undefined) {
        const thread = readThread(state)?.rows;

        const found =
          thread?.messages.find((each) => each.id === from.chatId) ??
          (thread?.root?.id === from.chatId ? thread.root : undefined);

        if (found !== undefined) return found;
      }

      return readChat(state)?.rows?.messages.find((each) => each.id === from.chatId);
    };
  }, [from]);

  return useQuery({ ...appStateQuery, select }).data;
}
