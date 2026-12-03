import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxFields, InboxRow } from "@repo/features/inbox-digest";
import { inboxShownTicks } from "@repo/features/inbox-draft";
import {
  EVERYONES,
  holderName,
  INBOX_FEED_EMPTY,
  INBOX_NOT_READ,
  INBOX_RUN,
  INBOX_RUN_LABEL,
  INBOX_SCOPES,
  INBOX_SHOW,
  INBOX_SHOW_EMPTY,
  INBOX_SHOW_LABEL,
  INBOX_VIEW_WORDS,
  INBOX_WHOSE,
  type InboxAnyHolder,
  type InboxCounts,
  type InboxListed,
  type InboxListView,
  type InboxPinnedRun,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  inboxLineKind,
  inboxPinnedRuns,
  inboxPreviewHeard,
  inboxScopeInstead,
  inboxShownItems,
  isDone,
  isUnread,
  listedItems,
  MARK_ALL_READ,
  MINE,
  narrowedByWhose,
  OLDER_INBOX_NOT_READ,
  READING_INBOX,
  READING_OLDER_INBOX,
  SEARCH_INBOX,
  SEARCHING_OLDER_INBOX,
} from "@repo/features/inbox-list-model";
import { INBOX_STATUS, inboxAddressedTo } from "@repo/features/inbox-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { cardTitle } from "@repo/features/plain-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskStatus } from "@repo/features/task-wire";
import {
  CHOOSE_AN_ITEM_WORDS,
  countWords,
  noMatchWords,
  selectedWords,
  TERM,
} from "@repo/features/words";
import { INTRO } from "@repo/settings";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  CHIP_LOOK,
  Chip,
  ChipName,
  EmptyState,
  type EmptyStateAction,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  GROUP_HEAD,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupHeader,
  IconButton,
  INSET,
  joinRefs,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_ROW_INK,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
  MENU_ITEM_MARK,
  NAV_COUNT_SHOWN,
  NewAboveFrame,
  NOTE_LINE_LOOK,
  NoteLine,
  PaneBar,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  RowHint,
  RowHintOptions,
  reachedKey,
  ScrollArea,
  SearchField,
  type SelectionAct,
  SelectionBar,
  SelectionPicker,
  SelectionRegion,
  SelectionToolbar,
  Shortcut,
  Skeleton,
  SkeletonRegion,
  Stack,
  selectionMenu,
  TEXT_VARIANT,
  Text,
  TOOLBAR_INSET,
  Toolbar,
  Tooltip,
  UnreadMark,
  useMenu,
  useResizeEdge,
  useRovingKeys,
  VISUALLY_HIDDEN_ELEMENT,
  VisuallyHidden,
} from "@repo/ui";
import { actorName, personActor } from "@repo/ui/actor-model";
import {
  CheckCheckIcon,
  GLYPH,
  InboxIcon,
  PinIcon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "@repo/ui/virtual-rows";
import {
  memo,
  type RefObject,
  startTransition,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import {
  holdsPicks,
  type InboxRowDraft,
  rowDrafted,
  rowPicks,
  useInboxRowDrafts,
} from "../composer-drafts.js";
import { ActionMenu, type MenuAction, type MenuEntry, rowMenu } from "../desktop/action-menu.js";
import {
  INBOX_LIST_WIDTH,
  type InboxOrderChoices,
  type InboxScopeChoices,
  type InboxWhoseChoice,
  useInboxListWidth,
} from "../desktop/folded-groups.js";
import {
  type MenuAsk,
  PhoneHead,
  PlaceMore,
  phoneFindGroups,
  useAskedMenu,
  useMenuAsk,
} from "../desktop/phone-head.js";
import { groupCount } from "../desktop/sidebar-fold.js";
import { type TabActionGroups, useTabActions } from "../desktop/strip-tabs.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HolderGlyph } from "../entities/holder-glyph.js";
import { unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { PEOPLE_FILTER, PEOPLE_FILTER_WORDS, peopleFilterActions } from "../member-rows.js";
import { PageIntro } from "../page-intro.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { LineWords } from "./file-chips.js";
import type { InboxResolver } from "./inbox-close.js";
import {
  INBOX_COLUMNS,
  type InboxColumnsShown,
  type InboxRowPresses,
  listHeadControl,
  VIEW_OPTIONS,
} from "./inbox-columns.js";
import { INBOX_ITEM_KEYS, inboxItemSubject, useInboxItemActions } from "./inbox-item-actions.js";
import {
  addressedWords,
  InboxItemCard,
  InboxItemMarks,
  inboxLineGlyph,
  useInboxStanding,
} from "./inbox-item-parts.js";
import { useInboxLinePieces } from "./inbox-message.js";
import { type InboxReminder, useRemindMany } from "./inbox-remind.js";
import { useInboxRowActs } from "./inbox-row-acts.js";
import { type InboxListMark, type InboxSelection, useInboxSelection } from "./inbox-selection.js";
import { PlanGlyph } from "./tab-look.js";
import { usePlainLinkNames } from "./use-link-standing.js";

const ITEM_THING = "Inbox item";

const INBOX_ITEMS = "Inbox items";

const READ = "Read";

const UNREAD = "Unread";

const SKELETON_ROWS = [
  { task: "40%", title: "68%", preview: "84%" },
  { task: "32%", title: "52%", preview: "70%" },
  { task: "44%", title: "74%", preview: "90%" },
  { task: "28%", title: "46%", preview: "62%" },
  { task: "36%", title: "60%", preview: "78%" },
] as const;

const SKELETON_TIME = "20px";

const SCOPE_WORDS = {
  [INBOX_SHOW.NEEDS_ME]: { label: INBOX_SHOW_LABEL[INBOX_SHOW.NEEDS_ME], icon: <GLYPH.PERSON /> },
  [INBOX_SHOW.OPEN]: { label: INBOX_SHOW_LABEL[INBOX_SHOW.OPEN], icon: <GLYPH.TODOS /> },
  [INBOX_SHOW.ALL]: { label: INBOX_SHOW_LABEL[INBOX_SHOW.ALL], icon: <InboxIcon /> },
  [INBOX_SHOW.REMINDERS]: { label: INBOX_SHOW_LABEL[INBOX_SHOW.REMINDERS], icon: <GLYPH.TIME /> },
} as const satisfies Record<InboxShow, { label: string; icon: React.JSX.Element }>;

const INBOX_TITLE = "Inbox";

function needsYouListed(head: InboxListHead): boolean {
  return head.view?.show === INBOX_SHOW.NEEDS_ME;
}

function narrowingWhose(view: InboxScopeChoices | undefined): InboxWhoseChoice | undefined {
  return view !== undefined && narrowedByWhose(view.show) ? view : undefined;
}

function whoseWords(whose: InboxWhose): string {
  switch (whose.kind) {
    case INBOX_WHOSE.EVERYONE:
      return PEOPLE_FILTER_WORDS.ANYONE;
    case INBOX_WHOSE.MINE:
      return PEOPLE_FILTER_WORDS.ME;
    case INBOX_WHOSE.PERSON:
      return whose.name;
  }
}

function regionLabel(head: InboxListHead): string {
  const { view } = head;

  if (view === undefined) return INBOX_ITEMS;

  if (!narrowedByWhose(view.show)) return `${INBOX_ITEMS} · ${SCOPE_WORDS[view.show].label}`;

  return `${INBOX_ITEMS} · ${SCOPE_WORDS[view.show].label} · ${whoseWords(view.whose)}`;
}

const SHOW_INSTEAD = {
  MINE: "Show mine",
  EVERYONE: "Show anyone's",
} as const;

const CLEAR_WHOSE = "Show what's addressed to me";

const PANE_RESERVE = 560;

function drawnWidth(width: number, alone: boolean): string | undefined {
  if (alone) return undefined;

  return `min(${width}px, max(${INBOX_LIST_WIDTH.MIN}px, 100cqw - ${PANE_RESERVE}px))`;
}

const NO_TICKS: readonly number[] = [];

type InboxRowDraftResult = { readonly drafted: boolean; readonly ticked: readonly number[] };

export function inboxRowDraft(
  draft: InboxRowDraft | undefined,
  item: InboxRow,
  open: boolean,
): InboxRowDraftResult {
  const picks = rowPicks(draft, item);

  const ticks =
    picks !== undefined &&
    holdsPicks(picks) &&
    ((picks.steps ?? []).length > 0 || picks.press !== undefined);

  return {
    drafted: !open && rowDrafted(draft, item),
    ticked: ticks ? inboxShownTicks(item, picks) : NO_TICKS,
  };
}

interface InboxChosen {
  readonly count: number;
  readonly acts: readonly SelectionAct[];
}

interface InboxHeadSelecting {
  readonly count: number;
  readonly total: number;
  readonly unread: number;
  readonly onAll: () => void;
  readonly onUnread: (unread: boolean) => void;
  readonly acts: InboxSelection["acts"];
  readonly onClear: () => void;
  readonly controls: string;
}

export const InboxItemRow = memo(function InboxItemRow({
  listed,
  chosen,
  open = chosen,
  current = chosen,
  drafted = false,
  ticked = NO_TICKS,
  models,
  readerId,
  face = true,
  muted = false,
  needsYouShown = false,
  ref,
  selectKey,
  onChoose,
  onMark,
  onResolve,
  onRemind,
  onPickRemind,
  several,
  place,
}: {
  listed: InboxListed<InboxAnyHolder>;
  chosen: boolean;
  open?: boolean;
  current?: boolean;
  drafted?: boolean;
  ticked?: readonly number[];
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
  face?: boolean;
  muted?: boolean;
  needsYouShown?: boolean;
  ref?: React.RefCallback<HTMLElement> | undefined;
  selectKey?: string | undefined;
  onChoose: (listed: InboxListed<InboxAnyHolder>) => void;
  onMark?: ((listed: InboxListed<InboxAnyHolder>, unread: boolean) => void) | undefined;
  onResolve?: InboxResolver | undefined;
  onRemind?: InboxReminder | undefined;
  onPickRemind?: ((item: InboxFields) => void) | undefined;
  several?: InboxChosen | undefined;
  place?: VirtualRowPlace | undefined;
}): React.JSX.Element {
  const { holder, item } = listed;
  const unread = isUnread(item);
  const links = usePlainLinkNames();
  const title = cardTitle(item.title, links);
  const directory = useMemberDirectory();
  const reader = directory.readerId ?? readerId;
  const { nameOf } = useInboxStanding(listed, readerId);
  const lineKind = inboxLineKind(item);
  const preview = useInboxLinePieces(item, nameOf, ticked);
  const heard = inboxPreviewHeard(item, nameOf, ticked, links);
  const addressedTo = inboxAddressedTo(item);
  const addressee = usePerson(addressedTo);
  const coarse = useCoarsePointer();

  const { groups, openInTab } = useInboxItemActions(item, {
    onMark: onMark === undefined ? undefined : (_item, next) => onMark(listed, next),
    onResolve,
    remind:
      onRemind === undefined || onPickRemind === undefined
        ? undefined
        : { onRemind, onPick: onPickRemind },
  });

  return (
    <RowHintOptions card={<InboxItemCard listed={listed} models={models} readerId={readerId} />}>
      <ListRow
        ref={ref}
        ink={LIST_ROW_INK.SIDEBAR}
        currentLook={LIST_ROW_CURRENT_LOOK.TINT}
        leading={<UnreadMark unread={unread} />}
        title={title}
        description={
          <span
            className="inbox-row-line [&>svg]:me-tight-gap [&>svg]:size-caption-glyph [&>svg]:align-[-0.125em] [&>svg]:text-attention data-[line=settled]:[&>svg]:text-complete"
            data-line={lineKind}
          >
            {inboxLineGlyph(lineKind)}
            <LineWords pieces={preview} />
          </span>
        }
        describedAs={heard}
        lead={{
          icon: <HolderGlyph holder={holder} />,
          label:
            addressedTo === undefined || addressedTo.userId === reader
              ? holderName(holder)
              : `${holderName(holder)} · ${addressedWords(addressee)}`,
        }}
        leadAt={LIST_ROW_LEAD.ABOVE}
        meta={
          <InboxItemMarks
            listed={listed}
            readerId={readerId}
            open={open}
            face={face}
            standing={false}
            drafted={drafted}
            needsYouSaid={!needsYouShown}
          />
        }
        metaAt={LIST_ROW_META.TITLE}
        current={current ? LIST_ROW_CURRENT.PAGE : undefined}
        unread={unread}
        unreadWords={UNREAD}
        muted={muted}
        hint={{ Hint: RowHint, label: title }}
        selectKey={selectKey}
        selectBox={!coarse}
        onPress={() => onChoose(listed)}
        onOpenInTab={openInTab}
        menu={
          several === undefined
            ? rowMenu(ITEM_THING, groups(), undefined, true)
            : {
                ...rowMenu(ITEM_THING, selectionMenu(several.acts), undefined, true),
                heading: countWords(several.count, TERM.INBOX_ITEM),
              }
        }
        more={!coarse}
        place={place}
      />
    </RowHintOptions>
  );
});

function whoseEntries(
  whose: InboxWhose,
  onWhose: (whose: InboxWhose) => void,
  reader: ReturnType<typeof useMemberDirectory>,
  readerId: string | undefined,
): MenuAction[] {
  return peopleFilterActions({
    members: reader.members,
    readerId: reader.readerId ?? readerId,
    chosen:
      whose.kind === INBOX_WHOSE.EVERYONE
        ? { kind: PEOPLE_FILTER.ANYONE }
        : whose.kind === INBOX_WHOSE.MINE
          ? { kind: PEOPLE_FILTER.ME }
          : { kind: PEOPLE_FILTER.PERSON, userId: whose.userId },
    onChoose: (filter) =>
      onWhose(
        filter.kind === PEOPLE_FILTER.ANYONE
          ? EVERYONES
          : filter.kind === PEOPLE_FILTER.ME
            ? MINE
            : { kind: INBOX_WHOSE.PERSON, userId: filter.userId, name: filter.name },
      ),
    meWithoutId: true,
  }).map((action) => (action.key === undefined ? action : { ...action, replayMasked: true }));
}

function ViewOptions({
  shown,
  choices,
  order,
  readerId,
  asked,
}: {
  shown: boolean;
  choices: InboxScopeChoices;
  order: InboxOrderChoices | undefined;
  readerId: string | undefined;
  asked?: { readonly ask: MenuAsk | undefined } | undefined;
}): React.JSX.Element {
  const menu = useMenu(shown);
  useAskedMenu(menu.show, asked?.ask);
  const reader = useMemberDirectory();

  const scope: MenuEntry[] = INBOX_SCOPES.map((value) => ({
    ...SCOPE_WORDS[value],
    checked: choices.show === value,
    onSelect: () => choices.onShow(value),
  }));

  return (
    <>
      {asked === undefined ? (
        <Tooltip label={VIEW_OPTIONS}>
          <IconButton icon={<SlidersHorizontalIcon />} label={VIEW_OPTIONS} {...menu.trigger()} />
        </Tooltip>
      ) : null}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={VIEW_OPTIONS}
          menu={menu.drawn}
          groups={[scope, ...windowEntries(choices, order, reader, readerId)]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function MarkAllReadButton({ readAll }: { readAll: InboxReadAll }): React.JSX.Element {
  return (
    <Tooltip label={MARK_ALL_READ}>
      <IconButton
        icon={<CheckCheckIcon />}
        label={MARK_ALL_READ}
        disabled={!readAll.unread}
        onClick={readAll.onMarkAll}
      />
    </Tooltip>
  );
}

function markAllAction(readAll: InboxReadAll): MenuAction {
  return {
    label: MARK_ALL_READ,
    icon: <CheckCheckIcon />,
    disabled: !readAll.unread,
    onSelect: readAll.onMarkAll,
  };
}

function windowEntries(
  choices: InboxScopeChoices,
  order: InboxOrderChoices | undefined,
  reader: ReturnType<typeof useMemberDirectory>,
  readerId: string | undefined,
): MenuEntry[][] {
  const pinned: MenuEntry[][] =
    order === undefined
      ? []
      : [
          [
            {
              label: INBOX_VIEW_WORDS.PINNED_FIRST,
              icon: <PinIcon />,
              checked: order.pinnedFirst,
              mark: MENU_ITEM_MARK.SWITCH,
              stays: true,
              onSelect: () => order.onPinnedFirst(!order.pinnedFirst),
            },
          ],
        ];

  if (!narrowedByWhose(choices.show)) return pinned;

  return [
    [
      {
        label: INBOX_VIEW_WORDS.WHOSE,
        icon: <UsersIcon />,
        items: whoseEntries(choices.whose, choices.onWhose, reader, readerId),
      },
    ],
    ...pinned,
  ];
}

const FILTER_CHIP_KEY = { TASK: "task", WHOSE: "whose" } as const;

const CLEAR_TASK = "Show every task's items";

const UNNAMED_TASK = "Task";

interface FilterChipEntry {
  readonly key: (typeof FILTER_CHIP_KEY)[keyof typeof FILTER_CHIP_KEY];
  readonly mark: React.ReactNode;
  readonly words: string;
  readonly removeLabel: string;
  readonly onRemove: () => void;
}

function whoseChipEntries(
  { whose: chosen, onWhose }: InboxWhoseChoice,
  directory: ReturnType<typeof useMemberDirectory>,
  readerId: string | undefined,
): FilterChipEntry[] {
  if (chosen.kind !== INBOX_WHOSE.PERSON) return [];
  const { members, former, readerId: known } = directory;
  const actor = personActor(chosen, members, known ?? readerId, former);

  return [
    {
      key: FILTER_CHIP_KEY.WHOSE,
      mark: <ActorMark actor={actor} size={ACTOR_SIZE.MARK} />,
      words: actorName(actor),
      removeLabel: CLEAR_WHOSE,
      onRemove: () => onWhose(MINE),
    },
  ];
}

function taskChipEntries(
  name: string | undefined,
  status: TaskStatus | undefined,
  onClear: (() => void) | undefined,
): FilterChipEntry[] {
  if (onClear === undefined) return [];

  return [
    {
      key: FILTER_CHIP_KEY.TASK,
      mark: <PlanGlyph status={status} />,
      words: name ?? UNNAMED_TASK,
      removeLabel: CLEAR_TASK,
      onRemove: onClear,
    },
  ];
}

function FilterChips({
  whose,
  task,
  readerId,
}: {
  whose: InboxWhoseChoice | undefined;
  task: InboxTaskHead | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const chosen = whose?.whose;
  const onWhose = whose?.onWhose;

  const listed = [
    ...taskChipEntries(task?.name, task?.status, task?.onClear),
    ...(chosen === undefined || onWhose === undefined
      ? []
      : whoseChipEntries({ whose: chosen, onWhose }, directory, readerId)),
  ];

  return (
    <div hidden={listed.length === 0}>
      <div className="inbox-tasks-chips flex flex-wrap gap-tight-gap px-column-inset pt-row-inset">
        {listed.map((entry) => (
          <Chip
            key={entry.key}
            look={CHIP_LOOK.FILTER}
            removeLabel={entry.removeLabel}
            onRemove={entry.onRemove}
          >
            {entry.mark}
            <ChipName>{entry.words}</ChipName>
          </Chip>
        ))}
      </div>
    </div>
  );
}

function emptyWayOn(
  view: InboxScopeChoices,
  counts: InboxCounts,
  onList: () => void,
): EmptyStateAction | undefined {
  const turn = (label: string, change: () => void): EmptyStateAction => ({
    label,
    onClick: () => {
      onList();
      change();
    },
  });

  const instead = inboxScopeInstead(view.show, counts);

  if (instead !== undefined) return turn(instead.label, () => view.onShow(instead.show));

  if (!narrowedByWhose(view.show)) return undefined;

  if (view.whose.kind === INBOX_WHOSE.PERSON) {
    return turn(SHOW_INSTEAD.MINE, () => view.onWhose(MINE));
  }

  if (view.whose.kind === INBOX_WHOSE.MINE) {
    return turn(SHOW_INSTEAD.EVERYONE, () => view.onWhose(EVERYONES));
  }

  return undefined;
}

/**
 * The one empty state the Inbox's list, its pane, and its feed draw: the
 * Inbox's own glyph, as its sidebar row wears it, over the words given.
 * With no words it is the caught-up state, the one both lists reach.
 */
export function InboxEmpty({
  action,
  children,
}: {
  action?: EmptyStateAction | undefined;
  children?: string | undefined;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      {children === undefined ? (
        <EmptyState
          replayUnmasked
          icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />}
          title={INBOX_FEED_EMPTY.CAUGHT_UP}
          action={action}
        >
          {INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
        </EmptyState>
      ) : (
        <EmptyState replayUnmasked icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />} action={action}>
          {children}
        </EmptyState>
      )}
    </ReplayUnmask>
  );
}

function ShowEmpty({
  view,
  counts,
  onList,
}: {
  view: InboxScopeChoices;
  counts: InboxCounts;
  onList: () => void;
}): React.JSX.Element {
  return (
    <InboxEmpty action={emptyWayOn(view, counts, onList)}>
      {INBOX_SHOW_EMPTY[view.whose.kind][view.show]}
    </InboxEmpty>
  );
}

export function InboxListSkeleton({
  rows = SKELETON_ROWS.length,
  label = READING_INBOX,
}: {
  rows?: number;
  label?: string;
}): React.JSX.Element {
  return (
    <SkeletonRegion label={label}>
      <List label={TAB_WORDS.INBOX}>
        {SKELETON_ROWS.slice(0, rows).map(({ task, title, preview }) => (
          <ListRow
            key={title}
            leading={<UnreadMark unread={false} />}
            lead={{ icon: null, label: <Skeleton width={task} /> }}
            leadAt={LIST_ROW_LEAD.ABOVE}
            title={<Skeleton width={title} />}
            description={<Skeleton width={preview} />}
            meta={<Skeleton width={SKELETON_TIME} />}
            metaAt={LIST_ROW_META.TITLE}
          />
        ))}
      </List>
    </SkeletonRegion>
  );
}

function SearchWords({ search }: { search: InboxSearchHead }): React.JSX.Element {
  const [words, setWords] = useState(search.query);
  const { onQuery } = search;

  const type = (next: string) => {
    setWords(next);
    startTransition(() => onQuery(next));
  };

  return (
    <SearchField
      label={SEARCH_INBOX}
      placeholder={SEARCH_INBOX}
      value={words}
      onChange={type}
      onClear={() => type("")}
      onEscape={words === "" ? undefined : () => type("")}
    />
  );
}

function ListSearch({ search }: { search: InboxSearchHead }): React.JSX.Element {
  return (
    <search className="inbox-search block px-column-inset pb-row-inset">
      <SearchWords search={search} />
    </search>
  );
}

function ListHead({
  head,
  readerId,
  selecting,
}: {
  head: InboxListHead;
  readerId: string | undefined;
  selecting?: InboxHeadSelecting | undefined;
}): React.JSX.Element {
  const { shown, view } = head;
  const title = INBOX_TITLE;
  const asked = useMenuAsk();
  const search = head.search === undefined ? null : <ListSearch search={head.search} />;

  const linkGroups: TabActionGroups =
    head.tab === true && head.link !== undefined ? [[head.link]] : [];

  useTabActions(linkGroups.length === 0 ? undefined : linkGroups);
  const phone = usePhoneRoom();

  if (head.tab === true && phone) return <>{search}</>;

  if (head.phone !== undefined) {
    const { readAll } = head.phone;

    return (
      <>
        <PhoneHead
          place="inbox"
          start={head.phone.start}
          title={title}
          titleReplayUnmasked
          end={
            <PlaceMore
              thing="Inbox"
              shown={shown}
              groups={(opener) =>
                [
                  view === undefined
                    ? []
                    : [
                        {
                          label: VIEW_OPTIONS,
                          icon: <SlidersHorizontalIcon />,
                          opens: true,
                          onSelect: () => asked.onAsk(opener),
                        },
                      ],
                  ...phoneFindGroups(),
                  readAll === undefined ? [] : [markAllAction(readAll)],
                ].filter((group) => group.length > 0)
              }
            />
          }
        />
        {view === undefined ? null : (
          <ViewOptions
            shown={shown}
            choices={view}
            order={head.order}
            readerId={readerId}
            asked={{ ask: asked.ask }}
          />
        )}
        {search}
        {view === undefined && head.task === undefined ? null : (
          <FilterChips whose={narrowingWhose(view)} task={head.task} readerId={readerId} />
        )}
      </>
    );
  }

  const options =
    view === undefined && head.readAll === undefined ? null : (
      <>
        {head.readAll === undefined ? null : <MarkAllReadButton readAll={head.readAll} />}
        {view === undefined ? null : (
          <ViewOptions shown={shown} choices={view} order={head.order} readerId={readerId} />
        )}
      </>
    );

  const choosing = selecting !== undefined && selecting.count > 0 ? selecting : undefined;

  const all =
    choosing === undefined ? null : (
      <SelectionPicker
        count={choosing.count}
        total={choosing.total}
        onAll={choosing.onAll}
        onNone={choosing.onClear}
        controls={choosing.controls}
        by={[
          {
            label: READ,
            count: choosing.total - choosing.unread,
            onSelect: () => choosing.onUnread(false),
          },
          { label: UNREAD, count: choosing.unread, onSelect: () => choosing.onUnread(true) },
        ]}
      />
    );

  const toolbar =
    selecting === undefined ? null : (
      <SelectionToolbar
        count={selecting.count}
        acts={selecting.acts}
        onClear={selecting.onClear}
        controls={selecting.controls}
      />
    );

  const actions = (
    <>
      {toolbar}
      {choosing === undefined ? options : null}
    </>
  );

  const chips =
    view === undefined && head.task === undefined ? null : (
      <FilterChips whose={narrowingWhose(view)} task={head.task} readerId={readerId} />
    );

  if (head.tab === true || head.lead !== undefined) {
    const heading = choosing === undefined ? title : selectedWords(choosing.count);

    return (
      <>
        {head.tab === true ? (
          <PaneBar mark={all} title={heading} titleReplayUnmasked actions={actions} />
        ) : (
          <Toolbar
            lead={all ?? head.lead}
            title={
              choosing === undefined ? (
                title
              ) : (
                <ReplayUnmask>
                  <Text variant={TEXT_VARIANT.LABEL}>{heading}</Text>
                </ReplayUnmask>
              )
            }
            titleReplayUnmasked
            actions={actions}
            end={TOOLBAR_INSET.COLUMN}
          />
        )}
        {search}
        {chips}
      </>
    );
  }

  return (
    <>
      {head.bare === true ? null : <Toolbar />}
      <ReplayUnmask>
        <VisuallyHidden as={VISUALLY_HIDDEN_ELEMENT.H1}>{title}</VisuallyHidden>
      </ReplayUnmask>
      <div className="inbox-head-row flex items-center gap-control-gap px-column-inset pb-row-inset">
        {head.search === undefined ? null : (
          <search className="min-w-0 flex-1" hidden={choosing !== undefined}>
            <SearchWords search={head.search} />
          </search>
        )}
        {choosing === undefined ? null : (
          <>
            {all}
            <span className="min-w-0 flex-1">
              <ReplayUnmask>
                <Text variant={TEXT_VARIANT.LABEL}>{selectedWords(choosing.count)}</Text>
              </ReplayUnmask>
            </span>
          </>
        )}
        <div className="ml-auto flex flex-none items-center gap-control-gap">{actions}</div>
      </div>
      {chips}
    </>
  );
}

function SearchEmpty({ searched }: { searched: string }): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.ROWS}>
      <ReplayUnmask>
        {noMatchWords(TERM.INBOX_ITEM)} “<ReplayMask>{searched.trim()}</ReplayMask>”
      </ReplayUnmask>
    </NoteLine>
  );
}

export function InboxPaneEmpty({
  listed,
  none,
}: {
  listed: number;
  /** What it says beside an empty list; the caught-up state where none is given. */
  none?: string | undefined;
}): React.JSX.Element {
  const coarse = useCoarsePointer();

  if (listed === 0) return <InboxEmpty>{none}</InboxEmpty>;

  return (
    <ReplayUnmask>
      <EmptyState replayUnmasked icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />}>
        {coarse ? (
          CHOOSE_AN_ITEM_WORDS
        ) : (
          <>
            {CHOOSE_AN_ITEM_WORDS}, or step with{" "}
            <Shortcut chord={APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].chord} spoken />{" "}
            <Shortcut chord={APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].chord} spoken />
          </>
        )}
      </EmptyState>
    </ReplayUnmask>
  );
}

export function InboxListNote({
  failed,
  reading,
  readingOlder = false,
  onRetryOlder,
  empty,
  alone,
  filteredOut,
  counts,
  onList,
  onRetry,
  searched,
  searching = false,
  none,
}: {
  failed: boolean;
  reading: boolean;
  readingOlder?: boolean | undefined;
  /** Reads the page of older items again where the last failed, and draws that failure; none while it did not. */
  onRetryOlder?: (() => void) | undefined;
  empty: boolean;
  alone: boolean;
  filteredOut: InboxScopeChoices | undefined;
  counts: InboxCounts;
  onList: () => void;
  onRetry: () => void;
  searched?: string | undefined;
  searching?: boolean | undefined;
  none?: string | undefined;
}): React.JSX.Element | null {
  if (failed) {
    return (
      <ReplayUnmask>
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
          onRetry={onRetry}
          placement={ERROR_STATE_PLACEMENT.ROWS}
        >
          {INBOX_NOT_READ}
        </ErrorState>
      </ReplayUnmask>
    );
  }

  // Note that an active search says its own state first, since it is a read of its own and the pages' failure says nothing of what it finds.
  if (onRetryOlder !== undefined && searched === undefined) {
    return (
      <ReplayUnmask>
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
          onRetry={onRetryOlder}
          placement={ERROR_STATE_PLACEMENT.ROWS}
        >
          {OLDER_INBOX_NOT_READ}
        </ErrorState>
      </ReplayUnmask>
    );
  }

  if (!empty)
    return readingOlder ? <InboxListSkeleton rows={1} label={READING_OLDER_INBOX} /> : null;

  if (reading || readingOlder) return <InboxListSkeleton />;

  if (searched !== undefined) {
    return searching ? (
      <InboxListSkeleton rows={1} label={SEARCHING_OLDER_INBOX} />
    ) : (
      <SearchEmpty searched={searched} />
    );
  }

  if (filteredOut !== undefined)
    return <ShowEmpty view={filteredOut} counts={counts} onList={onList} />;

  if (!alone) return null;

  return <InboxEmpty>{none}</InboxEmpty>;
}

export interface InboxListHead {
  readonly shown: boolean;
  readonly view: InboxScopeChoices | undefined;
  readonly order?: InboxOrderChoices | undefined;
  readonly search?: InboxSearchHead | undefined;
  readonly phone?:
    | { readonly start: React.ReactNode; readonly readAll?: InboxReadAll | undefined }
    | undefined;
  readonly readAll?: InboxReadAll | undefined;
  readonly tab?: boolean | undefined;
  readonly bare?: boolean | undefined;
  readonly link?: MenuAction | undefined;
  readonly task?: InboxTaskHead | undefined;
  readonly lead?: React.ReactNode | undefined;
}

interface InboxTaskHead {
  readonly name: string | undefined;
  readonly status: TaskStatus | undefined;
  readonly onClear: () => void;
}

interface InboxSearchHead {
  readonly query: string;
  readonly onQuery: (query: string) => void;
}

interface InboxReadAll {
  readonly unread: boolean;
  readonly onMarkAll: () => void;
}

interface RowFocus {
  readonly ref: React.RefObject<HTMLElement | null>;
  readonly onFocus: (event: React.FocusEvent) => void;
  readonly onBlur: () => void;
}

function useRowFocusKept(rows: InboxRowPresses): RowFocus {
  const ref = useRef<HTMLElement | null>(null);
  const focusedRow = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const list = ref.current;
    const row = focusedRow.current;

    if (list === null || row === undefined || list.hidden) return;

    const found = rows.find(row);

    if (found !== undefined) {
      const held = document.activeElement;

      if (held === document.body || held === null) found.focus();

      return;
    }

    focusedRow.current = undefined;
    const active = document.activeElement;

    if (active !== null && active !== document.body) return;
    listHeadControl(list)?.focus();
  });

  return {
    ref,
    onFocus: (event) => {
      focusedRow.current = rows.itemOf(event.target);
    },
    onBlur: () => {
      focusedRow.current = undefined;
    },
  };
}

export const INBOX_ROW_ESTIMATE_PX = 72;

const ROW_GAP_PX = 4;

interface RowsPlace {
  readonly scroller: RefObject<HTMLElement | null>;
  readonly body: RefObject<HTMLElement | null>;
  readonly finding: boolean;
  readonly holdRun: InboxRowPresses["holdRun"];
}

function InboxRows({
  items,
  place,
  row,
  onAtEnd,
}: {
  items: readonly InboxListed<InboxAnyHolder>[];
  place: RowsPlace;
  row: (listed: InboxListed<InboxAnyHolder>, at: VirtualRowPlace) => React.ReactNode;
  onAtEnd?: ((atEnd: boolean) => void) | undefined;
}): React.JSX.Element {
  const keys = useMemo(() => items.map(({ item }) => item.id), [items]);
  const handle = useRef<VirtualRowsHandle>(null);
  const { holdRun } = place;
  useLayoutEffect(() => holdRun(handle), [holdRun]);

  return (
    <VirtualRows
      scroller={place.scroller}
      shiftedBy={place.body}
      keys={keys}
      estimate={INBOX_ROW_ESTIMATE_PX}
      gap={ROW_GAP_PX}
      overscan={place.finding ? keys.length : undefined}
      anchor={VIRTUAL_ROWS_ANCHOR.START}
      listItems
      holdsFocus
      className="sidebar-tasks"
      handle={handle}
      onAtEnd={onAtEnd}
    >
      {(index, at) => {
        const listed = items[index];

        return listed === undefined ? null : row(listed, at);
      }}
    </VirtualRows>
  );
}

function oneRun(view: InboxListView<InboxAnyHolder>): readonly InboxPinnedRun<InboxAnyHolder>[] {
  return [{ run: INBOX_RUN.REST, items: view.items, count: view.items.length, folded: false }];
}

function InboxRuns({
  view,
  place,
  row,
  onFold,
  onAtEnd,
}: {
  view: InboxListView<InboxAnyHolder>;
  place: RowsPlace;
  row: (listed: InboxListed<InboxAnyHolder>, at: VirtualRowPlace) => React.ReactNode;
  onFold: ((run: InboxRun, folded: boolean) => void) | undefined;
  onAtEnd: ((atEnd: boolean) => void) | undefined;
}): React.JSX.Element {
  const headed = view.runs !== undefined;
  const runs = useMemo(() => inboxPinnedRuns(view) ?? oneRun(view), [view]);

  return (
    <>
      {runs.map(({ run, items, count, folded }, at) => (
        <div key={run}>
          <GroupHeader
            look={GROUP_LOOK.SECTION}
            heading={GROUP_HEADING.NONE}
            head={headed ? GROUP_HEAD.STICKS : GROUP_HEAD.NONE}
            label={INBOX_RUN_LABEL[run]}
            count={{ ...groupCount(count, TERM.INBOX_ITEM), shown: NAV_COUNT_SHOWN.ALWAYS }}
            fold={
              onFold === undefined || !headed
                ? undefined
                : { open: !folded, onOpenChange: (open) => onFold(run, !open) }
            }
          >
            {folded ? null : (
              <InboxRows
                items={items}
                place={place}
                row={row}
                onAtEnd={at === runs.length - 1 ? onAtEnd : undefined}
              />
            )}
          </GroupHeader>
        </div>
      ))}
    </>
  );
}

export function InboxList({
  view,
  chosen,
  head,
  note,
  models,
  readerId,
  columns,
  rows,
  onChoose,
  onMark,
  onClose,
  onRemind,
  onPointing,
  onAtEnd,
}: {
  view: InboxListView<InboxAnyHolder>;
  chosen: string | undefined;
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
  head: InboxListHead;
  note: React.ReactNode;
  columns: InboxColumnsShown;
  rows: InboxRowPresses;
  onChoose: (listed: InboxListed<InboxAnyHolder>) => void;
  onMark?: InboxListMark | undefined;
  onClose?: InboxResolver | undefined;
  onRemind?: InboxReminder | undefined;
  onPointing?: ((pointing: boolean) => void) | undefined;
  onAtEnd?: ((atEnd: boolean) => void) | undefined;
}): React.JSX.Element {
  const regionId = useId();
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const drawn = useMemo(() => inboxShownItems(view), [view]);
  const show = head.view?.show;
  const whose = head.view?.whose;
  const pinnedFirst = head.order?.pinnedFirst;
  const query = head.search?.query;

  const narrowing = useMemo(
    () => ({ show, whose, pinnedFirst, query }),
    [show, whose, pinnedFirst, query],
  );

  const newAbove = useMemo(
    () => ({ keys: drawn.map(({ item }) => item.id), narrowing }),
    [drawn, narrowing],
  );

  const picks = drawn.filter(({ item }) => picked.has(item.id));

  if (picks.length !== picked.size) setPicked(new Set(picks.map(({ item }) => item.id)));
  const unpick = () => setPicked((was) => (was.size === 0 ? was : new Set()));
  const { width, onResize } = useInboxListWidth();
  const rowFocus = useRowFocusKept(rows);
  const drafts = useInboxRowDrafts();
  const marked = !useCoarsePointer() || columns !== INBOX_COLUMNS.LIST;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);

  const roving = useRovingKeys<HTMLDivElement>({
    reach: (from, to) => {
      const ids = drawn.map(({ item }) => item.id);
      const id = reachedKey(ids, from === undefined ? undefined : rows.itemOf(from), to);

      if (id === undefined) return false;
      const press = rows.find(id);

      if (press !== undefined) {
        press.focus();

        return true;
      }

      return rows.bringIn(id, () => rows.find(id)?.focus());
    },
  });

  const rovingBody = useMemo(() => joinRefs(bodyRef, roving.ref), [roving.ref]);
  const finding = useFindOpen();
  const { holdRun } = rows;

  const rowsPlace = useMemo(
    (): RowsPlace => ({ scroller, body: bodyRef, finding, holdRun }),
    [finding, holdRun],
  );

  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.RIGHT,
    width,
    bounds: INBOX_LIST_WIDTH,
    reserve: () => PANE_RESERVE,
    label: "Resize inbox list",
    onResize,
  });

  const choose = useSteadyDoor(onChoose);

  const acts = useInboxRowActs({
    doors: { onMark, onResolve: onClose, onRemind },
    room: bodyRef,
    rowOf: rows.find,
    chosen: drawn.find(({ item }) => item.id === chosen)?.item,
    shown: head.shown,
  });

  const remindMany = useRemindMany(onRemind);

  const selection = useInboxSelection({
    listed: picks,
    onClear: unpick,
    onMark,
    onClose,
    onRemindMany: onRemind === undefined ? undefined : remindMany,
    onPick:
      onRemind === undefined
        ? undefined
        : (chosen, onAt) => {
            const anchor = chosen.find((item) => rows.find(item.id) !== undefined) ?? chosen[0];

            if (anchor !== undefined) acts.onPick(anchor, onAt);
          },
  });

  const several: InboxChosen | undefined =
    picks.length > 1 ? { count: picks.length, acts: selection.acts } : undefined;

  const phone = usePhoneRoom();
  const footed = head.phone !== undefined || (head.tab === true && phone);
  const resolvable = picks.length > 0 ? picks : drawn.filter(({ item }) => item.id === chosen);
  useAppCommand(APP_COMMAND.CLEAR_SELECTION, head.shown && picks.length > 0 ? unpick : undefined);
  useShortcutTarget(chosen === undefined ? undefined : inboxItemSubject(chosen), INBOX_ITEM_KEYS);
  useAppCommand(
    APP_COMMAND.RESOLVE,
    head.shown &&
      onClose !== undefined &&
      resolvable.some(({ item }) => item.status === INBOX_STATUS.OPEN)
      ? () => {
          onClose(resolvable.map(({ item }) => item));
          unpick();
        }
      : undefined,
  );

  const row = (listed: InboxListed<InboxAnyHolder>, at?: VirtualRowPlace) => (
    <InboxItemRow
      key={listed.item.id}
      place={at}
      listed={listed}
      chosen={listed.item.id === chosen}
      open={listed.item.id === chosen && columns === INBOX_COLUMNS.BOTH}
      current={listed.item.id === chosen && marked}
      {...inboxRowDraft(
        drafts.get(listed.item.id),
        listed.item,
        listed.item.id === chosen && columns === INBOX_COLUMNS.BOTH,
      )}
      models={models}
      readerId={readerId}
      muted={isDone(listed.item)}
      needsYouShown={needsYouListed(head)}
      ref={rows.hold(listed.item.id)}
      selectKey={listed.item.id}
      onChoose={choose}
      {...acts.row}
      several={several !== undefined && picked.has(listed.item.id) ? several : undefined}
    />
  );

  const body = (
    <div
      {...roving}
      ref={rovingBody}
      className="inbox-tasks-body px-column-inset pt-row-inset pb-column-inset data-[empty=true]:flex data-[empty=true]:min-h-full data-[empty=true]:flex-col"
      data-empty={String(listedItems(view).length === 0)}
    >
      {head.tab === true ? null : <PageIntro intro={INTRO.INBOX} />}
      <InboxRuns
        view={view}
        place={rowsPlace}
        row={row}
        onFold={head.order?.onFold}
        onAtEnd={onAtEnd}
      />
      {note}
    </div>
  );

  return (
    <nav
      ref={rowFocus.ref}
      className="inbox-tasks relative flex min-h-0 min-w-0 flex-col border-r border-border"
      aria-label={regionLabel(head)}
      hidden={columns === INBOX_COLUMNS.ITEM}
      onFocus={rowFocus.onFocus}
      onBlur={rowFocus.onBlur}
      onPointerEnter={() => onPointing?.(true)}
      onPointerLeave={() => onPointing?.(false)}
      style={{ width: drawnWidth(width, columns !== INBOX_COLUMNS.BOTH) }}
    >
      <ListHead
        head={head}
        readerId={readerId}
        selecting={
          footed
            ? undefined
            : {
                count: picks.length,
                total: drawn.length,
                unread: drawn.filter(({ item }) => isUnread(item)).length,
                onAll: () => setPicked(new Set(drawn.map(({ item }) => item.id))),
                onUnread: (unread) =>
                  setPicked(
                    new Set(
                      drawn
                        .filter(({ item }) => isUnread(item) === unread)
                        .map(({ item }) => item.id),
                    ),
                  ),
                acts: selection.acts,
                onClear: unpick,
                controls: regionId,
              }
        }
      />
      <SelectionRegion
        id={regionId}
        selection={{ selected: picked, onChange: setPicked }}
        order={[drawn.map(({ item }) => item.id)]}
        bringIn={rows.bringIn}
      >
        <NewAboveFrame scroller={scroller} newAbove={newAbove}>
          <ScrollArea ref={scroller}>{body}</ScrollArea>
        </NewAboveFrame>
      </SelectionRegion>
      {footed && picks.length > 0 ? (
        <Stack inset={INSET.COLUMN}>
          <ReplayUnmask>
            <SelectionBar
              count={picks.length}
              acts={selection.acts}
              onClear={unpick}
              controls={regionId}
            />
          </ReplayUnmask>
        </Stack>
      ) : null}
      {acts.layers}
      {columns === INBOX_COLUMNS.BOTH ? <ResizeEdge edge={edge} /> : null}
    </nav>
  );
}
