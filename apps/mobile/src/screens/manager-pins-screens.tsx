import { markersAsNames } from "@repo/features/file-marker";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type FeedManagerThread,
  feedEntryStoredTitle,
  feedEntryTitle,
  pinnedFeedEntries,
} from "@repo/features/inbox-feed-model";
import {
  agentInboxGroups,
  INBOX_LINE,
  INBOX_NOT_READ,
  type InboxAnyHolder,
  inboxLineKind,
  inboxMemberName,
} from "@repo/features/inbox-list-model";
import { iosChatThreadRoute } from "@repo/features/ios-app-links";
import { isChatPinned, MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { CHAT_PINS_TAB_WORDS, repliesWords } from "@repo/features/manager-chat-view";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { plainWords } from "@repo/features/plain-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import {
  EmptyState,
  FacesAtRest,
  FailedReadRow,
  GLYPH,
  LIST_LOOK,
  type PreviewMessage,
  RowForEach,
  RowList,
  Screen,
  ThreadLinkRow,
  TRY_AGAIN_WORDS,
  threadPreview,
  useMinute,
} from "@repo/ui-native";

import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import type { ManagerViews } from "../agents/manager-views.js";
import { useManagerPins } from "../agents/use-manager-pins.js";
import { useAppState } from "../host/use-app-state.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useInboxStanding } from "../inbox/inbox-standing.js";
import { useTitleLinkNames } from "../inbox/preview-link-names.js";
import { useInboxItemsRetry } from "../inbox/use-inbox-feed.js";
import { useSendsDrawnOnRows } from "../inbox/use-thread-answer.js";
import { useMemberPictures } from "../member-pictures.js";
import { useOnOwnTab } from "../tab-route.js";
import { FeedNotRead } from "./feed-not-read.js";
import { useAgentLabel } from "./inbox-screens.js";
import { ManagerViewBar } from "./manager-view-bar.js";

type PinnedThread = FeedManagerThread<InboxAnyHolder, InboxRow>;

const PINS_TITLE = MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS];

const PINS_WORDS = {
  READING: loadingWords("the pinned threads"),
  FAILED: readFailedWords("the pinned threads"),
} as const;

const NO_THREADS: readonly ManagerThreadView[] = [];

function pinsOf({ root, askedEarlier, replies }: ManagerThreadView): ManagerThreadMessage[] {
  return [root, ...askedEarlier, ...replies].filter(isChatPinned);
}

function pinnedRoute({ thread }: PinnedThread): string {
  return iosChatThreadRoute(thread.agentId, thread.rootId, pinsOf(thread).at(-1)?.id);
}

function PinnedThreadRow({
  entry,
  readerId,
}: {
  readonly entry: PinnedThread;
  readonly readerId: string | undefined;
}) {
  const { thread, asks } = entry;
  const manager = useAgentLabel(thread.agentId);
  const pictureOf = useMemberPictures();
  const links = useTitleLinkNames(feedEntryStoredTitle(entry) ?? "");
  const title = feedEntryTitle(entry, links) ?? PINS_TITLE;
  const ask = asks.at(-1)?.item;

  const pins = pinsOf(thread).map((message): PreviewMessage => {
    const agent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
    const userId = message.authorUserId ?? undefined;

    return {
      id: message.id,
      writer: agent
        ? manager
        : {
            id: userId,
            name:
              userId === undefined
                ? message.authorName
                : inboxMemberName({ userId, name: message.authorName }, readerId),
            picture: pictureOf(userId),
          },
      agent: agent ? manager : undefined,
      at: message.createdAt,
      words: plainWords(markersAsNames(message.text)),
    };
  });

  const reply = pins.findLast(({ id, words }) => id !== thread.root.id && words !== "");
  const rootLine = thread.replyCount > 0 ? repliesWords(thread.replyCount) : pins[0]?.writer.name;

  return (
    <ThreadLinkRow
      id={entry.key}
      title={title}
      holder={
        reply === undefined ? (rootLine ?? manager.name) : `${reply.writer.name}: ${reply.words}`
      }
      line={ask === undefined ? INBOX_LINE.SAID : inboxLineKind(ask)}
      needsYou={entry.need !== undefined}
      unread={entry.unread}
      done={false}
      at={entry.activityAt}
      due={entry.remindAt}
      preview={threadPreview({ title, messages: pins.filter(({ words }) => words !== "") })}
    />
  );
}

function pinsEmpty(standing: HeldStanding, retry: () => void) {
  if (standing === HELD_STANDING.NEVER)
    return <EmptyState title={PINS_WORDS.READING} symbol={GLYPH.PIN} loading />;

  if (standing === HELD_STANDING.NEVER_FAILED) {
    return <FeedNotRead title={PINS_WORDS.FAILED} onRetry={retry} />;
  }

  return <EmptyState title={CHAT_PINS_TAB_WORDS.EMPTY_TITLE} symbol={GLYPH.PIN} />;
}

function usePinnedEntries(
  managerId: string,
  threads: readonly ManagerThreadView[],
  readerId: string | undefined,
) {
  const reach = useMemo(
    (): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId: managerId }),
    [managerId],
  );

  const { groups: rows, read } = useInboxGroupsRead(undefined, reach);
  const groups = useSendsDrawnOnRows(rows);
  const now = useMinute();

  const entries = useMemo(
    () =>
      pinnedFeedEntries({
        groups: agentInboxGroups(groups, managerId),
        threads,
        readerId,
        now,
        managerId,
      }),
    [groups, threads, readerId, now, managerId],
  );

  return { entries, inboxRead: read };
}

export function ManagerPinsList({
  id,
  views,
}: {
  readonly id: string;
  readonly views?: ManagerViews | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { threads = NO_THREADS, standing, retry } = useManagerPins(id);
  const readerId = useAppState(selectAccountId);
  const { entries, inboxRead } = usePinnedEntries(id, threads, readerId);
  const inbox = useInboxStanding(inboxRead);
  const retryInbox = useInboxItemsRetry();

  const refresh = useCallback(async () => {
    await Promise.all([retryInbox(), retry()]);
  }, [retryInbox, retry]);

  const open = (key: string) => {
    const entry = entries.find((each) => each.key === key);

    if (entry !== undefined) router.push(onOwnTab(pinnedRoute(entry)));
  };

  return (
    <FacesAtRest>
      <ManagerViewBar agentId={id} words={PINS_TITLE} views={views} />
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          onSelect={open}
          onRefresh={refresh}
          empty={entries.length > 0 ? undefined : pinsEmpty(standing, () => void retry())}
        >
          {entries.length > 0 && inbox === HELD_STANDING.NEVER_FAILED ? (
            <FailedReadRow
              label={INBOX_NOT_READ}
              act={TRY_AGAIN_WORDS}
              onPress={() => void retryInbox()}
            />
          ) : null}
          <RowForEach data={entries} keyOf={(entry) => entry.key}>
            {(entry) => <PinnedThreadRow entry={entry} readerId={readerId} />}
          </RowForEach>
        </RowList>
      </Screen>
    </FacesAtRest>
  );
}

export function ManagerPinsScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();

  return <ManagerPinsList id={id} />;
}
