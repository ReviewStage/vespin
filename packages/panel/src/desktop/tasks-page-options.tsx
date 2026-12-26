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
import { CHIEF_OF_STAFF_WORDS, noMatchWords, noneYetWords, TERM } from "@repo/features/words";
import {
  CHIP_LOOK,
  Chip,
  ChipName,
  COLLECTION_STATE,
  type CollectionState,
  CornerDot,
  EmptyState,
  IconButton,
  MENU_DETAIL,
  MENU_ITEM_MARK,
  NoRepositoryGlyph,
  RepositoryPicture,
  type RepositoryPictures,
  ShowMoreRow,
  TextButton,
  Tooltip,
  useMenu,
} from "@repo/ui";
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
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { VirtualRowMeasurements } from "@repo/ui/virtual-rows";
import { repositoryParts } from "@repo/wire";
import type { Store } from "@tanstack/react-store";
import { Fragment, type ReactNode, useMemo } from "react";
import {
  type Actor,
  actorName,
  creatorActor,
  DELETED_ACCOUNT_ACTOR,
  memberActor,
  personActor,
} from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, actorCard, UnassignedMark } from "../actor-ref.js";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { TaskPriorityMark, TaskStatusMark } from "../entities/task-marks.js";
import { useMemberDirectory } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { ManagerMark } from "../tasks/task-standing.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { actionSearchPanel } from "./action-search-menu.js";
import { type MenuAsk, useAskedMenu } from "./phone-head.js";
import type { GroupedManagers } from "./tasks-page-managers.js";
import type { ChosenTasksStore } from "./tasks-selection.js";
import { resetViewAction, ViewOptions } from "./view-options.js";

export interface TasksViewFrame {
  readonly toolbar: ReactNode;
  readonly chips: ReactNode;
  readonly filter: TasksFilter;
  readonly display: TasksDisplay;
  readonly onDisplay: (display: TasksDisplay) => void;
  readonly settledPages?: SettledPages | undefined;
  readonly onRetrySettled?: (() => void) | undefined;
  readonly staged: boolean;
  readonly chosen?: ChosenTasksStore | undefined;
  readonly measured?: Map<string, VirtualRowMeasurements> | undefined;
  readonly column?: Store<string | undefined> | undefined;
  readonly listed: readonly TaskSummary[];
  readonly managers: GroupedManagers;
}

export const FILTER = "Filter";

export function collectionState(
  tasks: Pick<TasksControl, "listFailed" | "listRead" | "listKept">,
  empty: boolean,
): CollectionState {
  if (tasks.listFailed && empty) return COLLECTION_STATE.ERROR;

  if (!tasks.listRead && !tasks.listFailed) {
    return tasks.listKept ? COLLECTION_STATE.KEPT : COLLECTION_STATE.LOADING;
  }

  return empty ? COLLECTION_STATE.EMPTY : COLLECTION_STATE.READY;
}

export function TasksEmpty({ icon }: { icon: ReactNode }): React.JSX.Element {
  return (
    <EmptyState icon={icon} title={noneYetWords(TERM.TASK)}>
      {CHIEF_OF_STAFF_WORDS.ASK_TO_START}
    </EmptyState>
  );
}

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

const MAKER_WORDS = {
  [TASK_MAKER.PERSON]: "People",
  [TASK_MAKER.AGENT]: "Agents and automations",
} as const satisfies Record<TaskMaker, string>;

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

export const NO_CREATOR = actorName(DELETED_ACCOUNT_ACTOR);

const CHIP_VALUES = 2;

interface FieldValue {
  readonly value: string | null;
  readonly words: string;
  readonly label?: string;
  readonly icon: React.JSX.Element;
  readonly detail?: string | undefined;
  readonly card?: React.ReactNode;
}

function creatorFor(
  creatorId: string,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): Actor {
  const member = reader.members?.find((each) => each.userId === creatorId);

  if (member !== undefined) return memberActor(member, reader.readerId);
  const named = tasks.find((task) => task.createdBy?.userId === creatorId);

  return creatorActor(
    { createdBy: named?.createdBy, ownerId: named?.ownerId ?? creatorId },
    reader,
    undefined,
  );
}

export function creatorWords(
  creatorId: string | null,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): string {
  return creatorId === null ? NO_CREATOR : actorName(creatorFor(creatorId, reader, tasks));
}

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

export function assigneeWords(
  assigneeId: string | null,
  reader: ReturnType<typeof useMemberDirectory>,
  tasks: readonly TaskSummary[],
): string {
  return assigneeId === null
    ? NO_ASSIGNEE_WORDS
    : actorName(assigneeFor(assigneeId, reader, tasks));
}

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

function fieldValues(
  field: TasksFilterField,
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  reader: ReturnType<typeof useMemberDirectory>,
  managers: GroupedManagers,
  pictures: RepositoryPictures,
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

const SEARCH_MEMBERS = "Search members";
const SEARCH_REPOSITORIES = "Search repositories";

const PERSON_FIELDS: readonly TasksFilterField[] = [
  TASKS_FILTER_FIELD.ASSIGNEE,
  TASKS_FILTER_FIELD.CREATOR,
  TASKS_FILTER_FIELD.FOLLOWER,
];

const SHARED_FIELDS: readonly TasksFilterField[] = [
  TASKS_FILTER_FIELD.ASSIGNEE,
  TASKS_FILTER_FIELD.CREATOR,
];

const PERSON_GROUPINGS: readonly TasksGrouping[] = [
  TASKS_GROUPING.ASSIGNEE,
  TASKS_GROUPING.CREATOR,
];

function namesData(field: TasksFilterField): boolean {
  return PERSON_FIELDS.includes(field) || field === TASKS_FILTER_FIELD.REPOSITORY;
}

function masksValues(field: TasksFilterField): boolean {
  return namesData(field) || field === TASKS_FILTER_FIELD.MANAGER;
}

function offeredFields(shared: boolean): readonly TasksFilterField[] {
  return Object.values(TASKS_FILTER_FIELD).filter(
    (field) => shared || !SHARED_FIELDS.includes(field),
  );
}

export const FILTERED = "Filtered";

function filterEntries(
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  onFilter: (filter: TasksFilter) => void,
  shared: boolean,
  reader: ReturnType<typeof useMemberDirectory>,
  managers: GroupedManagers,
  pictures: RepositoryPictures,
): MenuEntry[][] {
  const fields: MenuEntry[] = offeredFields(shared).map((field) => {
    const kept = filterValues(filter, field);
    const head = { label: FIELD_WORDS[field], icon: FIELD_ICON[field] };

    const values = fieldValues(field, tasks, filter, reader, managers, pictures).map(
      ({ value, words, label, icon, detail, card }): MenuAction => ({
        key: value ?? undefined,
        label: label ?? words,
        icon:
          PERSON_FIELDS.includes(field) && value !== null ? (
            <ReplayPrivate>{icon}</ReplayPrivate>
          ) : (
            icon
          ),
        ...(detail !== undefined && { detail, detailPlace: MENU_DETAIL.BESIDE }),
        card,
        checked: kept.includes(value),
        stays: true,
        replayMasked: value !== null && masksValues(field),
        onSelect: () => onFilter(toggledFilter(filter, field, value)),
      }),
    );

    if (namesData(field)) {
      const person = PERSON_FIELDS.includes(field);

      return actionSearchPanel(head, {
        label: FIELD_WORDS[field],
        placeholder: person ? SEARCH_MEMBERS : SEARCH_REPOSITORIES,
        noMatch: noMatchWords(person ? TERM.MEMBER : TERM.REPOSITORY),
        actions: values,
        note: person ? memberReadNote(reader) : undefined,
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
  shown: boolean;
  tasks: readonly TaskSummary[];
  managers: GroupedManagers;
  filter: TasksFilter;
  onFilter: (filter: TasksFilter) => void;
  shared: boolean;
  asked?: { readonly ask: MenuAsk | undefined } | undefined;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  const menu = useMenu(shown);
  useAskedMenu(menu.show, asked?.ask);
  const reader = useMemberDirectory();
  const filtered = filteredFields(filter).length > 0;

  return (
    <>
      {asked === undefined ? (
        <CornerDot shown={filtered}>
          <Tooltip label={FILTER} fixedCopy>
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
          groups={filterEntries(tasks, filter, onFilter, shared, reader, managers, pictures)}
          onClose={menu.close}
        />
      )}
    </>
  );
}

interface ChipValue {
  readonly value: string | null;
  readonly words: string;
  readonly masked: boolean;
}

function ChipValues({ values }: { values: readonly ChipValue[] }): React.JSX.Element {
  const more = values.length - CHIP_VALUES;

  return (
    <>
      {values.slice(0, CHIP_VALUES).map((each, at) => (
        <Fragment key={String(each.value)}>
          {at === 0 ? null : ", "}
          {each.masked ? <ReplayPrivate>{each.words}</ReplayPrivate> : each.words}
        </Fragment>
      ))}
      {more > 0 ? ` +${more}` : null}
    </>
  );
}

const FILTER_LINE = {
  CLEAR: "clear",
} as const;

type FilterLineEntry =
  | { readonly key: TasksFilterField; readonly values: readonly ChipValue[] }
  | { readonly key: typeof FILTER_LINE.CLEAR };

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

    const values = fieldValues(field, tasks, filter, reader, managers, undefined)
      .filter((each) => kept.includes(each.value))
      .map((each) => ({
        value: each.value,
        words: each.words,
        masked: masksValues(field) && each.value !== null,
      }));

    return { key: field, values };
  });

  return [...chips, { key: FILTER_LINE.CLEAR }];
}

export function TasksFilterChips({
  tasks,
  filter,
  onFilter,
  managers,
}: {
  tasks: readonly TaskSummary[];
  filter: TasksFilter;
  onFilter: (filter: TasksFilter) => void;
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

function groupsFixed(grouping: TasksGrouping): boolean {
  return (
    grouping === TASKS_GROUPING.STATUS ||
    grouping === TASKS_GROUPING.PRIORITY ||
    grouping === TASKS_GROUPING.ASSIGNEE ||
    grouping === TASKS_GROUPING.MANAGER
  );
}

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
  board: boolean;
  display: TasksDisplay;
  initial: TasksDisplay;
  onDisplay: (display: TasksDisplay) => void;
  shared: boolean;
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
