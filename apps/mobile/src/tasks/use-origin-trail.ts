import type { FromMessage } from "@repo/features/agent-wire";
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
import { useCallback, useRef, useSyncExternalStore } from "react";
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

export function useListedPullRequestOpener(
  repository: string,
  number: number,
  enabled: boolean,
): string | undefined {
  const { agentPullRequests } = useTaskListCollections();

  const rows = windowRows(
    useWindow((q) =>
      enabled
        ? q
            .from({ listed: agentPullRequests })
            .select(({ listed }) => ({ agentId: listed.agentId, url: listed.pullRequest.url }))
        : undefined,
    ),
  );

  return rows.find((row) => {
    const address = pullRequestAddressOf(row.url);

    return (
      address !== undefined &&
      address.number === number &&
      address.repository.toLowerCase() === repository.toLowerCase()
    );
  })?.agentId;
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
