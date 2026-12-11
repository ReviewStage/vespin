import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { agentName } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  LIST_ROW_TITLE_LINES,
  List,
  ListRow,
  PAGE_FRAME,
  STATUS_TONE,
  TIME_LOOK,
  Time,
  Toolbar,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import {
  DRAFT_PLACE,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDraftCount,
  useListedDrafts,
} from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { DRAFTS_AND_SENT_WORDS } from "../history-titles.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useListedAgent } from "../tasks/use-workspace-agents.js";
import { useShellPlaces } from "./desktop-shell.js";
import { PhoneHead } from "./phone-head.js";

const DRAFTS_TAB = {
  DRAFTS: "drafts",
  SENT: "sent",
} as const;

type DraftsTab = (typeof DRAFTS_TAB)[keyof typeof DRAFTS_TAB];

const TAB_WORDS = {
  [DRAFTS_TAB.DRAFTS]: "Drafts",
  [DRAFTS_TAB.SENT]: "Sent",
} as const satisfies Record<DraftsTab, string>;

const WORDS = {
  TABS: "Drafts and sent messages",
  DRAFTS_LIST: "Drafts",
  SENT_LIST: "Sent messages",
  READING_SENT: "Reading your sent messages",
  NO_DRAFTS: "No drafts",
  NO_DRAFTS_LINE: "A message you start and leave unsent waits here.",
  NO_SENT: "Nothing sent yet",
  NO_SENT_LINE: "Your messages to agents and Managers in this workspace show here.",
  SENT_UNREAD: "Your sent messages could not be read.",
  AGENT: "Agent",
  THREAD_ON: "Thread on",
  REPLY_ON: "Reply on",
} as const;

const SENT_QUERY_KEY = "drafts-and-sent";

function agentPlace(agentId: string, taskId: string | null): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.AGENT, agentId }
    : { kind: LINK_DESTINATION.AGENT, taskId, agentId };
}

function messagePlace(agentId: string, taskId: string | null, messageId: string): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId }
    : { kind: LINK_DESTINATION.MESSAGE, taskId, agentId, messageId };
}

function itemPlace(agentId: string, taskId: string | null, itemId: string): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.INBOX_ITEM, agentId, itemId }
    : { kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId };
}

function draftDestination({ place }: KeptDraft<ListedDraftPlace>): LinkDestination {
  if (place.kind === DRAFT_PLACE.INBOX) return itemPlace(place.agentId, place.taskId, place.itemId);

  return place.thread === undefined
    ? agentPlace(place.agentId, place.taskId)
    : messagePlace(place.agentId, place.taskId, place.thread);
}

function sentDestination(sent: SentRow): LinkDestination {
  if (sent.place === SENT_PLACE.ITEM && sent.itemId !== null) {
    return itemPlace(sent.agentId, sent.taskId, sent.itemId);
  }

  const messageId = sent.threadRoot ?? sent.chatId;

  return messageId === null
    ? agentPlace(sent.agentId, sent.taskId)
    : messagePlace(sent.agentId, sent.taskId, messageId);
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function useAgentWords(agentId: string, title: string | null): string {
  const agent = useListedAgent(agentId);

  if (agent !== undefined) return agentName(agent);

  return title ?? WORDS.AGENT;
}

function useTaskWords(taskId: string | null, named: string | null): string | undefined {
  const task = useTaskListRow(useTaskListCollections().tasks, taskId ?? undefined);

  return task?.name ?? named ?? undefined;
}

function targetWords(agent: string, threaded: boolean, reply: boolean): string {
  if (reply) return `${WORDS.REPLY_ON} ${agent}`;

  return threaded ? `${WORDS.THREAD_ON} ${agent}` : agent;
}

function PlaceGlyph({ threaded }: { threaded: boolean }): React.JSX.Element {
  return threaded ? (
    <EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />
  ) : (
    <EntityGlyph kind={ENTITY_KIND.AGENT} />
  );
}

function DraftRow({
  draft,
  onOpen,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  onOpen: (place: LinkDestination) => void;
}): React.JSX.Element {
  const { place } = draft;
  const agent = useAgentWords(place.agentId, null);
  const task = useTaskWords(place.taskId, null);
  const reply = place.kind === DRAFT_PLACE.INBOX;
  const threaded = reply || place.thread !== undefined;

  return (
    <ListRow
      leading={<PlaceGlyph threaded={threaded} />}
      title={targetWords(agent, threaded, reply)}
      titleReplayMasked
      description={oneLine(draft.text)}
      descriptionReplayMasked
      meta={task}
      titleLines={LIST_ROW_TITLE_LINES.ONE}
      more={false}
      onPress={() => onOpen(draftDestination(draft))}
    />
  );
}

function SentMessageRow({
  sent,
  now,
  onOpen,
}: {
  sent: SentRow;
  now: number;
  onOpen: (place: LinkDestination) => void;
}): React.JSX.Element {
  const agent = useAgentWords(sent.agentId, sent.agentTitle);
  const task = useTaskWords(sent.taskId, sent.taskName);
  const reply = sent.place === SENT_PLACE.ITEM;
  const threaded = reply || sent.threadRoot !== null;
  const title = reply && sent.itemTitle !== null ? sent.itemTitle : undefined;

  return (
    <ListRow
      leading={<PlaceGlyph threaded={threaded} />}
      title={title ?? targetWords(agent, threaded, reply)}
      titleReplayMasked
      description={oneLine(sent.text)}
      descriptionReplayMasked
      foot={task}
      meta={<Time at={sent.sentAt} now={now} look={TIME_LOOK.SINCE} />}
      more={false}
      onPress={() => onOpen(sentDestination(sent))}
    />
  );
}

function sentState(read: ReturnType<typeof useSentRead>): CollectionState {
  if (read.data === undefined)
    return read.isError ? COLLECTION_STATE.ERROR : COLLECTION_STATE.LOADING;

  if ("failure" in read.data) return COLLECTION_STATE.ERROR;

  return read.data.messages.length === 0 ? COLLECTION_STATE.EMPTY : COLLECTION_STATE.READY;
}

function useSentRead(workspaceId: string | undefined, shown: boolean) {
  return useQuery({
    queryKey: [SENT_QUERY_KEY, ACT_KIND.SENT_LIST, workspaceId],
    queryFn: () => askAct(ACT_KIND.SENT_LIST, { workspaceId: workspaceId ?? "" }),
    enabled: shown && workspaceId !== undefined,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

function DraftsTabs({
  tab,
  onTab,
}: {
  tab: DraftsTab;
  onTab: (tab: DraftsTab) => void;
}): React.JSX.Element {
  const drafts = useListedDraftCount();

  const tabs = [
    {
      value: DRAFTS_TAB.DRAFTS,
      label: TAB_WORDS[DRAFTS_TAB.DRAFTS],
      count: drafts === 0 ? undefined : [{ text: String(drafts), tone: STATUS_TONE.NEUTRAL }],
    },
    { value: DRAFTS_TAB.SENT, label: TAB_WORDS[DRAFTS_TAB.SENT] },
  ] as const;

  return (
    <ChoiceBar<DraftsTab>
      label={WORDS.TABS}
      items={tabs}
      value={tab}
      look={CHOICE_BAR_LOOK.UNDERLINE}
      onChange={onTab}
    />
  );
}

function DraftsHead({
  room,
  phoneStart,
}: {
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  if (room === SHELL_ROOM.NARROW) {
    return (
      <PhoneHead
        place="drafts"
        start={phoneStart}
        title={DRAFTS_AND_SENT_WORDS}
        titleReplayUnmasked
        end={null}
      />
    );
  }

  return (
    <div className="flex-none">
      <Toolbar title={DRAFTS_AND_SENT_WORDS} titleReplayUnmasked />
    </div>
  );
}

function DraftsList({ onOpen }: { onOpen: (place: LinkDestination) => void }): React.JSX.Element {
  const drafts = useListedDrafts();

  if (drafts.length === 0) {
    return (
      <EmptyState icon={<GLYPH.DRAFTS_AND_SENT />} title={WORDS.NO_DRAFTS} replayUnmasked>
        {WORDS.NO_DRAFTS_LINE}
      </EmptyState>
    );
  }

  return (
    <List label={WORDS.DRAFTS_LIST}>
      {drafts.map((draft) => (
        <DraftRow key={JSON.stringify(draft.place)} draft={draft} onOpen={onOpen} />
      ))}
    </List>
  );
}

function DraftsPage({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const [tab, setTab] = useState<DraftsTab>(DRAFTS_TAB.DRAFTS);
  const workspaceId = tasks.workspace?.id;
  const sent = useSentRead(workspaceId, tab === DRAFTS_TAB.SENT);
  const now = useMinute();
  const openPlace = useOpenPlace();
  const onOpen = (place: LinkDestination) => openPlace?.(place);
  const listed = sent.data !== undefined && "messages" in sent.data ? sent.data.messages : [];

  return (
    <ReplayUnmask>
      <CollectionPage
        frame={PAGE_FRAME.TOOLBAR}
        label={DRAFTS_AND_SENT_WORDS}
        subject={workspaceId}
        toolbar={<DraftsHead room={room} phoneStart={phoneStart} />}
        filters={<DraftsTabs tab={tab} onTab={setTab} />}
        state={tab === DRAFTS_TAB.DRAFTS ? COLLECTION_STATE.READY : sentState(sent)}
        loadingLabel={WORDS.READING_SENT}
        empty={
          <EmptyState icon={<GLYPH.DRAFTS_AND_SENT />} title={WORDS.NO_SENT} replayUnmasked>
            {WORDS.NO_SENT_LINE}
          </EmptyState>
        }
        error={
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.SENT_READ)}
            onRetry={() => void sent.refetch()}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {WORDS.SENT_UNREAD}
          </ErrorState>
        }
      >
        {tab === DRAFTS_TAB.DRAFTS ? (
          <DraftsList onOpen={onOpen} />
        ) : (
          <List label={WORDS.SENT_LIST}>
            {listed.map((each) => (
              <SentMessageRow key={each.id} sent={each} now={now} onOpen={onOpen} />
            ))}
          </List>
        )}
      </CollectionPage>
    </ReplayUnmask>
  );
}

export function DraftsPlace(): React.JSX.Element {
  const { tasks, room, phoneAccount } = useShellPlaces();

  return <DraftsPage tasks={tasks} room={room} phoneStart={phoneAccount} />;
}
