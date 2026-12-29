import type { SentListAnswerView } from "@repo/features/agent-view";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  DRAFTS_AND_SENT_WORDS,
  DRAFTS_SENT_WORDS,
  DRAFTS_TAB,
  DRAFTS_TAB_WORDS,
  type DraftsTab,
  sentDestination,
} from "@repo/features/drafts-sent-model";
import { keptFirst } from "@repo/features/kept-first";
import { agentPlace, inboxItemPlace, messagePlace } from "@repo/features/link-grammar";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { isManager } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems } from "@repo/host/app-state";
import { inboxItemAt } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  PAGE_FRAME,
  SKELETON_KIND,
  Skeleton,
  STATUS_TONE,
  Toolbar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  experimental_streamedQuery as streamedQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef } from "react";
import { askAct } from "../act.js";
import { DRAFT_PLACE, type KeptDraft, type ListedDraftPlace } from "../composer-drafts.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { unreadShown } from "../failure-report.js";
import { FeedCardSkeleton } from "../feed-card.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useSignedInAccountId } from "../settings/slack-config-token.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { inboxItemHomeQueryOptions } from "../tasks/agent-reads.js";
import { ChannelMessage } from "../tasks/channel-message.js";
import { useOpenManagerAsk } from "../tasks/manager-chat-ask.js";
import { PlaceSkillFiles } from "../tasks/place-skill-files.js";
import { usePlaceSkills } from "../tasks/repository-skills.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "../tasks/use-inbox-items.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useDraftsTab } from "../workspace-routes.js";
import { useShellPlaces } from "./desktop-shell.js";
import { DraftCard, SentCard } from "./draft-cards.js";
import { PhoneHead } from "./phone-head.js";
import { draftItemOf, useWorkspaceDrafts } from "./workspace-drafts.js";

const UNANSWERED: SentListAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };

const WORDS = DRAFTS_SENT_WORDS;

const TAB_WORDS = DRAFTS_TAB_WORDS;

function sentState(read: ReturnType<typeof useSentRead>): CollectionState {
  if (read.data === undefined)
    return read.isError ? COLLECTION_STATE.ERROR : COLLECTION_STATE.LOADING;

  if ("failure" in read.data) return COLLECTION_STATE.ERROR;

  return read.data.messages.length === 0 ? COLLECTION_STATE.EMPTY : COLLECTION_STATE.READY;
}

function useSentRead(workspaceId: string | undefined, shown: boolean) {
  const accountId = useSignedInAccountId();

  return useQuery({
    queryKey: [QUERY_ROOT.SENT, accountId, workspaceId],
    queryFn: streamedQuery({
      streamFn: () => {
        const read = { workspaceId: workspaceId ?? "" };

        return keptFirst({
          kept: () => askAct(ACT_KIND.SENT_LIST, { ...read, kept: true }),
          served: () => askAct(ACT_KIND.SENT_LIST, read),
        });
      },
      refetchMode: "replace",
      reducer: (_held, answer) => answer,
      initialValue: UNANSWERED,
    }),
    enabled: shown && workspaceId !== undefined && accountId !== undefined,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
  });
}

function DraftsTabs({
  tab,
  drafts,
  onTab,
}: {
  tab: DraftsTab;
  drafts: number;
  onTab: (tab: DraftsTab) => void;
}): React.JSX.Element {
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
    return <PhoneHead place="drafts" start={phoneStart} title={DRAFTS_AND_SENT_WORDS} end={null} />;
  }

  return (
    <div className="flex-none">
      <Toolbar title={DRAFTS_AND_SENT_WORDS} />
    </div>
  );
}

const SENT_SKELETON_CARDS = [
  { place: "10rem", lines: ["72%", "48%"] },
  { place: "8.5rem", lines: ["64%"] },
  { place: "11rem", lines: ["80%", "54%"] },
] as const;

const SKELETON_NAME = "6.5rem";

const SKELETON_TIME = "3.5rem";

function SentListSkeleton(): React.JSX.Element {
  return (
    <FeedList label={WORDS.READING_SENT}>
      {SENT_SKELETON_CARDS.map((card, at) => (
        <FeedCardSkeleton key={at} place={card.place}>
          <ChannelMessage
            avatar={<Skeleton kind={SKELETON_KIND.CIRCLE} width="var(--spacing-channel-avatar)" />}
            name={<Skeleton width={SKELETON_NAME} />}
            at={<Skeleton width={SKELETON_TIME} />}
          >
            {card.lines.map((width) => (
              <Skeleton key={width} width={width} />
            ))}
          </ChannelMessage>
        </FeedCardSkeleton>
      ))}
    </FeedList>
  );
}

function FeedList({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-block-gap py-block-gap">
      {children}
    </section>
  );
}

function useDraftEditor(
  tasks: TasksControl,
  inboxItems: AppInboxItems | undefined,
): (draft: KeptDraft<ListedDraftPlace>) => void {
  const openPlace = useOpenPlace();
  const openManagerAsk = useOpenManagerAsk(tasks);
  const { agents } = useTaskListCollections();
  const queryClient = useQueryClient();
  const opening = useRef(0);
  useEffect(() => {
    const held = opening;

    return () => {
      held.current += 1;
    };
  }, []);

  return ({ place }) => {
    opening.current += 1;
    const round = opening.current;
    const current = () => round === opening.current;

    if (place.kind === DRAFT_PLACE.INBOX) {
      const item = inboxItemAt(inboxItems, place);

      if (item !== undefined && openManagerAsk(item)) return;
      const agent = agents.get(place.agentId);

      if (agent !== undefined && isManager(agent)) {
        void queryClient.fetchQuery(inboxItemHomeQueryOptions(place.itemId)).then(
          (answer) => {
            if (!current()) return;
            tasks.agentView.onOpen(place.agentId);

            if ("failure" in answer || answer.messageId === undefined) return;
            tasks.onRevealMessage(messagePlace(place.agentId, place.taskId, answer.messageId));
          },
          () => {
            if (current()) tasks.agentView.onOpen(place.agentId);
          },
        );

        return;
      }

      if (agent === undefined) {
        const chatMessage = item === undefined ? undefined : chatAskMessage(item);

        if (chatMessage !== undefined) {
          tasks.agentView.onOpen(place.agentId);
          tasks.onRevealMessage(messagePlace(place.agentId, place.taskId, chatMessage));

          return;
        }

        void queryClient
          .fetchQuery(inboxItemHomeQueryOptions(place.itemId))
          .then((answer) => {
            if (!current()) return;

            if (!("failure" in answer) && answer.messageId !== undefined) {
              tasks.agentView.onOpen(place.agentId);
              tasks.onRevealMessage(messagePlace(place.agentId, place.taskId, answer.messageId));

              return;
            }

            openPlace?.(
              inboxItemPlace({
                itemId: place.itemId,
                taskId: place.taskId,
                agentId: place.agentId,
              }),
            );
          })
          .catch(() => {
            if (current())
              openPlace?.(
                inboxItemPlace({
                  itemId: place.itemId,
                  taskId: place.taskId,
                  agentId: place.agentId,
                }),
              );
          });

        return;
      }

      openPlace?.(
        inboxItemPlace({ itemId: place.itemId, taskId: place.taskId, agentId: place.agentId }),
      );

      return;
    }

    if (place.thread === undefined) {
      openPlace?.(agentPlace(place.agentId, place.taskId));

      return;
    }

    tasks.onOpenThread(place.agentId, place.thread);
  };
}

function DraftsList({
  workspaceId,
  tasks,
}: {
  workspaceId: string | undefined;
  tasks: TasksControl;
}): React.JSX.Element {
  const drafts = useWorkspaceDrafts(workspaceId);
  const inboxItems = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE));
  const edit = useDraftEditor(tasks, inboxItems);
  const openPlace = useOpenPlace();

  if (drafts.length === 0) {
    return (
      <EmptyState icon={<GLYPH.DRAFTS_AND_SENT />} title={WORDS.NO_DRAFTS}>
        {WORDS.NO_DRAFTS_LINE}
      </EmptyState>
    );
  }

  return (
    <FeedList label={WORDS.DRAFTS_LIST}>
      {drafts.map((draft) => (
        <DraftCard
          key={JSON.stringify(draft.place)}
          draft={draft}
          item={draftItemOf(inboxItems, draft.place)}
          onEdit={() => edit(draft)}
          onOpenAgent={() => openPlace?.(agentPlace(draft.place.agentId, draft.place.taskId))}
        />
      ))}
    </FeedList>
  );
}

function SentList({
  listed,
  tasks,
}: {
  listed: readonly SentRow[];
  tasks: Pick<TasksControl, "onOpenThread" | "agentView" | "onRevealMessage">;
}): React.JSX.Element {
  const openPlace = useOpenPlace();
  const { agents } = useTaskListCollections();

  const open = (sent: SentRow) => {
    const root = sent.threadRoot;

    if (sent.place === SENT_PLACE.CHAT && root !== null) {
      tasks.onOpenThread(sent.agentId, root);

      return;
    }

    if (sent.place === SENT_PLACE.ITEM && root !== null) {
      tasks.agentView.onOpen(sent.agentId);
      tasks.onRevealMessage(messagePlace(sent.agentId, sent.taskId, root), true);

      return;
    }

    const agent = agents.get(sent.agentId);
    const manager = agent !== undefined && isManager(agent);

    if (sent.place === SENT_PLACE.ITEM && manager) {
      tasks.agentView.onOpen(sent.agentId);

      return;
    }

    openPlace?.(sentDestination(sent, manager));
  };

  return (
    <FeedList label={WORDS.SENT_LIST}>
      {listed.map((sent) => {
        const agent = agents.get(sent.agentId);
        const manager = agent !== undefined && isManager(agent);

        return (
          <SentCard
            key={sent.id}
            sent={sent}
            link={sentDestination(sent, manager)}
            onOpen={() => open(sent)}
            onOpenAgent={() => openPlace?.(agentPlace(sent.agentId, sent.taskId))}
          />
        );
      })}
    </FeedList>
  );
}

export function DraftsPage({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const { tab, onTab } = useDraftsTab();
  const workspaceId = tasks.workspace?.id;
  const skills = usePlaceSkills(workspaceId, null);
  const sent = useSentRead(workspaceId, tab === DRAFTS_TAB.SENT);
  const drafts = useWorkspaceDrafts(workspaceId).length;
  const listed = sent.data !== undefined && "messages" in sent.data ? sent.data.messages : [];

  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <PlaceSkillFiles source={skills}>
          <CollectionPage
            frame={PAGE_FRAME.TOOLBAR}
            label={DRAFTS_AND_SENT_WORDS}
            subject={workspaceId}
            toolbar={<DraftsHead room={room} phoneStart={phoneStart} />}
            filters={<DraftsTabs tab={tab} drafts={drafts} onTab={onTab} />}
            state={tab === DRAFTS_TAB.DRAFTS ? COLLECTION_STATE.READY : sentState(sent)}
            loadingLabel={WORDS.READING_SENT}
            skeleton={<SentListSkeleton />}
            empty={
              <EmptyState icon={<GLYPH.DRAFTS_AND_SENT />} title={WORDS.NO_SENT}>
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
              <DraftsList workspaceId={workspaceId} tasks={tasks} />
            ) : (
              <SentList listed={listed} tasks={tasks} />
            )}
          </CollectionPage>
        </PlaceSkillFiles>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

export function DraftsPlace(): React.JSX.Element {
  const { tasks, room, phoneBack } = useShellPlaces();

  return (
    <PageFind page={FIND_PAGE.DRAFTS} active={tasks.shown}>
      <DraftsPage tasks={tasks} room={room} phoneStart={phoneBack} />
    </PageFind>
  );
}
