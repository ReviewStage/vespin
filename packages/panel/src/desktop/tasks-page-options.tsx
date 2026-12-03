import { ENTITY_KIND } from "@repo/features/entity-kind";
import { NEEDS_YOU } from "@repo/features/inbox-list-model";
import type { SettledPages } from "@repo/features/settled-paging";
import { NO_REPOSITORY, repositoryLabel } from "@repo/features/task-list-model";
import {
  MANAGER_WORDS,
  NO_ASSIGNEE_WORDS,
  NO_MANAGER_WORDS,
  TASK_PRIORITY_WORDS,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import { TASK_PRIORITY_ORDER, TASK_STATUS_ORDER, type TaskSummary } from "@repo/features/task-wire";
import {
  BOARD_GROUPINGS,
  BOARD_PROPERTIES,
  boardGrouping,
  COMPLETED_WINDOW,
  COMPLETED_WINDOW_WORDS,
  clearedField,
  filteredFields,
  filterValues,
  TASK_MAKER,
  TASK_MAKER_ORDER,
  TASK_PROPERTY,
  TASK_PROPERTY_ORDER,
  TASKS_FILTER_FIELD,
  TASKS_GROUPING,
  TASKS_GROUPING_WORDS,
  TASKS_ORDER,
  TASKS_ORDER_WORDS,
  TASKS_VIEW_WORDS,
  type TaskMaker,
  type TaskProperty,
  type TasksDisplay,
  type TasksFilter,
  type TasksFilterField,
  type TasksGrouping,
  type TasksOrder,
  toggledFilter,
  valueCounts,
} from "@repo/features/tasks-page-model";
import { noMatchWords, noneYetWords, TERM } from "@repo/features/words";
import {
  CHIP_LOOK,
  Chip,
  ChipName,
  CornerDot,
  EmptyState,
  IconButton,
  MENU_DETAIL,
  MENU_ITEM_MARK,
  NoRepositoryGlyph,
  RepositoryPicture,
  ShowMoreRow,
  TaskPriorityMark,
  TaskStatusMark,
  TextButton,
  Tooltip,
  useMenu,
} from "@repo/ui";
import {
  type Actor,
  actorName,
  creatorActor,
  DELETED_ACCOUNT_ACTOR,
  memberActor,
  personActor,
} from "@repo/ui/actor-model";
import {
  ArrowDownAZIcon,
  CalendarPlusIcon,
  CircleCheckIcon,
  ClockIcon,
  EyeIcon,
  GLYPH,
  ListFilterIcon,
  ListIcon,
  RotateCcwIcon,
  SignalHighIcon,
  UserCheckIcon,
  UserIcon,
  UserPenIcon,
} from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { VirtualRowMeasurements } from "@repo/ui/virtual-rows";
import { repositoryParts } from "@repo/wire";
import type { Store } from "@tanstack/react-store";
import { Fragment, type ReactNode, useMemo } from "react";
import { ACTOR_SIZE, ActorMark, actorCard, UnassignedMark } from "../actor-ref.js";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useMemberDirectory } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { ManagerMark } from "../tasks/task-standing.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { actionSearchPanel } from "./action-search-menu.js";
import { type MenuAsk, useAskedMenu } from "./phone-head.js";
import type { GroupedManagers } from "./tasks-page-managers.js";
import type { ChosenTasksStore } from "./tasks-selection.js";
import { resetViewAction, ViewOptions } from "./view-options.js";

/**
 * tasks-page-options.tsx -- the Tasks page's Filter and View options, the two buttons at its toolbar's end, and the chips under it saying what the filter keeps.
 *
 * Filter drops a submenu for each field a task can be narrowed by, Status,
 * Priority, Assignee and Creator in a shared workspace, Made by, and
 * Repository, each value led by its mark, a repository by its owner's
 * picture as the List's rows lead it, and checked while the filter keeps it;
 * a value toggles where it
 * stands and leaves the menu open, so several are chosen in one visit, as
 * Linear's and Stage's filters are. While the filter keeps anything the
 * button wears the sidebar's dot, and a chip under the toolbar says each
 * field's values, its × lifting the field, beside a Clear that lifts them
 * all, so a filtered page never passes for the whole of it.
 *
 * View options is the Inbox's and the sidebar's sliders: Group by and Order
 * by, each a submenu with its choice checked, the Board offered only the
 * groupings a dragged card can be sent, and by a person only in a shared
 * workspace; then the switches, the pins and
 * sections leading the List, empty groups, and Show sub-tasks, each
 * sub-task beside its parent, which both views start with off, so a parent
 * stands alone, its row or card counting its sub-tasks; Show completed, which of the
 * Done and Canceled tasks stand by when each was finished; then the
 * properties a row or a card draws; and Reset view while the view is not the
 * one it started as. A settled group the window leaves older tasks out of
 * ends on a muted "+ N older" line, which shows them all.
 */

/** What both views are handed: the page's toolbar, its filter line's chips, and the filter and the view's display. */
export interface TasksViewFrame {
  readonly toolbar: ReactNode;
  /** The filter's chips, for the page's filter line; null while it keeps nothing. */
  readonly chips: ReactNode;
  readonly filter: TasksFilter;
  readonly display: TasksDisplay;
  /** Changes the view's display, as the line under a settled group does. */
  readonly onDisplay: (display: TasksDisplay) => void;
  /** What the view tells the paging of settled tasks past those the list holds, while it shows them in full: a run that may hold them at its end, and whether it draws any (`use-settled-pages.ts`); none pages none. */
  readonly settledPages?: SettledPages | undefined;
  /** Reads the page of settled tasks again where the last failed, and draws that failure under the view; none while it did not. */
  readonly onRetrySettled?: (() => void) | undefined;
  /** Whether the run is a fixture's, whose choices the view keeps nothing of. */
  readonly staged: boolean;
  /** Where the view's chosen tasks are held across the page's visits; the view's own while nothing outlives it. */
  readonly chosen?: ChosenTasksStore | undefined;
  /** What each run of the view's rows measured, by the run's key, held across the page's visits; none while nothing outlives the view. */
  readonly measured?: Map<string, VirtualRowMeasurements> | undefined;
  /** Where the column a narrow room's Columns view shows is held across the page's visits; the view's own otherwise. */
  readonly column?: Store<string | undefined> | undefined;
}

/** What the Filter is called, on its tooltip and its menu alike. */
export const FILTER = "Filter";

/** Where work starts now that a member makes no task themselves: the Chief of Staff, ⌘N's place. */
const ASK_CHIEF_TO_START = "Ask your Chief of Staff to start work.";

/** The Tasks page holding no task, its list and its board alike, under the glyph its view draws: that none stands yet, and who starts work. */
export function TasksEmpty({ icon }: { icon: ReactNode }): React.JSX.Element {
  return (
    <EmptyState icon={icon} title={noneYetWords(TERM.TASK)} replayUnmasked>
      {ASK_CHIEF_TO_START}
    </EmptyState>
  );
}

/** What each field is called, on its submenu and its chip. */
const FIELD_WORDS = {
  [TASKS_FILTER_FIELD.STATUS]: "Status",
  [TASKS_FILTER_FIELD.PRIORITY]: "Priority",
  [TASKS_FILTER_FIELD.ASSIGNEE]: "Assignee",
  [TASKS_FILTER_FIELD.MANAGER]: MANAGER_WORDS,
  [TASKS_FILTER_FIELD.CREATOR]: "Creator",
  [TASKS_FILTER_FIELD.FOLLOWER]: "Followed by",
  [TASKS_FILTER_FIELD.MADE_BY]: "Made by",
  [TASKS_FILTER_FIELD.REPOSITORY]: "Repository",
} as const satisfies Record<TasksFilterField, string>;

/** Each field's glyph, on its submenu and its chip. */
const FIELD_ICON = {
  [TASKS_FILTER_FIELD.STATUS]: <GLYPH.STATUS />,
  [TASKS_FILTER_FIELD.PRIORITY]: <SignalHighIcon />,
  [TASKS_FILTER_FIELD.ASSIGNEE]: <UserCheckIcon />,
  [TASKS_FILTER_FIELD.MANAGER]: <GLYPH.MANAGER />,
  [TASKS_FILTER_FIELD.CREATOR]: <UserIcon />,
  [TASKS_FILTER_FIELD.FOLLOWER]: <GLYPH.SHOW />,
  [TASKS_FILTER_FIELD.MADE_BY]: <UserPenIcon />,
  [TASKS_FILTER_FIELD.REPOSITORY]: <GLYPH.REPOSITORY />,
} as const satisfies Record<TasksFilterField, React.JSX.Element>;

/**
 * What each maker is called in Made by. Note that an agent an automation's
 * run started makes its tasks as an agent, which the task names by the
 * automation, so Agents says both.
 */
const MAKER_WORDS = {
  [TASK_MAKER.PERSON]: "People",
  [TASK_MAKER.AGENT]: "Agents and automations",
} as const satisfies Record<TaskMaker, string>;

/** The glyph each maker wears in Made by, drawn at the size of every other row's glyph in the menu. */
const MAKER_ICON = {
  [TASK_MAKER.PERSON]: <UserIcon />,
  [TASK_MAKER.AGENT]: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
} as const satisfies Record<TaskMaker, React.JSX.Element>;

const GROUPING_ICON = {
  [TASKS_GROUPING.STATUS]: <GLYPH.STATUS />,
  [TASKS_GROUPING.PRIORITY]: <SignalHighIcon />,
  [TASKS_GROUPING.REPOSITORY]: <GLYPH.REPOSITORY />,
  [TASKS_GROUPING.ASSIGNEE]: <UserCheckIcon />,
  [TASKS_GROUPING.MANAGER]: <GLYPH.MANAGER />,
  [TASKS_GROUPING.CREATOR]: <UserIcon />,
  [TASKS_GROUPING.NONE]: <ListIcon />,
} as const satisfies Record<TasksGrouping, React.JSX.Element>;

const ORDER_ICON = {
  [TASKS_ORDER.PRIORITY]: <SignalHighIcon />,
  [TASKS_ORDER.UPDATED]: <ClockIcon />,
  [TASKS_ORDER.CREATED]: <CalendarPlusIcon />,
  [TASKS_ORDER.NAME]: <ArrowDownAZIcon />,
} as const satisfies Record<TasksOrder, React.JSX.Element>;

/** What a property is called in the menu. */
const PROPERTY_WORDS = {
  [TASK_PROPERTY.PRIORITY]: "Priority",
  [TASK_PROPERTY.KEY]: "ID",
  [TASK_PROPERTY.STATUS]: "Status",
  [TASK_PROPERTY.WAITING]: NEEDS_YOU.LABEL,
  [TASK_PROPERTY.REPOSITORY]: "Repository",
  [TASK_PROPERTY.ASSIGNEE]: "Assignee",
  [TASK_PROPERTY.CREATOR]: "Creator",
  [TASK_PROPERTY.AGENTS]: "Agents",
  [TASK_PROPERTY.UPDATED]: "Last updated",
} as const satisfies Record<TaskProperty, string>;

/** What the List calls the creator of a task whose creator deleted their account since, which names none. */
export const NO_CREATOR = actorName(DELETED_ACCOUNT_ACTOR);

/** How many values a chip names before it counts the rest. */
const CHIP_VALUES = 2;

/** One value a field may keep: its words, its mark, and the value itself; a repository's owner or a person's detail, and a person's menu name and card, besides. */
interface FieldValue {
  readonly value: string | null;
  /** What the chip says of it, the reader as You. */
  readonly words: string;
  /** What the menu names it where that is not its words: the reader by their name, whose detail says You. */
  readonly label?: string;
  readonly icon: React.JSX.Element;
  /** Muted words beside the name in the menu, a repository's owner or a person's email or You; the chip names the value without them. */
  readonly detail?: string | undefined;
  /** The card a person's or a repository's row hangs. */
  readonly card?: React.ReactNode;
}

/** Who a creator is, as the directory draws them, else as a listed task names them. */
function creatorFor(
  creatorId: string,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): Actor {
  const member = reader.members?.find((each) => each.userId === creatorId);

  if (member !== undefined) return memberActor(member, reader.readerId);
  const named = tasks.find((task) => task.createdBy?.userId === creatorId);

  return creatorActor(named ?? { ownerId: creatorId }, reader, undefined);
}

/** A creator's name as the page says it: the directory's, else the one a task carries; the reader's own as You. */
export function creatorWords(
  creatorId: string | null,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): string {
  return creatorId === null ? NO_CREATOR : actorName(creatorFor(creatorId, reader, tasks));
}

/** Who an assignee is, as the directory draws them, else by the name a listed task assigned to them carries. */
export function assigneeFor(
  assigneeId: string,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): Actor {
  const member = reader.members?.find((each) => each.userId === assigneeId);

  if (member !== undefined) return memberActor(member, reader.readerId);
  const named = tasks.find((task) => task.assignee?.userId === assigneeId)?.assignee;

  return personActor(
    named ?? { userId: assigneeId, name: "" },
    reader.members,
    reader.readerId,
    reader.former,
  );
}

/** Who a follower is, as the directory draws them, else by their account alone, since a task names its followers by id. */
function followerFor(followerId: string, reader: ReturnType<typeof useMemberDirectory>): Actor {
  const member = reader.members?.find((each) => each.userId === followerId);

  if (member !== undefined) return memberActor(member, reader.readerId);

  return personActor(
    { userId: followerId, name: "" },
    reader.members,
    reader.readerId,
    reader.former,
  );
}

/** An assignee's name as the page says it, the reader's own as You; No assignee for the tasks with none. */
export function assigneeWords(
  assigneeId: string | null,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): string {
  return assigneeId === null
    ? NO_ASSIGNEE_WORDS
    : actorName(assigneeFor(assigneeId, reader, tasks));
}

/**
 * The people a person's field offers: the members as every people menu lists
 * them (`memberRows`), then anyone else a task or the filter names, drawn
 * as `actorOf` reads them, each hanging their card.
 */
function peopleValues(
  held: ReadonlySet<string | null>,
  reader: ReturnType<typeof useMemberDirectory>,
  actorOf: (userId: string) => Actor,
): readonly FieldValue[] {
  const rows = memberRows(reader.members, reader.readerId);
  const listed = new Set(rows.map((row) => row.member.userId));

  const others = [
    ...new Set([
      ...(reader.readerId === undefined ? [] : [reader.readerId]),
      ...[...held].filter((id): id is string => id !== null),
    ]),
  ].filter((id) => !listed.has(id));

  return [
    ...rows.map((row) => ({
      value: row.member.userId,
      words: actorName(row.actor),
      label: row.label,
      detail: row.detail,
      icon: row.icon,
      card: row.card,
    })),
    ...others.map((id) => {
      const actor = actorOf(id);

      return {
        value: id,
        words: actorName(actor),
        icon: <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />,
        card: actorCard(actor),
      };
    }),
  ];
}

/**
 * The values a field offers: every status and priority, in their order; for
 * an assignee or a creator, the reader, then each member, then anyone else a
 * task names, and nobody where a task names no one; for a Manager, each of
 * the workspace's Managers, then any other a task is under, by face and
 * name, then No Manager where a task is under none; and each repository a task
 * is on, by name, led by its owner's picture, then none. A value the filter
 * keeps is offered though no task holds it now.
 */
function fieldValues(
  field: TasksFilterField,
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  reader: ReturnType<typeof useMemberDirectory>,
  managers: GroupedManagers,
  pictures: boolean,
): readonly FieldValue[] {
  const held = new Set<string | null>([
    ...valueCounts(tasks, field).keys(),
    ...filterValues(filter, field),
  ]);

  switch (field) {
    case TASKS_FILTER_FIELD.STATUS:
      return TASK_STATUS_ORDER.map((status) => ({
        value: status,
        words: TASK_STATUS_WORDS[status],
        icon: <TaskStatusMark status={status} />,
      }));
    case TASKS_FILTER_FIELD.PRIORITY:
      return TASK_PRIORITY_ORDER.map((priority) => ({
        value: priority,
        words: TASK_PRIORITY_WORDS[priority],
        icon: <TaskPriorityMark priority={priority} />,
      }));
    case TASKS_FILTER_FIELD.ASSIGNEE:
      return [
        ...peopleValues(held, reader, (id) => assigneeFor(id, reader, tasks)),
        ...(held.has(null)
          ? [
              {
                value: null,
                words: NO_ASSIGNEE_WORDS,
                icon: <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />,
              },
            ]
          : []),
      ];
    case TASKS_FILTER_FIELD.MANAGER: {
      const offered = managers.grouped.map((manager) => manager.agentId);

      const others = [...held].filter((id): id is string => id !== null && !offered.includes(id));

      return [
        ...[...offered, ...others].map((agentId) => {
          const manager = managers.named(agentId);

          return {
            value: agentId,
            words: manager?.name ?? MANAGER_WORDS,
            icon: <ManagerMark face={manager?.face} />,
          };
        }),
        ...(held.has(null)
          ? [
              {
                value: null,
                words: NO_MANAGER_WORDS,
                icon: <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />,
              },
            ]
          : []),
      ];
    }

    case TASKS_FILTER_FIELD.CREATOR:
      return [
        ...peopleValues(held, reader, (id) => creatorFor(id, reader, tasks)),
        ...(held.has(null)
          ? [
              {
                value: null,
                words: NO_CREATOR,
                icon: <ActorMark actor={DELETED_ACCOUNT_ACTOR} size={ACTOR_SIZE.INLINE} />,
              },
            ]
          : []),
      ];
    case TASKS_FILTER_FIELD.FOLLOWER:
      return peopleValues(held, reader, (id) => followerFor(id, reader));
    case TASKS_FILTER_FIELD.MADE_BY:
      return TASK_MAKER_ORDER.map((maker) => ({
        value: maker,
        words: MAKER_WORDS[maker],
        icon: MAKER_ICON[maker],
      }));
    case TASKS_FILTER_FIELD.REPOSITORY:
      return [
        ...[...held]
          .filter((repository): repository is string => repository !== null)
          .sort(
            (a, b) =>
              repositoryParts(a).repo.localeCompare(repositoryParts(b).repo) || a.localeCompare(b),
          )
          .map((repository) => ({
            value: repository,
            // Note that the chip says `owner/name` where two kept repositories share a name, as a header would; the menu's row names it apart by its owner.
            words: repositoryLabel(
              repository,
              [...held].map((each) => ({ repository: each })),
            ),
            label: repositoryParts(repository).repo,
            detail: repositoryParts(repository).owner || undefined,
            icon: <RepositoryPicture repository={repository} pictures={pictures} />,
          })),
        ...(held.has(null)
          ? [{ value: null, words: NO_REPOSITORY, icon: <NoRepositoryGlyph /> }]
          : []),
      ];
  }
}

/** What a searched field's field asks for: a person's, or a repository's. */
const SEARCH_MEMBERS = "Search members";
const SEARCH_REPOSITORIES = "Search repositories";

/** The fields that name a person. */
const PERSON_FIELDS: readonly TasksFilterField[] = [
  TASKS_FILTER_FIELD.ASSIGNEE,
  TASKS_FILTER_FIELD.CREATOR,
  TASKS_FILTER_FIELD.FOLLOWER,
];

/** The person fields a workspace nobody shares has no use for; Followed by stays, since its reader follows tasks there too. */
const SHARED_FIELDS: readonly TasksFilterField[] = [
  TASKS_FILTER_FIELD.ASSIGNEE,
  TASKS_FILTER_FIELD.CREATOR,
];

/** The groupings by a person, offered on the same terms. */
const PERSON_GROUPINGS: readonly TasksGrouping[] = [
  TASKS_GROUPING.ASSIGNEE,
  TASKS_GROUPING.CREATOR,
];

/** Whether a field's values name a person or a repository, which a screen recording keeps masked, and which a search panel lists. */
function namesData(field: TasksFilterField): boolean {
  return PERSON_FIELDS.includes(field) || field === TASKS_FILTER_FIELD.REPOSITORY;
}

/** Whether a field's values are named by a member's words, a person's, a repository's, or a Manager's, which a screen recording keeps masked. */
function masksValues(field: TasksFilterField): boolean {
  return namesData(field) || field === TASKS_FILTER_FIELD.MANAGER;
}

/** The fields the Filter offers: Assignee and Creator only where the workspace is shared. */
function offeredFields(shared: boolean): readonly TasksFilterField[] {
  return Object.values(TASKS_FILTER_FIELD).filter(
    (field) => shared || !SHARED_FIELDS.includes(field),
  );
}

/** What the Filter says of itself while it keeps anything. */
export const FILTERED = "Filtered";

/** The filter's menu: a submenu for each field, its values toggled where they stand, and Clear filters at its foot. */
function filterEntries(
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  onFilter: (filter: TasksFilter) => void,
  shared: boolean,
  reader: ReturnType<typeof useMemberDirectory>,
  managers: GroupedManagers,
  pictures: boolean,
): MenuEntry[][] {
  const fields: MenuEntry[] = offeredFields(shared).map((field) => {
    const kept = filterValues(filter, field);
    const head = { label: FIELD_WORDS[field], icon: FIELD_ICON[field] };

    const values = fieldValues(field, tasks, filter, reader, managers, pictures).map(
      ({ value, words, label, icon, detail, card }): MenuAction => ({
        // Note that a value is keyed by itself, because two repositories, or two people, may be named alike.
        key: value ?? undefined,
        label: label ?? words,
        // Note that a person's face draws their letter, so it is masked with their name; none, No assignee or No one, is the app's own.
        icon:
          PERSON_FIELDS.includes(field) && value !== null ? <ReplayMask>{icon}</ReplayMask> : icon,
        ...(detail !== undefined && { detail, detailPlace: MENU_DETAIL.BESIDE }),
        card,
        checked: kept.includes(value),
        stays: true,
        replayMasked: value !== null && masksValues(field),
        onSelect: () => onFilter(toggledFilter(filter, field, value)),
      }),
    );

    // Note that a field naming people or repositories may run to hundreds of values, so it is searched in a panel that draws only those near its view.
    if (namesData(field)) {
      const person = PERSON_FIELDS.includes(field);

      return actionSearchPanel(head, {
        label: FIELD_WORDS[field],
        placeholder: person ? SEARCH_MEMBERS : SEARCH_REPOSITORIES,
        noMatch: noMatchWords(person ? TERM.MEMBER : TERM.REPOSITORY),
        actions: values,
        // Note that the members are read for the people's fields alone, so no other field says it is reading or could not be read.
        note: person ? memberReadNote(reader) : undefined,
        replayUnmasked: true,
      });
    }

    return { ...head, items: values };
  });

  return [
    fields,
    [
      {
        label: "Clear filters",
        icon: <RotateCcwIcon />,
        disabled: filteredFields(filter).length === 0,
        onSelect: () => onFilter({}),
      },
    ],
  ];
}

/** The toolbar's Filter: its button, which wears a dot while the filter keeps anything, and the menu it drops. */
export function TasksFilterButton({
  shown,
  tasks,
  filter,
  onFilter,
  shared,
  asked,
  pictures,
  managers,
}: {
  /** Whether the page is on screen, for the menu not to outlive it. */
  shown: boolean;
  /** The workspace's tasks, whose creators and repositories the menu offers. */
  tasks: readonly TaskSummary[];
  /** The workspace's Managers, which Manager offers (`useGroupedManagers`). */
  managers: GroupedManagers;
  filter: TasksFilter;
  onFilter: (filter: TasksFilter) => void;
  /** Whether the workspace is shared, which alone filters by assignee or creator. */
  shared: boolean;
  /** Where a phone's ⋯ stands for the button, the menu drawn under the ⋯ each time it asks (`phone-head.tsx`), and no button of its own; none elsewhere. */
  asked?: { readonly ask: MenuAsk | undefined } | undefined;
  /** Whether repositories' owners' pictures are drawn at all: not in a fixture run. */
  pictures: boolean;
}): React.JSX.Element {
  const menu = useMenu(shown);
  useAskedMenu(menu.show, asked?.ask);
  const reader = useMemberDirectory();
  const filtered = filteredFields(filter).length > 0;

  return (
    <>
      {asked === undefined ? (
        <CornerDot shown={filtered}>
          <Tooltip label={FILTER}>
            <IconButton
              icon={<ListFilterIcon />}
              label={FILTER}
              aria-description={filtered ? FILTERED : undefined}
              {...menu.trigger()}
            />
          </Tooltip>
        </CornerDot>
      ) : null}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={FILTER}
          menu={menu.drawn}
          replayUnmasked
          groups={filterEntries(tasks, filter, onFilter, shared, reader, managers, pictures)}
          onClose={menu.close}
        />
      )}
    </>
  );
}

/** One value a field's chip names, and whether it names a person or a repository, which a screen recording keeps masked. */
interface ChipValue {
  readonly value: string | null;
  readonly words: string;
  readonly masked: boolean;
}

/** What a field's chip says of its values: up to two by name, a person or a repository masked, the rest counted. */
function ChipValues({ values }: { values: readonly ChipValue[] }): React.JSX.Element {
  const more = values.length - CHIP_VALUES;

  return (
    <>
      {values.slice(0, CHIP_VALUES).map((each, at) => (
        <Fragment key={String(each.value)}>
          {at === 0 ? null : ", "}
          {each.masked ? <ReplayMask>{each.words}</ReplayMask> : each.words}
        </Fragment>
      ))}
      {more > 0 ? ` +${more}` : null}
    </>
  );
}

/** What the filter line's last place holds, after a chip for each field: its Clear. */
const FILTER_LINE = {
  CLEAR: "clear",
} as const;

/** One place on the filter line: a field's chip, with its words as last drawn, or the Clear after them. */
type FilterLineEntry =
  | { readonly key: TasksFilterField; readonly values: readonly ChipValue[] }
  | { readonly key: typeof FILTER_LINE.CLEAR };

/** The filter line's places: a chip for each field filtered, its values named in the menu's order, whatever order they were chosen in, and Clear after them; none while nothing is filtered. */
function filterLineEntries(
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  reader: ReturnType<typeof useMemberDirectory>,
  managers: GroupedManagers,
): FilterLineEntry[] {
  const fields = filteredFields(filter);

  if (fields.length === 0) return [];

  const chips = fields.map((field) => {
    const kept = filterValues(filter, field);

    const values = fieldValues(field, tasks, filter, reader, managers, false)
      .filter((each) => kept.includes(each.value))
      .map((each) => ({
        value: each.value,
        words: each.words,
        // Note that a field's none, No assignee or No repository, is the app's own words.
        masked: masksValues(field) && each.value !== null,
      }));

    return { key: field, values };
  });

  return [...chips, { key: FILTER_LINE.CLEAR }];
}

/**
 * The chips on the page's filter line, a field a chip, its values named,
 * its × lifting it, and Clear lifting them all; the line stands, hidden,
 * while the filter keeps nothing.
 */
export function TasksFilterChips({
  tasks,
  filter,
  onFilter,
  managers,
}: {
  tasks: readonly TaskSummary[];
  filter: TasksFilter;
  onFilter: (filter: TasksFilter) => void;
  /** The workspace's Managers, which a Manager's chip names (`useGroupedManagers`). */
  managers: GroupedManagers;
}): React.JSX.Element {
  const reader = useMemberDirectory();

  const listed = useMemo(
    () => filterLineEntries(tasks, filter, reader, managers),
    [tasks, filter, reader, managers],
  );

  return (
    <div
      className="tasks-filter-line flex min-w-0 flex-wrap items-center gap-control-gap [&[hidden]]:hidden"
      hidden={listed.length === 0}
    >
      {listed.map((entry) =>
        entry.key === FILTER_LINE.CLEAR ? (
          <span key={entry.key} className="tasks-filter-clear inline-flex">
            <TextButton onClick={() => onFilter({})}>Clear</TextButton>
          </span>
        ) : (
          <Chip
            key={entry.key}
            look={CHIP_LOOK.FILTER}
            removeLabel={`Clear the ${FIELD_WORDS[entry.key].toLowerCase()} filter`}
            onRemove={() => onFilter(clearedField(filter, entry.key))}
          >
            {FIELD_ICON[entry.key]}
            <ChipName>
              {`${FIELD_WORDS[entry.key]}: `}
              <ChipValues values={entry.values} />
            </ChipName>
          </Chip>
        ),
      )}
    </div>
  );
}

/** Whether a grouping draws a group for each of a fixed set of values, the workspace's members among them, which alone may stand empty. */
function groupsFixed(grouping: TasksGrouping): boolean {
  return (
    grouping === TASKS_GROUPING.STATUS ||
    grouping === TASKS_GROUPING.PRIORITY ||
    grouping === TASKS_GROUPING.ASSIGNEE ||
    grouping === TASKS_GROUPING.MANAGER
  );
}

/** Whether two displays lay the tasks out alike. */
function sameDisplay(a: TasksDisplay, b: TasksDisplay): boolean {
  return (
    a.grouping === b.grouping &&
    a.order === b.order &&
    a.emptyGroups === b.emptyGroups &&
    a.completed === b.completed &&
    a.pinnedFirst === b.pinnedFirst &&
    a.subTasks === b.subTasks &&
    a.properties.length === b.properties.length &&
    a.properties.every((property) => b.properties.includes(property))
  );
}

/** The view's menu for the List or the Board: Group by and Order by, the switches, the properties, and Reset view. */
function displayEntries({
  board,
  display,
  initial,
  onDisplay,
  shared,
}: {
  board: boolean;
  display: TasksDisplay;
  initial: TasksDisplay;
  onDisplay: (display: TasksDisplay) => void;
  shared: boolean;
}): MenuEntry[][] {
  const set = (change: Partial<TasksDisplay>) => onDisplay({ ...display, ...change });
  const grouping = board ? boardGrouping(display.grouping) : display.grouping;

  // Note that a grouping by a person kept for a workspace nobody shares now stays offered while it is chosen, so it can be chosen away.
  const groupings = (board ? BOARD_GROUPINGS : Object.values(TASKS_GROUPING)).filter(
    (each) => shared || !PERSON_GROUPINGS.includes(each) || grouping === each,
  );

  const toggle = (label: string, checked: boolean, change: Partial<TasksDisplay>): MenuAction => ({
    label,
    checked,
    mark: MENU_ITEM_MARK.SWITCH,
    stays: true,
    onSelect: () => set(change),
  });

  const offeredProperties = board ? BOARD_PROPERTIES : TASK_PROPERTY_ORDER;

  return [
    [
      {
        ...commandHead(PANEL_COMMAND.GROUP_BY),
        items: groupings.map((each) => ({
          label: TASKS_GROUPING_WORDS[each],
          icon: GROUPING_ICON[each],
          checked: grouping === each,
          onSelect: () => set({ grouping: each }),
        })),
      },
      {
        ...commandHead(PANEL_COMMAND.ORDER_BY),
        items: Object.values(TASKS_ORDER).map((each) => ({
          label: TASKS_ORDER_WORDS[each],
          icon: ORDER_ICON[each],
          checked: display.order === each,
          onSelect: () => set({ order: each }),
        })),
      },
    ],
    [
      ...(board
        ? []
        : [
            toggle("Pinned and sections first", display.pinnedFirst, {
              pinnedFirst: !display.pinnedFirst,
            }),
          ]),
      ...(groupsFixed(grouping)
        ? [
            toggle(board ? "Empty columns" : "Empty groups", display.emptyGroups, {
              emptyGroups: !display.emptyGroups,
            }),
          ]
        : []),
      toggle(TASKS_VIEW_WORDS.SHOW_SUB_TASKS, display.subTasks, { subTasks: !display.subTasks }),
    ],
    [
      {
        label: TASKS_VIEW_WORDS.SHOW_COMPLETED,
        icon: <CircleCheckIcon />,
        items: Object.values(COMPLETED_WINDOW).map((each) => ({
          label: COMPLETED_WINDOW_WORDS[each],
          checked: display.completed === each,
          onSelect: () => set({ completed: each }),
        })),
      },
    ],
    [
      {
        label: "Properties",
        icon: <EyeIcon />,
        items: offeredProperties.map((property) => ({
          label: PROPERTY_WORDS[property],
          checked: display.properties.includes(property),
          stays: true,
          onSelect: () =>
            set({
              properties: TASK_PROPERTY_ORDER.filter((each) =>
                each === property
                  ? !display.properties.includes(property)
                  : display.properties.includes(each),
              ),
            }),
        })),
      },
      resetViewAction(sameDisplay(display, initial), () => onDisplay(initial)),
    ],
  ];
}

/** The toolbar's View options for the view shown (`ViewOptions`). */
export function TasksViewOptions({
  shown,
  board,
  display,
  initial,
  onDisplay,
  shared,
  asked,
}: {
  shown: boolean;
  /** Whether the view is the Board, which offers only what its columns and cards can draw. */
  board: boolean;
  display: TasksDisplay;
  /** The view as it started, which Reset view goes back to. */
  initial: TasksDisplay;
  onDisplay: (display: TasksDisplay) => void;
  /** Whether the workspace is shared, which alone groups by assignee or creator. */
  shared: boolean;
  /** Where a phone's ⋯ stands for the button, as the Filter's (`TasksFilterButton`); none elsewhere. */
  asked?: { readonly ask: MenuAsk | undefined } | undefined;
}): React.JSX.Element {
  return (
    <ViewOptions
      shown={shown}
      asked={asked}
      groups={() => displayEntries({ board, display, initial, onDisplay, shared })}
    />
  );
}

/** The foot of a settled group the completed window leaves older tasks out of, which shows them all; nothing where it leaves none. */
export function OlderCompleted({
  older,
  onShow,
}: {
  older: number | undefined;
  onShow: () => void;
}): React.JSX.Element | null {
  if (older === undefined) return null;

  return <ShowMoreRow more={older} shown={false} onToggle={onShow} />;
}
