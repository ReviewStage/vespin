import { pinnedFeedEntries } from "@repo/features/inbox-feed-model";
import { agentInboxGroups, INBOX_NOT_READ } from "@repo/features/inbox-list-model";
import { CHAT_PINS_TAB_WORDS } from "@repo/features/manager-chat-view";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import {
  BUTTON_LOOK,
  EmptyState,
  FacesAtRest,
  FEED_CARD_LOOK,
  GLYPH,
  Screen,
  TRY_AGAIN_WORDS,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo } from "react";
import type { ManagerViews } from "../agents/manager-views.js";
import { useManagerPins } from "../agents/use-manager-pins.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useInboxStanding } from "../inbox/inbox-standing.js";
import { useEntriesKept, useInboxItemsRetry } from "../inbox/use-inbox-feed.js";
import { useSendsDrawnOnRows } from "../inbox/use-thread-answer.js";
import { useLater } from "../later/use-later.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { InboxFeedList } from "./inbox-feed.js";
import { useRemind } from "./inbox-remind.js";
import { AgentFeedBar } from "./inbox-screens.js";

const PINS_TITLE = MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS];

const PINS_WORDS = {
  READING: loadingWords("the pinned threads"),
  FAILED: readFailedWords("the pinned threads"),
} as const;

const NO_THREADS: readonly ManagerThreadView[] = [];

const opensNoItem = (): void => undefined;

function PinsEmpty({
  standing,
  retry,
}: {
  readonly standing: HeldStanding;
  readonly retry: () => void;
}) {
  if (standing === HELD_STANDING.NEVER)
    return <EmptyState title={PINS_WORDS.READING} symbol={GLYPH.PIN} loading />;

  if (standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={PINS_WORDS.FAILED}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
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

  return { entries: useEntriesKept(entries), inboxRead: read };
}

export function ManagerPinsList({
  id,
  views,
}: {
  readonly id: string;
  readonly views?: ManagerViews | undefined;
}) {
  const { threads = NO_THREADS, standing, retry } = useManagerPins(id);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const { entries, inboxRead } = usePinnedEntries(id, threads, readerId);
  const inbox = useInboxStanding(inboxRead);
  const retryInbox = useInboxItemsRetry();
  const workspaceId = useAgentRow(id)?.workspaceId;
  const { removeDue } = useRemind();
  const later = useLater();
  const sections = useMemo(() => [{ key: MANAGER_VIEW.CHAT_PINS, entries }], [entries]);

  const refresh = useCallback(async () => {
    await Promise.all([retryInbox(), retry()]);
  }, [retryInbox, retry]);

  return (
    <FacesAtRest>
      <AgentFeedBar agentId={id} words={PINS_TITLE} views={views} />
      <Screen>
        <InboxFeedList
          sections={sections}
          readerId={readerId}
          workspaceId={workspaceId}
          onOpenItem={opensNoItem}
          onRefresh={refresh}
          empty={
            entries.length > 0 ? undefined : (
              <PinsEmpty standing={standing} retry={() => void retry()} />
            )
          }
          later={later}
          removeDue={removeDue}
          failure={
            inbox === HELD_STANDING.NEVER_FAILED && entries.length > 0
              ? { label: INBOX_NOT_READ, act: TRY_AGAIN_WORDS, onPress: () => void retryInbox() }
              : undefined
          }
          look={FEED_CARD_LOOK.THREAD}
        />
      </Screen>
      {later.sheet}
    </FacesAtRest>
  );
}

export function ManagerPinsScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();

  return <ManagerPinsList id={id} />;
}
