import { signedInAccountId } from "@repo/credentials/snapshot";
import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  DRAFTS_SENT_WORDS,
  INBOX_OPENING,
  inboxOpening,
  type ListedComposerDraft,
  mergeWorkspaceDrafts,
  sentDestination,
  unsentAgentId,
  unsentCanRetry,
  workspaceUnsentSends,
} from "@repo/features/drafts-sent-model";
import { undeliveredRetryRevision } from "@repo/features/inbox-undelivered";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf, iosChatThreadRoute } from "@repo/features/ios-app-links";
import { CHAT_ASK_FOCUS } from "@repo/features/ios-chat-ask-route";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { agentName, providerOf } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import {
  UNSENT_SEND_KIND,
  type UnsentSend,
  type UnsentSendsSummary,
} from "@repo/features/unsent-sends";
import { isManager } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppInboxRead, AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectManagerChat } from "@repo/host/app-state-reads";
import { INBOX_WHOLE, inboxItemsOfFeed } from "@repo/host/inbox-rows";
import { BUZZ, buzz, type DraftsSentAgentLook } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { sendChatAgain } from "../agents/chat-sends.js";
import {
  discardAgentDraft,
  heardDrafts,
  localAgentDrafts,
  useLocalAgentDrafts,
  useLocalDraftAgents,
  useLocalPicksHeld,
} from "../agents/composer-drafts.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useInboxRowsSource } from "../host/host-provider.js";
import {
  discardInboxDraft,
  heardLocalInboxDrafts,
  localInboxDraftsNow,
  placeThreadAsks,
  useLocalInboxDraftAgents,
  useLocalInboxDraftIds,
  useLocalInboxDrafts,
} from "../inbox/inbox-answers.js";
import { useInboxRows } from "../inbox/inbox-rows.js";
import {
  retryLineOf,
  sendInboxReply,
  sendInboxStart,
  startUnderWay,
} from "../inbox/inbox-sends.js";
import { dropUndelivered } from "../inbox/undelivered.js";
import { useChatAskRoute, useHeldRoute, useOpeningRoute } from "../inbox/use-held-route.js";
import { useInboxRowsByIds } from "../inbox/use-inbox-rows-by-ids.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRowsOf, useHeldAgentOf } from "../tasks/task-windows.js";
import { heldPictureOf } from "../use-attached-pictures.js";
import { useWrite } from "../use-write.js";

const NO_SENT: readonly SentRow[] = [];

function selectInboxFeed(state: AppStateSnapshot): AppInboxRead {
  return state[LIVE_READ.INBOX_ITEMS];
}

function inboxItemsIn(items: AppInboxItems | undefined): readonly InboxItem[] {
  if (items === undefined) return [];

  return [
    ...Object.values(items[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(items.agents ?? {}),
  ].flat();
}

function threadAskIn(
  items: AppInboxItems | undefined,
  agentId: string,
  thread: string,
): InboxItem | undefined {
  return inboxItemsIn(items).find(
    (item) =>
      item.agentId === agentId && item.chatThread === thread && item.status === INBOX_STATUS.OPEN,
  );
}

export function findWorkspaceInboxItem(
  items: AppInboxItems | undefined,
  itemId: string,
  agentId: string | undefined,
  taskId: string | null,
): InboxItem | undefined {
  if (items === undefined) return undefined;

  const list =
    taskId === null
      ? agentId === undefined
        ? undefined
        : items.agents?.[agentId]
      : items[INBOX_SCOPE_KIND.TASK][taskId];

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

function inboxItemAgentId(
  send: UnsentSend,
  inboxItems: AppInboxItems | undefined,
): string | undefined {
  const itemAgent =
    send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE
      ? findWorkspaceInboxItem(inboxItems, send.itemId, undefined, send.taskId)?.agentId
      : undefined;

  return unsentAgentId(send, itemAgent);
}

export interface WorkspaceUnsentSends {
  readonly queued: readonly UnsentSend[];
  readonly failed: readonly UnsentSend[];
  readonly all: readonly UnsentSend[];
  readonly queuedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
}

export function useWorkspaceUnsentSends(
  workspaceId: string | undefined,
  inboxItems: AppInboxItems | undefined,
  unsent: UnsentSendsSummary,
): WorkspaceUnsentSends {
  const candidateAgentIds = useMemo(() => {
    const ids = new Set<string>();

    for (const send of unsent.all) {
      const agentId = inboxItemAgentId(send, inboxItems);

      if (agentId !== undefined) ids.add(agentId);
    }

    return [...ids];
  }, [unsent.all, inboxItems]);

  const agents = useAgentRowsOf(candidateAgentIds);

  return useMemo(() => {
    if (unsent.totalCount === 0) {
      return {
        queued: [],
        failed: [],
        all: [],
        queuedCount: 0,
        failedCount: 0,
        totalCount: 0,
      };
    }

    const agentWorkspace = new Map(agents.map((agent) => [agent.id, agent.workspaceId]));

    const workspaceOf = (send: UnsentSend): string | undefined => {
      const agentId = inboxItemAgentId(send, inboxItems);

      return agentId === undefined ? undefined : agentWorkspace.get(agentId);
    };

    const failed = workspaceUnsentSends(unsent.failed, workspaceId, workspaceOf);
    const queued = workspaceUnsentSends(unsent.queued, workspaceId, workspaceOf);
    const all = [...failed, ...queued];

    return {
      queued,
      failed,
      all,
      queuedCount: queued.length,
      failedCount: failed.length,
      totalCount: all.length,
    };
  }, [unsent, agents, inboxItems, workspaceId]);
}

interface WorkspaceDraftsRead {
  readonly workspaceId: string | undefined;
  readonly agents: readonly ListedAgent[];
  readonly inboxItems: AppInboxItems | undefined;
}

function workspaceDraftsOf(
  read: WorkspaceDraftsRead,
  localAgents: readonly ListedComposerDraft[],
  localInbox: readonly ListedComposerDraft[],
): readonly ListedComposerDraft[] {
  const { workspaceId, agents, inboxItems } = read;

  if (workspaceId === undefined) return [];

  const workspaceAgentIds = new Set(
    agents
      .filter((agent) => agent.workspaceId === workspaceId && agent.archivedAt === undefined)
      .map((agent) => agent.id),
  );

  return mergeWorkspaceDrafts({
    workspaceId,
    cloud: [],
    local: [...localAgents, ...localInbox],
    agentIds: workspaceAgentIds,
    inboxItemOf: (place) =>
      findWorkspaceInboxItem(inboxItems, place.itemId, place.agentId, place.taskId),
    threadAskOf: (place) =>
      place.thread === undefined ? undefined : threadAskIn(inboxItems, place.agentId, place.thread),
  });
}

function useWorkspaceDraftsRead(workspaceId: string | undefined): WorkspaceDraftsRead {
  const localAgents = useLocalDraftAgents();
  const localInbox = useLocalInboxDraftAgents();
  const draftIds = useLocalInboxDraftIds();

  const picksHeld = useLocalPicksHeld();

  const inboxItems = useDraftsSentInboxItems(draftIds, picksHeld);

  const candidateAgentIds = useMemo(
    () => [...new Set([...localAgents, ...localInbox])],
    [localAgents, localInbox],
  );

  const agents = useAgentRowsOf(candidateAgentIds);

  useEffect(() => placeThreadAsks(inboxItemsIn(inboxItems), heldPictureOf), [inboxItems]);

  return useMemo(() => ({ workspaceId, agents, inboxItems }), [workspaceId, agents, inboxItems]);
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly ListedComposerDraft[] {
  const read = useWorkspaceDraftsRead(workspaceId);
  const localAgents = useLocalAgentDrafts();
  const localInbox = useLocalInboxDrafts();

  return useMemo(
    () => workspaceDraftsOf(read, localAgents, localInbox),
    [read, localAgents, localInbox],
  );
}

function heardLocalDrafts(listener: () => void): () => void {
  const agents = heardDrafts(listener);
  const inbox = heardLocalInboxDrafts(listener);

  return () => {
    agents();
    inbox();
  };
}

export function useWorkspaceDraftsCount(workspaceId: string | undefined): number | undefined {
  const read = useWorkspaceDraftsRead(workspaceId);

  return useSyncExternalStore(heardLocalDrafts, () =>
    read.workspaceId !== undefined
      ? workspaceDraftsOf(read, localAgentDrafts(), localInboxDraftsNow()).length
      : undefined,
  );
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
  unsent: readonly UnsentSend[] = [],
  inboxItems?: AppInboxItems | undefined,
): ReadonlyMap<string, ListedAgent> {
  const ids = useMemo(() => {
    const set = new Set<string>();

    for (const draft of drafts) set.add(draft.place.agentId);

    for (const row of sent) set.add(row.agentId);

    for (const send of unsent) {
      const agentId = inboxItemAgentId(send, inboxItems);

      if (agentId !== undefined) set.add(agentId);
    }

    return [...set];
  }, [drafts, sent, unsent, inboxItems]);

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

export function unsentInboxIdsOf(sends: readonly UnsentSend[]): readonly string[] {
  return sends.flatMap((send) =>
    send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE ? [send.itemId] : [],
  );
}

export function useDraftsSentInboxItems(
  ids: readonly string[],
  needsThreadAsks = false,
): AppInboxItems | undefined {
  const feed = useQuery({ ...appStateQuery, select: selectInboxFeed }).data;
  const source = useInboxRowsSource();
  const stored = feed?.stored === true;
  const kept = useInboxRows(stored && needsThreadAsks ? INBOX_WHOLE : undefined);

  const picked = useInboxRowsByIds(
    source,
    stored && !needsThreadAsks && ids.length > 0 ? ids : undefined,
  );

  const rows = needsThreadAsks ? kept : picked;

  return useMemo(
    () => (feed === undefined ? undefined : inboxItemsOfFeed(feed, rows)),
    [feed, rows],
  );
}

export function useDraftsSentActions(
  workspaceId: string | undefined,
  inboxItems: AppInboxItems | undefined,
) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chatAskRoute = useChatAskRoute();
  const heldRoute = useHeldRoute();
  const openingRoute = useOpeningRoute();
  const acts = useHostActs();
  const stored = useInboxRowsSource();
  const agentOf = useHeldAgentOf();
  const write = useWrite();
  const queryClient = useQueryClient();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const [retryingKeys, setRetryingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const retryingRef = useRef<Set<string>>(new Set());

  const setRetrying = useCallback((key: string, active: boolean) => {
    if (active) retryingRef.current.add(key);
    else retryingRef.current.delete(key);
    setRetryingKeys(new Set(retryingRef.current));
  }, []);

  const openRound = useRef(0);

  useFocusEffect(
    useCallback(
      () => () => {
        openRound.current += 1;
      },
      [],
    ),
  );

  const go = useCallback(
    (route: string) => {
      openRound.current += 1;
      router.push(onOwnTab(route));
    },
    [router, onOwnTab],
  );

  const openAgent = useCallback(
    (agentId: string) => {
      go(iosAgentRoute(agentId));
    },
    [go],
  );

  const openInboxItem = useCallback(
    (itemId: string, agentId: string | undefined, item: InboxItem | undefined) => {
      const chatRoute = chatAskRoute(itemId, CHAT_ASK_FOCUS.MESSAGE, item);

      if (chatRoute !== undefined) {
        go(chatRoute);

        return;
      }

      const held = item ?? stored.row(itemId);
      const ownerId = agentId ?? held?.agentId;
      const owner = ownerId === undefined ? undefined : agentOf(ownerId);
      const opening = inboxOpening(held, owner);
      const threadRoute = iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId });

      if (opening.kind === INBOX_OPENING.CHAT) {
        go(iosChatThreadRoute(opening.agentId, opening.message));

        return;
      }

      if (opening.kind === INBOX_OPENING.THREAD) {
        go(threadRoute);

        return;
      }

      const unplaced = ownerId === undefined ? threadRoute : iosAgentRoute(ownerId);
      openRound.current += 1;
      const round = openRound.current;

      const arrive = (route: string) => {
        if (round === openRound.current) router.push(onOwnTab(route));
      };

      acts[ACT_KIND.AGENTS_INBOX_ITEM_HOME]({ itemId }).then(
        (home) => {
          arrive(
            "failure" in home
              ? unplaced
              : (openingRoute(inboxOpening(held, owner, home)) ?? threadRoute),
          );
        },
        (cause: unknown) => {
          console.error("Where the draft's thread stands was not read.", cause);
          arrive(unplaced);
        },
      );
    },
    [acts, agentOf, chatAskRoute, go, onOwnTab, openingRoute, router, stored],
  );

  const openDraft = useCallback(
    (draft: ListedComposerDraft) => {
      const { place } = draft;

      if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
        openInboxItem(
          place.itemId,
          place.agentId,
          findWorkspaceInboxItem(inboxItems, place.itemId, place.agentId, place.taskId),
        );

        return;
      }

      if (place.thread !== undefined) {
        go(iosChatThreadRoute(place.agentId, place.thread));

        return;
      }

      go(iosAgentRoute(place.agentId));
    },
    [inboxItems, go, openInboxItem],
  );

  const deleteDraft = useCallback((draft: ListedComposerDraft) => {
    const { place } = draft;

    if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) discardInboxDraft(place);
    else discardAgentDraft(place.agentId, place.thread);

    buzz(BUZZ.WARNING);
  }, []);

  const openSent = useCallback(
    (sent: SentRow) => {
      if (
        (sent.place === SENT_PLACE.CHAT || sent.place === SENT_PLACE.ITEM) &&
        sent.threadRoot !== null
      ) {
        go(iosChatThreadRoute(sent.agentId, sent.threadRoot, sent.chatId ?? undefined));

        return;
      }

      const agent = agentOf(sent.agentId);
      const manager = agent !== undefined && isManager(agent);
      const route = iosAppRouteOf(sentDestination(sent, manager));

      if (route !== undefined) go(heldRoute(route));
    },
    [go, heldRoute, agentOf],
  );

  const openUnsent = useCallback(
    (send: UnsentSend) => {
      if (send.kind === UNSENT_SEND_KIND.CHAT_SEND) {
        if (send.threadRoot !== undefined) {
          go(iosChatThreadRoute(send.agentId, send.threadRoot));

          return;
        }

        go(iosAgentRoute(send.agentId));

        return;
      }

      openInboxItem(
        send.itemId,
        undefined,
        findWorkspaceInboxItem(inboxItems, send.itemId, undefined, send.taskId),
      );
    },
    [inboxItems, go, openInboxItem],
  );

  const sendAgain = useCallback(
    (send: UnsentSend): Promise<boolean> | undefined => {
      const state = queryClient.getQueryData(appStateQuery.queryKey);

      if (send.kind === UNSENT_SEND_KIND.CHAT_SEND) {
        const line =
          state === undefined
            ? undefined
            : selectManagerChat(send.agentId)(state)?.rows?.sending?.find(
                (each) => each.clientKey === send.key,
              );

        return sendChatAgain(
          {
            acts,
            write,
            refusedWords: (refused) => messageFailureWords(refused.failure),
            inPlace: () => undefined,
          },
          send.agentId,
          line ?? {
            clientKey: send.key,
            text: send.text,
            ...(send.threadRoot === undefined ? undefined : { threadRoot: send.threadRoot }),
          },
        );
      }

      const line = retryLineOf(state, send.key);

      if (line === undefined) return undefined;
      const sendWith = { acts, write, readerId: accountId, queryClient };
      const item = findWorkspaceInboxItem(inboxItems, line.itemId, undefined, line.taskId);

      if (line.startsThread === true) {
        return item === undefined || startUnderWay(line.itemId)
          ? undefined
          : sendInboxStart(sendWith, { agentId: item.agentId, workspaceId }, line);
      }

      const revision = item === undefined ? line.revision : undeliveredRetryRevision(item, line);

      return sendInboxReply(sendWith, { ...line, revision });
    },
    [acts, write, queryClient, inboxItems, workspaceId, accountId],
  );

  const retryUnsent = useCallback(
    (send: UnsentSend) => {
      if (!unsentCanRetry(send) || retryingRef.current.has(send.key)) return;
      const sending = sendAgain(send);

      if (sending === undefined) return;
      setRetrying(send.key, true);
      void sending.finally(() => setRetrying(send.key, false));
    },
    [sendAgain, setRetrying],
  );

  const discardUnsent = useCallback(
    (send: UnsentSend) => {
      if (retryingRef.current.has(send.key)) return;

      if (send.kind === UNSENT_SEND_KIND.CHAT_SEND) {
        void acts[ACT_KIND.AGENTS_CHAT_UNSEND]({
          agentId: send.agentId,
          clientKey: send.key,
        }).catch(() => undefined);
      } else {
        dropUndelivered(send.key);
        void acts[ACT_KIND.AGENTS_INBOX_UNSEND]({
          itemId: send.itemId,
          clientKey: send.key,
        }).catch(() => undefined);
      }

      buzz(BUZZ.WARNING);
    },
    [acts],
  );

  const copyText = useCallback((text: string) => {
    void setStringAsync(text).then(() => buzz(BUZZ.LIGHT));
  }, []);

  return {
    openAgent,
    openDraft,
    deleteDraft,
    openSent,
    openUnsent,
    retryUnsent,
    discardUnsent,
    retryingUnsent: retryingKeys,
    copyText,
  };
}
