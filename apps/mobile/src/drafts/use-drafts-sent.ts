import { signedInAccountId } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  DRAFTS_SENT_WORDS,
  type ListedComposerDraft,
  mergeWorkspaceDrafts,
  sentDestination,
} from "@repo/features/drafts-sent-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf, iosChatThreadRoute } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import { agentName, providerOf } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { isManager } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import { BUZZ, buzz, type DraftsSentAgentLook } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { discardAgentDraft, useLocalAgentDrafts } from "../agents/composer-drafts.js";
import { composerDraftSync } from "../composer-draft-sync.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { discardInboxDraft, useLocalInboxDrafts } from "../inbox/use-thread-answer.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";

const NO_CLOUD_DRAFTS: readonly ComposerDraftLiveRow[] = [];

const NO_SENT: readonly SentRow[] = [];

function heldComposerDrafts(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.COMPOSER_DRAFTS][accountId];
}

function selectInboxRows(state: AppStateSnapshot): AppInboxItems | undefined {
  return state[LIVE_READ.INBOX_ITEMS].rows ?? undefined;
}

export function findWorkspaceInboxItem(
  items: AppInboxItems | undefined,
  itemId: string,
  agentId: string,
  taskId: string | null,
): InboxItem | undefined {
  if (items === undefined) return undefined;

  const list = taskId === null ? items.agents?.[agentId] : items[INBOX_SCOPE_KIND.TASK][taskId];

  const direct = list?.find((item) => item.id === itemId);

  if (direct !== undefined) return direct;

  for (const group of Object.values(items[INBOX_SCOPE_KIND.TASK])) {
    const found = group.find((item) => item.id === itemId);

    if (found !== undefined) return found;
  }

  for (const group of Object.values(items.agents ?? {})) {
    const found = group.find((item) => item.id === itemId);

    if (found !== undefined) return found;
  }

  return undefined;
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly ListedComposerDraft[] {
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const held = useHeld(useCallback(heldComposerDrafts(accountId ?? ""), [accountId]));
  const cloud = heldValue(held) ?? NO_CLOUD_DRAFTS;
  const localAgents = useLocalAgentDrafts();
  const localInbox = useLocalInboxDrafts();
  const inboxOn = useInboxShown();

  const candidateAgentIds = useMemo(() => {
    const ids = new Set<string>();

    for (const row of cloud) {
      if (row.workspaceId !== workspaceId) continue;

      if (
        row.place.kind === COMPOSER_DRAFT_PLACE.AGENT ||
        row.place.kind === COMPOSER_DRAFT_PLACE.INBOX
      ) {
        ids.add(row.place.agentId);
      }
    }

    for (const draft of localAgents.drafts) ids.add(draft.place.agentId);

    for (const draft of localInbox.drafts) ids.add(draft.place.agentId);

    return [...ids];
  }, [cloud, localAgents.drafts, localInbox.drafts, workspaceId]);

  const agents = useAgentRowsOf(candidateAgentIds);

  return useMemo(() => {
    if (workspaceId === undefined) return [];

    const workspaceAgentIds = new Set(
      agents
        .filter((agent) => agent.workspaceId === workspaceId && agent.archivedAt === undefined)
        .map((agent) => agent.id),
    );

    const cleared = new Map<string, number>();

    for (const [key, at] of localAgents.cleared) cleared.set(key, at);

    for (const [key, at] of localInbox.cleared) {
      const prev = cleared.get(key);

      if (prev === undefined || at > prev) cleared.set(key, at);
    }

    return mergeWorkspaceDrafts({
      workspaceId,
      cloud,
      local: [...localAgents.drafts, ...localInbox.drafts],
      clearedLocal: cleared,
      agentIds: workspaceAgentIds,
      inboxOn,
    });
  }, [workspaceId, cloud, localAgents, localInbox, agents, inboxOn]);
}

export interface SentMessagesRead {
  readonly messages: readonly SentRow[];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly retry: () => Promise<void>;
}

export function useSentMessages(
  workspaceId: string | undefined,
  enabled: boolean,
): SentMessagesRead {
  const acts = useHostActs();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  const query = useQuery({
    queryKey: ["sent", accountId, workspaceId],
    queryFn: () => acts[ACT_KIND.SENT_LIST]({ workspaceId: workspaceId ?? "" }),
    enabled: enabled && workspaceId !== undefined && accountId !== undefined,
    refetchOnMount: "always",
  });

  const failed =
    (query.data === undefined && query.isError) ||
    (query.data !== undefined && "failure" in query.data);

  const loading = query.data === undefined && !query.isError;

  const messages =
    query.data !== undefined && "messages" in query.data ? query.data.messages : NO_SENT;

  const retry = useCallback(async () => {
    await query.refetch();
  }, [query]);

  return { messages, loading, failed, retry };
}

export function useDraftsSentAgents(
  drafts: readonly ListedComposerDraft[],
  sent: readonly SentRow[],
): ReadonlyMap<string, ListedAgent> {
  const ids = useMemo(() => {
    const set = new Set<string>();

    for (const draft of drafts) set.add(draft.place.agentId);

    for (const row of sent) set.add(row.agentId);

    return [...set];
  }, [drafts, sent]);

  const rows = useAgentRowsOf(ids);

  return useMemo(() => new Map(rows.map((agent) => [agent.id, agent])), [rows]);
}

export function agentLookOf(agent: ListedAgent | undefined): DraftsSentAgentLook | undefined {
  return agent === undefined
    ? undefined
    : { harness: providerOf(agent.model), face: agent.face ?? undefined };
}

export function agentPlaceName(
  agent: ListedAgent | undefined,
  fallbackTitle: string | null,
): string {
  return agent === undefined ? (fallbackTitle ?? DRAFTS_SENT_WORDS.AGENT) : agentName(agent);
}

export function useDraftsSentInboxItems(): AppInboxItems | undefined {
  return useQuery({ ...appStateQuery, select: selectInboxRows }).data;
}

export function useDraftsSentActions(
  workspaceId: string | undefined,
  agents: ReadonlyMap<string, ListedAgent>,
  inboxItems: AppInboxItems | undefined,
) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const inboxOn = useInboxShown();

  const openAgent = useCallback(
    (agentId: string) => {
      router.push(onOwnTab(iosAgentRoute(agentId)));
    },
    [router, onOwnTab],
  );

  const openDraft = useCallback(
    (draft: ListedComposerDraft) => {
      const { place } = draft;

      if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
        const item = findWorkspaceInboxItem(inboxItems, place.itemId, place.agentId, place.taskId);
        const chatMessage = item === undefined ? undefined : chatAskMessage(item);

        if (chatMessage !== undefined) {
          router.push(onOwnTab(iosChatThreadRoute(place.agentId, chatMessage)));

          return;
        }

        const agent = agents.get(place.agentId);

        if (agent !== undefined && isManager(agent)) {
          router.push(onOwnTab(iosAgentRoute(place.agentId)));

          return;
        }

        router.push(
          onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: place.itemId })),
        );

        return;
      }

      if (place.thread !== undefined) {
        router.push(onOwnTab(iosChatThreadRoute(place.agentId, place.thread)));

        return;
      }

      router.push(onOwnTab(iosAgentRoute(place.agentId)));
    },
    [agents, inboxItems, onOwnTab, router],
  );

  const deleteDraft = useCallback(
    (draft: ListedComposerDraft) => {
      const { place } = draft;

      if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
        discardInboxDraft(place.itemId);

        if (workspaceId !== undefined) composerDraftSync.clearInboxDraftOnSend(workspaceId, place);
      } else {
        discardAgentDraft(place.agentId, place.thread);

        if (workspaceId !== undefined) composerDraftSync.clearAgentDraftOnSend(workspaceId, place);
      }

      buzz(BUZZ.SUCCESS);
    },
    [workspaceId],
  );

  const openSent = useCallback(
    (sent: SentRow) => {
      if (
        (sent.place === SENT_PLACE.CHAT || sent.place === SENT_PLACE.ITEM) &&
        sent.threadRoot !== null
      ) {
        router.push(
          onOwnTab(iosChatThreadRoute(sent.agentId, sent.threadRoot, sent.chatId ?? undefined)),
        );

        return;
      }

      const agent = agents.get(sent.agentId);
      const manager = agent !== undefined && isManager(agent);

      if (sent.place === SENT_PLACE.ITEM && manager) {
        router.push(onOwnTab(iosAgentRoute(sent.agentId)));

        return;
      }

      const route = iosAppRouteOf(sentDestination(sent, inboxOn, manager));

      if (route !== undefined) router.push(onOwnTab(route));
    },
    [agents, inboxOn, onOwnTab, router],
  );

  const copyText = useCallback((text: string) => {
    void setStringAsync(text).then(() => buzz(BUZZ.SUCCESS));
  }, []);

  return { openAgent, openDraft, deleteDraft, openSent, copyText };
}
