import { inboxRowOf, inboxRowsOf } from "@repo/features/inbox-digest";
import {
  EVERYONES,
  INBOX_SHOW,
  INBOX_WHOSE,
  type InboxAnyHolder,
  type InboxListed,
  inboxAtNow,
  inboxCounts,
  inboxGroup,
  inboxItemAtNow,
  listedItems,
  NOTHING_HERE,
  postedBy,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { searchTokens } from "@repo/features/search-tokens";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { BackButton, FILL_ELEMENT, Fill, Toolbar, useMinute } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMemo, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useBackOr } from "../places/narrow-backs.js";
import { useInboxResolver } from "../tasks/inbox-close.js";
import {
  INBOX_COLUMNS,
  INBOX_VIEW,
  INBOX_VIEW_ITEMS,
  useInboxColumns,
} from "../tasks/inbox-columns.js";
import { InboxList, InboxListNote, InboxPaneEmpty } from "../tasks/inbox-list.js";
import { useInboxPager } from "../tasks/inbox-pager.js";
import { INBOX_PANE_ACTIONS, InboxPane, type InboxPaneDoors } from "../tasks/inbox-pane.js";
import { useItemLaters } from "../tasks/message-later.js";
import { type AgentsSource, useTaskAgents } from "../tasks/use-agents.js";
import { useHeldInboxList } from "../tasks/use-held-inbox-list.js";
import { useInboxReadMarks, useNodOnOpen, useReadOnOpen } from "../tasks/use-inbox-read-marks.js";
import { searchWordsOf, useKeptSearchWords } from "../tasks/use-kept-search-words.js";
import type { TaskInboxControl } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { paneDoors, startedThreads } from "./desktop-inbox.js";
import { useInboxViewChoices } from "./folded-groups.js";

const TRANSCRIPT = { LABEL: "Transcript", PLACE: "transcript" } as const;

const AGENT_LISTS = { show: INBOX_SHOW.ALL, whose: EVERYONES } as const;

function agentPaneDoors(
  tasks: TasksControl,
  listed: InboxListed<InboxAnyHolder>,
  agentId: string,
  onBack: () => void,
): InboxPaneDoors {
  const doors = paneDoors(tasks, listed.holder, {
    panelFor: tasks.activeTaskId,
    openPlace: (_place, elsewhere) => elsewhere(),
  });

  return {
    ...doors,
    onOpenAgent: (each) => (each === agentId ? onBack() : doors.onOpenAgent(each)),
  };
}

export function AgentThreads({
  agentId,
  holder,
  tasks,
  agentsOf,
  inbox,
  chosen,
  shown,
  active,
  onChoose,
  onOpenElsewhere,
  onBack,
  tabbed,
}: {
  agentId: string;
  holder: InboxAnyHolder;
  tasks: TasksControl;
  agentsOf: AgentsSource;
  inbox: TaskInboxControl;
  chosen: string | undefined;
  shown: boolean;
  active: boolean;
  onChoose: (itemId: string | undefined) => void;
  onOpenElsewhere?: ((item: Pick<InboxItem, "key">) => boolean) | undefined;
  onBack: () => void;
  tabbed?: boolean | undefined;
}): React.JSX.Element {
  const { me } = tasks;
  const agents = useTaskAgents(agentsOf);
  const { open, settled } = inbox.board;
  const now = useMinute();

  const posted = useMemo(
    () => [...open, ...settled].filter(postedBy(agentId)),
    [open, settled, agentId],
  );

  const whole = useMemo(() => new Map(posted.map((item) => [item.id, item])), [posted]);

  const standing = useMemo(
    () => inboxAtNow([inboxGroup(holder, inboxRowsOf(posted))], now),
    [holder, posted, now],
  );

  const choices = useInboxViewChoices();
  const { show, whose } = tabbed === true ? choices : AGENT_LISTS;
  const [query, setQuery] = useState("");
  const tokens = useMemo(() => searchTokens(query), [query]);

  const kept = useKeptSearchWords(query, true);

  const search = useMemo(
    () => ({ tokens, wordsOf: searchWordsOf(kept, (itemId) => whole.get(itemId)) }),
    [tokens, kept, whole],
  );

  const filter = useMemo(() => ({ show, whose, search, readerId: me }), [show, whose, search, me]);

  const { list, steps, onPointing } = useHeldInboxList(standing, filter, chosen, shown);
  const listedRows = useMemo(() => listedItems(list), [list]);

  const listed = useMemo(
    () => listedItems(steps).find(({ item }) => item.id === chosen),
    [steps, chosen],
  );

  const counts = useMemo(() => inboxCounts(standing, me, whose), [standing, me, whose]);
  const searched = tokens.length > 0 ? query : undefined;

  const filteredOut =
    tabbed === true &&
    searched === undefined &&
    listedRows.length === 0 &&
    (show !== INBOX_SHOW.ALL || whose.kind !== INBOX_WHOSE.EVERYONE) &&
    standing.some(({ items }) => items.length > 0);

  const backOr = useBackOr();

  const columns = useInboxColumns(shown ? listed?.item.id : undefined, {
    onClear: () => backOr(() => onChoose(undefined)),
  });

  const choose = (each: InboxListed<InboxAnyHolder>) => {
    if (onOpenElsewhere?.(each.item) === true) return;
    columns.onOpen(each.item.id);
    onChoose(each.item.id);
  };

  const step = (each: InboxListed<InboxAnyHolder>) => {
    columns.onStep();
    onChoose(each.item.id);
  };

  const pager = useInboxPager(steps, list, chosen, step, { shown: active });
  useAppCommand(APP_COMMAND.EXIT_AGENT_THREADS, active && tabbed !== true ? onBack : undefined);
  const marks = useInboxReadMarks({ workspaceId: tasks.workspace?.id, readerId: me });
  const laters = useItemLaters();
  const resolveItems = useInboxResolver();
  const opened = active && columns.shown !== INBOX_COLUMNS.LIST ? listed : undefined;
  useReadOnOpen({
    shown: opened?.item,
    chosen: listed?.item,
    active,
    marks,
  });
  const shownWhole = listed === undefined ? undefined : whole.get(listed.item.id);

  const shownItem = useMemo(
    () => (shownWhole === undefined ? undefined : inboxItemAtNow(shownWhole, now)),
    [shownWhole, now],
  );

  useNodOnOpen({ shown: opened, readerId: me, control: inbox });

  const head =
    tabbed === true
      ? { shown: active, view: choices, search: { query, onQuery: setQuery }, bare: true }
      : {
          shown: active,
          view: undefined,
          lead: (
            <ReplayUnmask>
              <BackButton
                label={TRANSCRIPT.LABEL}
                place={TRANSCRIPT.PLACE}
                command={APP_COMMAND.EXIT_AGENT_THREADS}
                onBack={onBack}
              />
            </ReplayUnmask>
          ),
        };

  return (
    <Fill as={FILL_ELEMENT.SECTION} className="agent-threads" data-popover-room="">
      <div className={INBOX_VIEW} ref={columns.ref} data-columns={columns.shown}>
        <InboxList
          view={list}
          chosen={chosen}
          columns={columns.shown}
          rows={columns.rows}
          head={head}
          models={agents.models}
          readerId={me}
          note={
            <InboxListNote
              failed={inbox.failed}
              reading={inbox.reading}
              empty={listedRows.length === 0}
              alone={columns.shown === INBOX_COLUMNS.LIST}
              filteredOut={filteredOut ? choices : undefined}
              counts={counts}
              onList={columns.onList}
              onRetry={inbox.onRetry}
              searched={searched}
              none={NOTHING_HERE}
            />
          }
          onChoose={choose}
          onMark={(each, unread, saying) => marks.onMark(each.item, unread, saying)}
          onClose={resolveItems}
          laters={laters}
          onPointing={onPointing}
        />
        {listed === undefined || shownItem === undefined ? (
          <section className={INBOX_VIEW_ITEMS} hidden={columns.shown !== INBOX_COLUMNS.BOTH}>
            <Toolbar />
            {inbox.failed || inbox.reading ? null : (
              <InboxPaneEmpty listed={listedRows.length} none={NOTHING_HERE} />
            )}
          </section>
        ) : (
          <InboxPane
            holder={listed.holder}
            item={shownItem}
            control={inbox}
            agents={agents}
            hidden={columns.shown === INBOX_COLUMNS.LIST}
            onBack={columns.onBack}
            pager={columns.shown === INBOX_COLUMNS.ITEM ? pager : undefined}
            within
            actionsAt={tabbed === true ? INBOX_PANE_ACTIONS.SUBJECT : INBOX_PANE_ACTIONS.BAR}
            newThread={
              tasks.signedIn
                ? startedThreads(agents.startInboxThread, (_item, itemId) => onChoose(itemId))
                : undefined
            }
            doors={{
              ...agentPaneDoors(tasks, listed, agentId, onBack),
              onMark: (item, unread) => marks.onMark(inboxRowOf(item), unread),
              onClose: resolveItems,
              laters,
            }}
          />
        )}
      </div>
    </Fill>
  );
}
