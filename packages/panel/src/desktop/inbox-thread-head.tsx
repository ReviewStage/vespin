import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { DeckCard } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  type FeedManagerThread,
  type FeedTaskThread,
} from "@repo/features/inbox-feed-model";
import { holderTask, type InboxAnyHolder, type InboxGroup } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { PATH_OPENS } from "@repo/features/words";
import { OneLine, QuietWords } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { type ReactNode, useRef } from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useCopyLink } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { deckCardLater } from "../tasks/inbox-deck-done.js";
import {
  type FeedTasks,
  type InboxThreadTabKey,
  useInboxThreadHeld,
  useItemPlace,
} from "../tasks/inbox-feed.js";
import { laterEntry, useLaterPicker } from "../tasks/inbox-remind.js";
import { ThreadSlackMark } from "../tasks/manager-chat-threads.js";
import { useManagerNameOf } from "../tasks/manager-name.js";
import { useItemLaters, useMessageLaters } from "../tasks/message-later.js";
import { useFeedTitle } from "../tasks/stored-title.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuAction, MenuEntry } from "./action-menu.js";
import { PhoneBack, PhoneHead, PlaceMore, type TaskHeadBack } from "./phone-head.js";

type ThreadEntry = DeckCard<InboxAnyHolder, InboxRow>;

interface HeadProps {
  readonly tasks: FeedTasks;
  readonly agents: AgentsControl;
  readonly back: TaskHeadBack;
}

interface ThreadSettle {
  readonly label: string;
  readonly onSettle: () => void;
}

interface EntryHeadProps<Entry> extends HeadProps {
  readonly entry: Entry;
  readonly settle: ThreadSettle | undefined;
}

export function InboxThreadHead({
  workspaceId,
  ...props
}: HeadProps & {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly workspaceId: string | undefined;
  readonly tab: InboxThreadTabKey;
}): React.JSX.Element {
  return workspaceId === undefined ? (
    <UnlistedHead back={props.back} />
  ) : (
    <FoundHead {...props} workspaceId={workspaceId} />
  );
}

function UnlistedHead({ back }: Pick<HeadProps, "back">): React.JSX.Element {
  return (
    <PhoneHead
      place="thread"
      start={<PhoneBack back={back} />}
      title={TAB_WORDS.THREAD}
      end={null}
    />
  );
}

function FoundHead({
  tasks,
  agents,
  groups,
  workspaceId,
  tab,
  back,
}: HeadProps & {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly workspaceId: string;
  readonly tab: InboxThreadTabKey;
}): React.JSX.Element {
  const { entry, settle } = useInboxThreadHeld({ tasks, groups, workspaceId, tab });

  if (entry === undefined) return <UnlistedHead back={back} />;

  return entry.kind === FEED_ENTRY.TASK_THREAD ? (
    <ItemHead
      key={entry.key}
      entry={entry}
      settle={settle}
      tasks={tasks}
      agents={agents}
      back={back}
    />
  ) : (
    <ManagerHead
      key={entry.key}
      entry={entry}
      settle={settle}
      tasks={tasks}
      agents={agents}
      back={back}
    />
  );
}

function ItemHead({
  entry,
  settle,
  tasks,
  back,
}: EntryHeadProps<FeedTaskThread<InboxAnyHolder, InboxRow>>): React.JSX.Element {
  const task = holderTask(entry.holder);

  return (
    <EntryHead
      entry={entry}
      settle={settle}
      back={back}
      place={useItemPlace(entry.holder, tasks)}
      open={
        task === undefined
          ? openAgent(tasks, entry.item.agentId)
          : {
              label: PATH_OPENS.TASK,
              icon: <EntityGlyph kind={ENTITY_KIND.PLAN} />,
              onSelect: () => tasks.onShowTask(task.id),
            }
      }
      link={{ kind: LINK_DESTINATION.INBOX_ITEM, itemId: entry.item.id }}
    />
  );
}

function ManagerHead({
  entry,
  settle,
  tasks,
  agents,
  back,
}: EntryHeadProps<FeedManagerThread<InboxAnyHolder, InboxRow>>): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const { agentId, rootId, managerTitle } = entry.thread;
  const manager = useTaskListRow(useTaskListCollections().agents, agentId);

  const place = manager === undefined ? (managerTitle ?? "") : nameOf(manager, agents.models);

  return (
    <EntryHead
      entry={entry}
      settle={settle}
      back={back}
      place={place}
      mark={<ThreadSlackMark agentId={agentId} root={rootId} />}
      open={openAgent(tasks, agentId)}
      link={{ kind: LINK_DESTINATION.MESSAGE, agentId, messageId: rootId }}
    />
  );
}

function openAgent(tasks: FeedTasks, agentId: string): MenuAction {
  return {
    label: PATH_OPENS.AGENT,
    icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
    onSelect: () => tasks.agentView.onOpen(agentId),
  };
}

function EntryHead({
  entry,
  settle,
  back,
  place,
  mark,
  open,
  link,
}: {
  entry: ThreadEntry;
  settle: ThreadSettle | undefined;
  back: TaskHeadBack;
  place: string;
  mark?: ReactNode;
  open: MenuAction;
  link: LinkDestination;
}): React.JSX.Element {
  const title = useFeedTitle(entry)?.words ?? TAB_WORDS.THREAD;
  const copyLink = useCopyLink();

  const later = deckCardLater(entry, {
    itemLaters: useItemLaters(),
    messageLaters: useMessageLaters(),
  });

  const room = useRef<HTMLElement | null>(document.body);
  const picker = useLaterPicker(room);

  const groups = (opener: HTMLElement): MenuEntry[][] => [
    [open],
    [
      ...(copyLink === undefined
        ? []
        : [commandAction(PANEL_COMMAND.COPY_LINK, () => copyLink(link), undefined)]),
      ...(settle === undefined
        ? []
        : [{ label: settle.label, icon: <GLYPH.RESOLVED />, onSelect: settle.onSettle }]),
      ...(later === undefined
        ? []
        : [laterEntry(later, () => picker.pick(opener, later.onLater, later.at))]),
    ],
  ];

  return (
    <>
      <PhoneHead
        place="thread"
        start={<PhoneBack back={back} />}
        title={title}
        titleReplayMasked
        tag={
          <QuietWords>
            <OneLine words={place}>
              <ReplayPrivate>{place}</ReplayPrivate>
            </OneLine>
            {mark}
          </QuietWords>
        }
        end={<PlaceMore thing={TAB_WORDS.THREAD} shown groups={groups} />}
      />
      {picker.popover}
    </>
  );
}
