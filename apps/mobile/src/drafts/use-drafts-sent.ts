import { signedInAccountId } from "@repo/credentials/snapshot";
import { messageFailureWords, NOT_HEARD_BACK } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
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
import { UNHEARD_UNDELIVERED, type UndeliveredReply } from "@repo/features/inbox-undelivered";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf, iosChatThreadRoute } from "@repo/features/ios-app-links";
import { CHAT_ASK_FOCUS } from "@repo/features/ios-chat-ask-route";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { agentName, providerOf } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { UNSENT_SEND_KIND, type UnsentSend } from "@repo/features/unsent-sends";
import { isManager } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppInboxRead, AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccount,
  selectManagerChat,
  selectQueuedMessageSends,
} from "@repo/host/app-state-reads";
import { actRefusalSentence } from "@repo/host/contract";
import { heldValue, standingHolds } from "@repo/host/held-read";
import { INBOX_WHOLE, inboxItemsOfFeed } from "@repo/host/inbox-rows";
import { BUZZ, buzz, type DraftsSentAgentLook } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  discardAgentDraft,
  heardDrafts,
  type LocalDraftsSnapshot,
  localAgentDrafts,
  useLocalAgentDrafts,
  useLocalDraftAgents,
} from "../agents/composer-drafts.js";
import { composerDraftSync } from "../composer-draft-sync.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useInboxRowsSource } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useInboxRows } from "../inbox/inbox-rows.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { dropUndelivered, keepUndelivered, undeliveredLine } from "../inbox/undelivered.js";
import { useChatAskRoute, useHeldRoute, useOpeningRoute } from "../inbox/use-held-route.js";
import {
  discardInboxDraft,
  heardLocalInboxDrafts,
  localInboxDraftsNow,
  placeThreadAsks,
  refusedWords,
  useLocalInboxDraftAgents,
  useLocalInboxDrafts,
} from "../inbox/use-thread-answer.js";
import { useUnsentSends } from "../inbox/use-unsent-sends.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRowsOf, useHeldAgentOf } from "../tasks/task-windows.js";
import { useWrite } from "../use-write.js";

const NO_CLOUD_DRAFTS: readonly ComposerDraftLiveRow[] = [];

const NO_SENT: readonly SentRow[] = [];

function heldComposerDrafts(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.COMPOSER_DRAFTS][accountId];
}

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
): WorkspaceUnsentSends {
  const unsent = useUnsentSends();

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

function useHeldComposerDrafts() {
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  return useHeld(useCallback(heldComposerDrafts(accountId ?? ""), [accountId]));
}

interface WorkspaceDraftsRead {
  readonly workspaceId: string | undefined;
  readonly cloud: readonly ComposerDraftLiveRow[];
  readonly agents: readonly ListedAgent[];
  readonly inboxOn: boolean;
  readonly inboxItems: AppInboxItems | undefined;
  readonly holds: boolean;
}

function workspaceDraftsOf(
  read: WorkspaceDraftsRead,
  localAgents: LocalDraftsSnapshot,
  localInbox: LocalDraftsSnapshot,
): readonly ListedComposerDraft[] {
  const { workspaceId, cloud, agents, inboxOn, inboxItems } = read;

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
    inboxItemOf: (place) =>
      findWorkspaceInboxItem(inboxItems, place.itemId, place.agentId, place.taskId),
    threadAskOf: (place) =>
      place.thread === undefined ? undefined : threadAskIn(inboxItems, place.agentId, place.thread),
  });
}

function useWorkspaceDraftsRead(workspaceId: string | undefined): WorkspaceDraftsRead {
  const held = useHeldComposerDrafts();
  const holds = standingHolds(held.standing);
  const cloud = heldValue(held) ?? NO_CLOUD_DRAFTS;
  const localAgents = useLocalDraftAgents();
  const localInbox = useLocalInboxDraftAgents();

  const inboxItems = useDraftsSentInboxItems(
    localInbox.size > 0 ||
      cloud.some(
        (row) => row.workspaceId === workspaceId && row.place.kind === COMPOSER_DRAFT_PLACE.INBOX,
      ),
  );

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

    for (const agentId of localAgents) ids.add(agentId);

    for (const agentId of localInbox) ids.add(agentId);

    return [...ids];
  }, [cloud, localAgents, localInbox, workspaceId]);

  const agents = useAgentRowsOf(candidateAgentIds);

  useEffect(
    () =>
      placeThreadAsks(
        inboxItemsIn(inboxItems),
        (agentId) => agents.find((agent) => agent.id === agentId)?.workspaceId,
      ),
    [inboxItems, agents],
  );

  return useMemo(
    () => ({ workspaceId, cloud, agents, inboxOn, inboxItems, holds }),
    [workspaceId, cloud, agents, inboxOn, inboxItems, holds],
  );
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
    read.workspaceId !== undefined && read.holds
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

export function useDraftsSentInboxItems(wanted: boolean): AppInboxItems | undefined {
  const feed = useQuery({ ...appStateQuery, select: selectInboxFeed }).data;
  const kept = useInboxRows(wanted && feed?.stored === true ? INBOX_WHOLE : undefined);

  return useMemo(
    () => (feed === undefined ? undefined : inboxItemsOfFeed(feed, kept)),
    [feed, kept],
  );
}

export function useDraftsSentActions(
  workspaceId: string | undefined,
  inboxItems: AppInboxItems | undefined,
) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const inboxOn = useInboxShown();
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

  const deleteDraft = useCallback(
    (draft: ListedComposerDraft) => {
      const { place } = draft;

      if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
        discardInboxDraft(place);

        if (workspaceId !== undefined) composerDraftSync.clearInboxDraft(workspaceId, place);
      } else {
        discardAgentDraft(place.agentId, place.thread);

        if (workspaceId !== undefined) composerDraftSync.clearAgentDraft(workspaceId, place);
      }

      buzz(BUZZ.WARNING);
    },
    [workspaceId],
  );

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
      const route = iosAppRouteOf(sentDestination(sent, inboxOn, manager));

      if (route !== undefined) go(heldRoute(route));
    },
    [inboxOn, go, heldRoute, agentOf],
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

  const retryUnsent = useCallback(
    (send: UnsentSend) => {
      if (!unsentCanRetry(send) || retryingRef.current.has(send.key)) return;
      setRetrying(send.key, true);

      if (send.kind === UNSENT_SEND_KIND.CHAT_SEND) {
        const state = queryClient.getQueryData(appStateQuery.queryKey);

        const chatLine =
          state === undefined
            ? undefined
            : selectManagerChat(send.agentId)(state)?.rows?.sending?.find(
                (line) => line.clientKey === send.key,
              );

        void write(
          () =>
            acts[ACT_KIND.AGENTS_CHAT_SEND]({
              agentId: send.agentId,
              text: send.text,
              clientKey: send.key,
              ...(chatLine?.attachments === undefined
                ? undefined
                : { attachments: chatLine.attachments }),
              ...(send.threadRoot === undefined ? undefined : { threadRoot: send.threadRoot }),
              retry: true,
            }),
          {
            went: BUZZ.LIGHT,
            inPlace: () => undefined,
            refused: (answer) =>
              "failure" in answer ? messageFailureWords(answer.failure) : undefined,
            unanswered: NOT_HEARD_BACK,
          },
        ).finally(() => setRetrying(send.key, false));

        return;
      }

      const line = undeliveredLine(send.key);
      const attachments = line?.attachments ?? [];

      if (send.startsThread === true) {
        const item = findWorkspaceInboxItem(inboxItems, send.itemId, undefined, send.taskId);

        if (item === undefined) {
          setRetrying(send.key, false);

          return;
        }

        let heard = true;

        void write(
          () =>
            acts[ACT_KIND.AGENTS_INBOX_START]({
              agentId: item.agentId,
              text: send.text,
              ...(attachments.length === 0 ? undefined : { attachments: [...attachments] }),
              clientKey: send.key,
              ...(workspaceId === undefined
                ? undefined
                : { from: { itemId: send.itemId, workspaceId, taskId: send.taskId } }),
            }).then(
              (answer) => {
                if ("failure" in answer) heard = answer.failure !== AGENT_CALL_FAILURE.UNANSWERED;

                return answer;
              },
              (cause: unknown) => {
                heard = actRefusalSentence(cause) !== undefined;
                throw cause;
              },
            ),
          {
            refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
            unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
            inPlace: (words) => {
              if (accountId === undefined) return;
              keepUndelivered(accountId, {
                key: send.key,
                taskId: send.taskId,
                itemId: send.itemId,
                text: send.text,
                attachments,
                files: attachments.length,
                at: send.at,
                why: heard ? words : UNHEARD_UNDELIVERED,
                startsThread: true,
              });
            },
            went: BUZZ.SUCCESS,
            done: () => dropUndelivered(send.key),
          },
        ).finally(() => setRetrying(send.key, false));

        return;
      }

      let heard = true;
      let failed: UndeliveredReply["failed"];

      void write(
        () =>
          acts[ACT_KIND.AGENTS_INBOX_MESSAGE]({
            itemId: send.itemId,
            text: send.text,
            ...(attachments.length === 0 ? undefined : { attachments: [...attachments] }),
            ...(send.answers === undefined ? undefined : { answers: send.answers }),
            ...(send.revision === undefined ? undefined : { revision: send.revision }),
            clientKey: send.key,
          }).then(
            (answer) => {
              if ("failure" in answer) {
                heard = answer.failure !== AGENT_CALL_FAILURE.UNANSWERED;
                failed = {
                  failure: answer.failure,
                  ...(answer.cause === undefined ? undefined : { cause: answer.cause }),
                };
              } else {
                heard = true;
                failed = undefined;
              }

              return answer;
            },
            (cause: unknown) => {
              heard = actRefusalSentence(cause) !== undefined;
              failed = undefined;
              throw cause;
            },
          ),
        {
          refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
          unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
          inPlace: (words) => {
            const state = queryClient.getQueryData(appStateQuery.queryKey);

            const queued =
              state !== undefined &&
              selectQueuedMessageSends(state).some((each) => each.key === send.key);

            if (!heard && queued) {
              dropUndelivered(send.key);

              return;
            }

            if (accountId === undefined) return;
            keepUndelivered(accountId, {
              key: send.key,
              taskId: send.taskId,
              itemId: send.itemId,
              text: send.text,
              attachments,
              files: send.files,
              ...(send.answers === undefined ? undefined : { answers: send.answers }),
              ...(send.revision === undefined ? undefined : { revision: send.revision }),
              at: send.at,
              why: heard ? words : UNHEARD_UNDELIVERED,
              ...(failed === undefined ? undefined : { failed }),
            });
          },
          went: send.answers === undefined ? BUZZ.LIGHT : BUZZ.SUCCESS,
          done: () => dropUndelivered(send.key),
        },
      ).finally(() => setRetrying(send.key, false));
    },
    [acts, write, queryClient, inboxItems, workspaceId, accountId, setRetrying],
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
