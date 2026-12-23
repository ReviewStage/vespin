import {
  Button,
  Circle,
  DisclosureGroup,
  Group,
  HStack,
  Image,
  Label,
  Menu,
  Overlay,
  RoundedRectangle,
  Spacer,
  Toggle,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityRemoveTraits,
  accessibilityValue,
  alignmentGuide,
  background,
  buttonStyle,
  disabled,
  fixedSize,
  foregroundStyle,
  frame,
  hidden,
  layoutPriority,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listRowSeparatorTint,
  type ModifierConfig,
  menuIndicator,
  menuStyle,
  monospacedDigit,
  offset,
  onTapGesture,
  opacity,
  padding,
  tag,
  tint,
  zIndex,
} from "@expo/ui/swift-ui/modifiers";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { MatchRange } from "@repo/features/search-tokens";
import { TASK_AGENTS_STATUS, type TaskAgentsStatus } from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard, sinceText, timeOfDayText } from "@repo/features/time-format";
import { VERB } from "@repo/features/words";
import { Predicate } from "effect";
import { createContext, Fragment, type ReactElement, type ReactNode, useContext } from "react";
import { PixelRatio, useColorScheme } from "react-native";
import {
  useAccessibilitySize,
  useScaledSize,
  useSizeScale,
  useVoiceOver,
} from "./accessibility.js";
import type { RowLineage } from "./agent-tree-model.js";
import { RowAsking, type RowQuestion } from "./asks.js";
import { FoldCaretButton } from "./fold-caret.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { LookIcon, menuActContent } from "./glyph-label.js";
import { BUZZ, buzz } from "./haptics.js";
import { HeldForMenu } from "./hosted-views.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import {
  cellFocusRingOff,
  dragLink,
  dropOnRow,
  type RowDrop,
  type RowDropFill,
  rowDropCarries,
  rowHeard,
  rowMenu,
  rowSwipes,
  rowTime,
  sparedMarks,
} from "./interactions.js";
import { KIND_BADGE_HEARD, KindBadge, type KindBadgeKind } from "./kind-badge.js";
import { type RowInset, useRowInset } from "./layout-margin.js";
import { AGENT_TILE_LOOK } from "./mark-look.js";
import {
  AgentTile,
  Avatar,
  type Face,
  FailedMark,
  ManagerFace,
  PRIVATE_WORD,
  PrivateMark,
  SubTaskProgress,
  subTasksHeard,
  TaskStatusMark,
  ToneGlyph,
  UnassignedMark,
  UnreadDot,
  WorkingMark,
} from "./marks.js";
import { useAgeWhile, useMinuteWhile } from "./minute.js";
import { PickedCheck } from "./picked-check.js";
import { ReminderDue } from "./reminder-mark.js";
import { LineagedRow } from "./row-lineage.js";
import {
  choiceLook,
  filledGroups,
  type LongPressGroup,
  MENU_ICON,
  type MenuChoice,
  type MenuInks,
  type MenuLead,
  menuPressAt,
  menuTree,
  pressAt,
  ROW_ACTION_TONE,
  type RowAction,
  type RowActionTone,
  type RowMenuGroup,
  type RowSubmenu,
  type RowSwipe,
  saysUnder,
  swipeTree,
} from "./row-menu-model.js";
import {
  RowApartContext,
  RowChoosingContext,
  RowGroupedContext,
  RowOpenContext,
  RowPickContext,
  RowPickedContext,
  RowSearchedContext,
  RowSelectedContext,
  RowSidebarPickedContext,
  RowSystemLookContext,
} from "./row-open.js";
import { type PreviewTree, previewTree, type RowPreview } from "./row-preview-model.js";
import { markedWordsMarkdown, searchedTitleMarkdown } from "./searched-title-model.js";
import { sectionInk } from "./section-ink.js";
import {
  pullRequestRowMark,
  type TaskRowPullRequest,
  taskRowAgentsHeard,
} from "./task-row-model.js";
import { Text } from "./text.js";
import { type BrandColors, STATUS_TONE, toneColor, toneWash, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  LEAD_COLUMN,
  type LeadColumn,
  LINEAGE_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";
import { SYSTEM_COLOR, type SystemColor, useSystemColors } from "./tokens/swipe-colors.js";
import { TYPE_ROLE } from "./tokens/type.js";

export {
  type LongPressGroup,
  type MenuChoice,
  ROW_ACTION_TONE,
  type RowAction,
  type RowActionTone,
  type RowMenuGroup,
  type RowSubmenu,
  type RowSwipe,
};

const ROW_LINES = {
  STANDARD: { title: 1, line: 1, wrapped: 2 },
  ACCESSIBILITY: { title: 3, line: 2, wrapped: 4 },
} as const;

function useRowLines(): (typeof ROW_LINES)[keyof typeof ROW_LINES] {
  return useAccessibilitySize() ? ROW_LINES.ACCESSIBILITY : ROW_LINES.STANDARD;
}

export const ROW_HEAD_LOOK = {
  LIST: {
    column: LEAD_COLUMN.ROW,
    mark: MARK_SIZE.GLYPH,
    vertical: ROW_INSET.VERTICAL,
    gap: SPACE_OFF_GRID.S2_5,
    nest: undefined,
    rule: true,
    sidebarVertical: undefined,
  },
  HOME: {
    column: LEAD_COLUMN.TASK,
    mark: MARK_SIZE.ROW_MARK,
    vertical: ROW_INSET.MARKED_VERTICAL,
    gap: SPACE_OFF_GRID.S2_5,
    nest: undefined,
    rule: true,
    sidebarVertical: undefined,
  },
  AGENTS: {
    column: LEAD_COLUMN.TASK,
    mark: MARK_SIZE.ROW_MARK,
    vertical: LAYOUT_SIZE.HOME_ROW.VERTICAL,
    gap: LAYOUT_SIZE.HOME_ROW.GAP,
    nest: LAYOUT_SIZE.HOME_ROW.NEST,
    rule: false,
    sidebarVertical: LAYOUT_SIZE.HOME_ROW.VERTICAL,
  },
} as const satisfies Record<
  string,
  {
    readonly column: LeadColumn;
    readonly mark: number;
    readonly vertical: number;
    readonly gap: number;
    readonly nest: number | undefined;
    readonly rule: boolean;
    readonly sidebarVertical: number | undefined;
  }
>;

export type RowHeadLook = (typeof ROW_HEAD_LOOK)[keyof typeof ROW_HEAD_LOOK];

export const TaskRowLookContext = createContext<RowHeadLook>(ROW_HEAD_LOOK.HOME);

export function useOnHomeColumn(): boolean {
  const look = useContext(TaskRowLookContext);
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);

  return look === ROW_HEAD_LOOK.AGENTS && !grouped && !system;
}

const TITLE_LOOK = {
  PLAIN: "plain",
  MARKED: "marked",
} as const;

export const ROW_TEST_ID = {
  THREAD: "inbox-row",
  TASK: "task-row",
  PLACE: "place-row",
  LATER: "later-row",
  DRAFT: "draft-row",
  UNSENT: "unsent-row",
  SENT: "sent-row",
} as const;

type RowTestId = (typeof ROW_TEST_ID)[keyof typeof ROW_TEST_ID];

const HEARD_PART = ", ";

export type RowHeard = {
  readonly label: string;
  readonly value: readonly (string | undefined | false)[];
};

function heardValue(value: RowHeard["value"]): string {
  return value
    .filter((part): part is string => Predicate.isString(part) && part !== "")
    .join(HEARD_PART);
}

const UNREAD_WORDS = "Unread";
const AGENTS_SHOWN = "Agents shown";
const AGENTS_HIDDEN = "Agents hidden";
const SUB_TASKS_SHOWN = "Sub-tasks shown";
const SUB_TASKS_HIDDEN = "Sub-tasks hidden";

const SWIPE_FILL = {
  [ROW_ACTION_TONE.NEUTRAL]: SYSTEM_COLOR.GRAY,
  [ROW_ACTION_TONE.DESTRUCTIVE]: SYSTEM_COLOR.RED,
  [ROW_ACTION_TONE.READ]: SYSTEM_COLOR.BLUE,
  [ROW_ACTION_TONE.REMIND]: SYSTEM_COLOR.PURPLE,
  [ROW_ACTION_TONE.DONE]: SYSTEM_COLOR.GREEN,
  [ROW_ACTION_TONE.PIN]: SYSTEM_COLOR.ORANGE,
  [ROW_ACTION_TONE.ARCHIVE]: SYSTEM_COLOR.PURPLE,
} as const satisfies Record<RowActionTone, SystemColor>;

function menuGroupFilled(group: RowMenuGroup): boolean {
  return (group.submenus?.length ?? 0) + (group.actions?.length ?? 0) > 0;
}

const EMPTY_TREE = JSON.stringify({ groups: [] });

export type RowActs = {
  readonly heard?: RowHeard | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly leadingActions?: readonly RowSwipe[] | undefined;
  readonly menuSubmenus?: readonly RowSubmenu[] | undefined;
  readonly menuActions?: readonly RowAction[] | undefined;
  readonly menuGroups?: readonly RowMenuGroup[] | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly preview?: RowPreview | undefined;
  readonly link?: string | undefined;
  readonly question?: RowQuestion | undefined;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
};

type RowHolder = { readonly name: string } & (
  | {
      readonly status?: TaskStatus | undefined;
      readonly manager?: undefined;
      readonly writer?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly manager: { readonly face: ManagerFaceValue; readonly working: boolean };
      readonly writer?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly manager?: undefined;
      readonly writer: Face & {
        readonly agent: boolean;
        readonly harness?: ModelProvider | undefined;
      };
    }
);

type RowLead =
  | {
      readonly agent: {
        readonly face?: ManagerFaceValue | undefined;
        readonly harness?: ModelProvider | undefined;
      };
      readonly status?: undefined;
      readonly person?: undefined;
    }
  | { readonly agent?: undefined; readonly status: TaskStatus; readonly person?: undefined }
  | { readonly agent?: undefined; readonly status?: undefined; readonly person: Face };

export const ROW_AT_LOOK = {
  SINCE: "since",
  CLOCK: "clock",
} as const;

type RowAtLook = (typeof ROW_AT_LOOK)[keyof typeof ROW_AT_LOOK];

export const THREAD_ROW_LOOK = {
  INBOX: "inbox",
  PLACE: "place",
} as const;

type ThreadRowLook = (typeof THREAD_ROW_LOOK)[keyof typeof THREAD_ROW_LOOK];

type ListRowProps = RowActs & {
  readonly id: string;
  readonly title: string;
  readonly look?: ThreadRowLook | undefined;
  readonly task?: RowHolder | undefined;
  readonly line?: InboxLineKind | undefined;
  readonly summary?: string | undefined;
  readonly summaryMarks?: readonly MatchRange[] | undefined;
  readonly summaryWraps?: boolean | undefined;
  readonly glyph?: Glyph | undefined;
  readonly lead?: RowLead | undefined;
  readonly detail?: string | undefined;
  readonly atLook?: RowAtLook | undefined;
  readonly unread?: boolean | undefined;
  readonly done?: boolean | undefined;
  readonly face?: Face | undefined;
  readonly at?: number | undefined;
  readonly due?: number | undefined;
};

export type RowFold = { readonly open: boolean; readonly onToggle: () => void };

export type FoldWords = { readonly show: string; readonly hide: string };

type TaskRowLead =
  | {
      readonly status: TaskStatus;
      readonly statusMenu?: RowSubmenu | undefined;
      readonly agent?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly statusMenu?: undefined;
      readonly agent: {
        readonly kind: KindBadgeKind;
        readonly badged?: boolean | undefined;
        readonly face?: ManagerFaceValue | undefined;
        readonly harness?: ModelProvider | undefined;
        readonly working: boolean;
        readonly isPrivate?: boolean | undefined;
      };
    };

type TaskRowProps = RowActs &
  TaskRowLead & {
    readonly id: string;
    readonly name: string;
    readonly unread?: boolean | undefined;
    readonly finished?: boolean | undefined;
    readonly agents?: TaskAgentsStatus | undefined;
    readonly pullRequest?: TaskRowPullRequest | undefined;
    readonly blocked?: boolean | undefined;
    readonly subTasks?: { readonly finished: number; readonly total: number } | undefined;
    readonly assignee?: Face | undefined;
    readonly unassigned?: boolean | undefined;
    readonly at?: number | undefined;
    readonly taskKey?: string | undefined;
    readonly fold?: RowFold | undefined;
    readonly agentsFold?: RowFold | undefined;
    readonly depth?: number | undefined;
    readonly lineage?: RowLineage | undefined;
  };

export function actionButton(
  action: RowAction,
  colors: BrandColors,
  ink: string = colors.TEXT_MUTED,
  roled = true,
) {
  const destructive = roled && action.tone === ROW_ACTION_TONE.DESTRUCTIVE;

  return (
    <Button
      key={action.label}
      {...menuActContent(action.label, action.symbol, action.detail)}
      role={destructive ? "destructive" : "default"}
      onPress={action.onPress}
      modifiers={[
        ...(destructive ? [] : [tint(ink)]),
        ...(action.disabled === true ? [disabled(true)] : []),
      ]}
    />
  );
}

export function choiceContent(
  choice: MenuLead & { readonly label: string; readonly detail?: string | undefined },
  colors: BrandColors,
) {
  const look = choiceLook(choice);
  const toneInk = (tone: StatusTone) => toneColor(colors, tone);

  if (look === undefined && choice.detail === undefined) return { label: choice.label };

  if (choice.detail === undefined || !saysUnder(choice))
    return {
      children: (
        <Label
          title={choice.label}
          icon={look === undefined ? undefined : <LookIcon look={look} toneInk={toneInk} />}
        />
      ),
    };

  const head = look?.kind === MENU_ICON.GLYPH ? { ...look, under: undefined } : look;

  return {
    children: (
      <>
        <Text>{choice.label}</Text>
        <Text>{choice.detail}</Text>
        {head === undefined ? null : <LookIcon look={head} toneInk={toneInk} />}
      </>
    ),
  };
}

export function RowTime({
  at,
  look = ROW_AT_LOOK.SINCE,
}: {
  readonly at: number;
  readonly look?: RowAtLook | undefined;
}) {
  const colors = useColors();
  const clock = look === ROW_AT_LOOK.CLOCK;

  return (
    <Text
      modifiers={[
        ...(clock ? [] : [rowTime(at)]),
        font({ textStyle: TYPE_ROLE.TIME }),
        monospacedDigit(),
        foregroundStyle(colors.TEXT_MUTED),
        fixedSize(),
      ]}
    >
      {clock ? timeOfDayText(at) : sinceText(at, Date.now())}
    </Text>
  );
}

export function RailWell({
  size,
  fill,
  children,
}: {
  readonly size: number;
  readonly fill: string;
  readonly children: ReactNode;
}) {
  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      <RoundedRectangle cornerRadius={RADIUS_OFF_GRID.BLOCK} modifiers={[foregroundStyle(fill)]} />
      {children}
    </ZStack>
  );
}

const PIP_FADED_OPACITY = 0.45;

export function rowPlacement(
  colors: BrandColors,
  inset: RowInset,
  {
    selected = false,
    vertical = ROW_INSET.VERTICAL,
    indent = 0,
    dot = true,
    column,
    reach = 0,
    system = false,
    grouped = false,
    sidebarVertical,
    rule = true,
    apart = false,
  }: {
    readonly selected?: boolean | undefined;
    readonly vertical?: number | undefined;
    readonly indent?: number | undefined;
    readonly dot?: boolean | undefined;
    readonly column?: LeadColumn | undefined;
    readonly reach?: number | undefined;
    readonly system?: boolean | undefined;
    readonly grouped?: boolean | undefined;
    readonly sidebarVertical?: number | undefined;
    readonly rule?: boolean | undefined;
    readonly apart?: boolean | undefined;
  } = {},
) {
  if (system) {
    const across = inset.margin - ROW_INSET.FILL;
    const verticalFill = sidebarVertical ?? ROW_INSET.VERTICAL;

    return [
      listRowBackground("clear"),
      ...(sidebarVertical === undefined
        ? []
        : [
            listRowInsets({
              leading: inset.margin,
              trailing: inset.margin,
              top: sidebarVertical,
              bottom: sidebarVertical,
            }),
          ]),
      ...(selected
        ? [
            padding({
              leading: across,
              trailing: across + reach,
              vertical: verticalFill,
            }),
            background(
              colors.SELECTED,
              SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
            ),
            padding({
              leading: -across,
              trailing: -(across + reach),
              vertical: -verticalFill,
            }),
          ]
        : []),
    ];
  }

  if (grouped) {
    const cardVertical = vertical === ROW_INSET.VERTICAL ? ROW_INSET.CARD_VERTICAL : vertical;

    return [
      listRowBackground(selected ? colors.SELECTED : colors.RAISED),
      listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
      padding({
        leading: ROW_INSET.CARD_HORIZONTAL,
        trailing: ROW_INSET.CARD_HORIZONTAL,
        top: cardVertical,
        bottom: cardVertical,
      }),
      ...(rule && !selected ? [] : [listRowSeparator("hidden")]),
      listRowSeparatorTint(colors.CHIP_EDGE),
      alignmentGuide("listRowSeparatorLeading", inset.cardText + indent),
    ];
  }

  const leading = dot ? inset.dotted : inset.margin + (column ?? LEAD_COLUMN.ROW).gutter;

  return [
    listRowBackground("clear"),
    listRowInsets({ leading: 0, trailing: 0, top: apart ? SPACE.S4 : 0, bottom: 0 }),
    padding({
      leading: leading - ROW_INSET.FILL,
      trailing: inset.margin - ROW_INSET.FILL,
      top: vertical,
      bottom: vertical,
    }),
    ...(selected
      ? [
          padding({ trailing: reach }),
          background(
            colors.SELECTED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
          ),
          padding({ trailing: -reach }),
          listRowSeparator("hidden"),
        ]
      : []),
    padding({ horizontal: ROW_INSET.FILL }),
    ...(rule ? [] : [listRowSeparator("hidden")]),
    listRowSeparatorTint(colors.CHIP_EDGE),
    alignmentGuide("listRowSeparatorLeading", inset.text + indent),
  ];
}

function rowDropFill(
  colors: BrandColors,
  inset: RowInset,
  {
    reach = 0,
    system = false,
    grouped = false,
    sidebarVertical,
  }: {
    readonly reach?: number | undefined;
    readonly system?: boolean | undefined;
    readonly grouped?: boolean | undefined;
    readonly sidebarVertical?: number | undefined;
  },
): RowDropFill {
  if (system) {
    const across = inset.margin - ROW_INSET.FILL;
    const verticalFill = sidebarVertical ?? ROW_INSET.VERTICAL;

    return {
      color: colors.SELECTED,
      corner: RADIUS.L,
      leading: -across,
      trailing: -(across + reach),
      vertical: -verticalFill,
    };
  }

  if (grouped) return { color: colors.SELECTED, corner: 0, leading: 0, trailing: 0, vertical: 0 };

  return {
    color: colors.SELECTED,
    corner: RADIUS.M,
    leading: ROW_INSET.FILL,
    trailing: ROW_INSET.FILL - reach,
    vertical: 0,
  };
}

const KEPT_INSET_REACH = ROW_INSET.VERTICAL;

export function useKeptInsetSelection(id: string | undefined) {
  const colors = useColors();
  const inset = useRowInset();
  const selected = useContext(RowSelectedContext) === id && id !== undefined;
  const across = inset.margin - ROW_INSET.FILL;

  return {
    selected,
    fill: selected
      ? [
          padding({ horizontal: across, vertical: KEPT_INSET_REACH }),
          background(
            colors.SELECTED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
          ),
          padding({ horizontal: -across, vertical: -KEPT_INSET_REACH }),
          listRowSeparator("hidden"),
        ]
      : [],
    heard: selected ? [accessibilityAddTraits(["isSelected"])] : [],
  };
}

export function longPressTree(
  groups: readonly LongPressGroup[],
  title: string | undefined,
  colors: BrandColors,
  dark: boolean,
  preview?: PreviewTree | undefined,
): string {
  return JSON.stringify({
    title,
    groups: menuTree(groups, {
      act: colors.TEXT_MUTED,
      tone: (tone) => toneColor(colors, tone),
      section: (color) => sectionInk(color, dark),
    }),
    preview,
  });
}

export function LongPressMenu({
  groups,
  title,
  ground,
  children,
}: {
  readonly groups: readonly LongPressGroup[];
  readonly title?: string | undefined;
  readonly ground?: readonly string[] | undefined;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";

  if (filledGroups(groups).length === 0) return children;

  const tree = longPressTree(groups, title, colors, dark);
  const card = SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L });

  return (
    <HStack
      modifiers={[
        ...(ground === undefined
          ? []
          : [...ground].reverse().map((color) => background(color, card))),
        rowMenu(
          tree,
          false,
          (path) => menuPressAt(groups, path)?.(),
          ground === undefined ? 0 : RADIUS.L,
        ),
      ]}
    >
      <HeldForMenu>{children}</HeldForMenu>
    </HStack>
  );
}

function asking(content: ReactElement, question: RowQuestion | undefined): ReactElement {
  return question === undefined ? content : <RowAsking question={question}>{content}</RowAsking>;
}

export function RowFrame({
  id,
  row,
  heard,
  trailingActions = [],
  leadingActions = [],
  menuSubmenus = [],
  menuActions = [],
  menuGroups = [],
  menu: ordered,
  preview,
  link,
  question,
  onDrop,
  vertical,
  indent,
  dot,
  column,
  rule,
  sidebarVertical,
  testId,
}: RowActs & {
  readonly id: string;
  readonly row: ReactElement;
  readonly testId?: RowTestId | undefined;
  readonly vertical?: number | undefined;
  readonly indent?: number | undefined;
  readonly dot?: boolean | undefined;
  readonly column?: LeadColumn | undefined;
  readonly rule?: boolean | undefined;
  readonly sidebarVertical?: number | undefined;
}) {
  const colors = useColors();
  const inset = useRowInset();
  const fills = useSystemColors();
  const open = useContext(RowOpenContext);
  const picked = useContext(RowPickContext);
  const selected = useContext(RowSelectedContext) === id;
  const system = useContext(RowSystemLookContext);
  const grouped = useContext(RowGroupedContext);
  const apart = useContext(RowApartContext);
  const sidebarPicked = useContext(RowSidebarPickedContext);
  const disclosed = useContext(RowDisclosedContext);
  const chevronRoom = useScaledSize(DISCLOSURE_CHEVRON_ROOM);
  const choosing = useContext(RowChoosingContext);
  const pickedRows = useContext(RowPickedContext);
  const voiceOver = useVoiceOver();
  const scale = useSizeScale();
  const dark = useColorScheme() === "dark";
  const swiped = [...trailingActions, ...leadingActions];
  const groups = menuGroups.filter(menuGroupFilled);

  const opening: readonly RowAction[] =
    preview === undefined || open === undefined
      ? []
      : [
          {
            label: VERB.OPEN,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => open(id),
          },
        ];

  const menuGroupsDrawn: readonly LongPressGroup[] =
    ordered === undefined
      ? [
          opening,
          [...swiped, ...menuSubmenus, ...menuActions],
          ...groups.map((group) => [...(group.submenus ?? []), ...(group.actions ?? [])]),
        ]
      : [opening, ...ordered];

  const ownGroup =
    ordered === undefined
      ? swiped.length + menuSubmenus.length + menuActions.length > 0
      : ordered.some((group) => group.length > 0);

  const plain = choosing || (!ownGroup && groups.length === 0 && preview === undefined);

  const inks: MenuInks = {
    act: colors.TEXT_MUTED,
    tone: (tone) => toneColor(colors, tone),
    section: (color) => sectionInk(color, dark),
  };

  const tree = plain
    ? EMPTY_TREE
    : JSON.stringify({
        groups: menuTree(menuGroupsDrawn, inks),
        preview:
          preview === undefined
            ? undefined
            : previewTree(preview, {
                colors,
                tone: inks.tone,
                scale,
                dark,
                pixelRatio: PixelRatio.get(),
              }),
      });

  const pressMenu = (path: readonly number[]) => menuPressAt(menuGroupsDrawn, path)?.();

  const pickedHere = pickedRows?.has(id) === true;
  const sidebarSelected = system && sidebarPicked === id;
  const reach = disclosed ? inset.margin + chevronRoom : 0;

  const dropped = (drop: RowDrop) => {
    const others = { ...drop, texts: drop.texts.filter((each) => each !== link) };

    if (!rowDropCarries(others)) return;
    onDrop?.(others);
    open?.(id);
  };

  const shown =
    pickedRows === undefined ? (
      row
    ) : (
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        {row}
        <HStack modifiers={pickedHere ? [] : [hidden(), accessibilityHidden(true)]}>
          <PickedCheck />
        </HStack>
      </HStack>
    );

  const frameModifiers = [
    ...(pickedHere ? [accessibilityAddTraits(["isSelected"])] : []),
    tag(id),
    ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
    ...rowPlacement(colors, inset, {
      selected: selected || sidebarSelected,
      vertical,
      indent,
      dot,
      column,
      rule,
      reach,
      system,
      grouped,
      sidebarVertical,
      apart,
    }),
    ...(onDrop === undefined || choosing
      ? []
      : [
          dropOnRow(
            rowDropFill(colors, inset, { reach, system, grouped, sidebarVertical }),
            dropped,
          ),
        ]),
    ...(heard === undefined
      ? []
      : [
          accessibilityElement("ignore"),
          accessibilityLabel(heard.label),
          accessibilityValue(heardValue(heard.value)),
          ...(open === undefined ? [] : [accessibilityAddTraits(["isButton"])]),
          rowHeard(tree, pressMenu),
        ]),
    ...(link === undefined ? [] : [dragLink(link)]),
    ...(sidebarSelected && open !== undefined && !choosing
      ? [
          onTapGesture(() => {
            picked?.();
            open(id);
          }),
        ]
      : []),
    ...(open === undefined ? [] : [cellFocusRingOff()]),
  ];

  if (plain) {
    return <HStack modifiers={frameModifiers}>{asking(shown, question)}</HStack>;
  }

  const menu = asking(
    <HStack modifiers={[rowMenu(tree, preview !== undefined, pressMenu)]}>
      <HeldForMenu>{shown}</HeldForMenu>
    </HStack>,
    question,
  );

  if (swiped.length === 0 || (voiceOver && heard !== undefined)) {
    return <HStack modifiers={frameModifiers}>{menu}</HStack>;
  }

  return (
    <HStack modifiers={[swipesOf(trailingActions, leadingActions, fills, inks), ...frameModifiers]}>
      {menu}
    </HStack>
  );
}

function swipesOf(
  trailing: readonly RowSwipe[],
  leading: readonly RowSwipe[],
  fills: ReturnType<typeof useSystemColors>,
  inks: MenuInks,
): ModifierConfig {
  const fill = (tone: RowActionTone) => fills[SWIPE_FILL[tone]];
  const edges = [trailing, leading] as const;
  const swipes = JSON.stringify(edges.map((edge) => swipeTree(edge, fill, inks)));

  return rowSwipes(swipes, (path) => pressAt(edges, path)?.());
}

export function useRowSwipes(
  trailing: readonly RowSwipe[],
  leading: readonly RowSwipe[],
): ModifierConfig | undefined {
  const colors = useColors();
  const fills = useSystemColors();
  const dark = useColorScheme() === "dark";

  if (trailing.length + leading.length === 0) return undefined;

  const inks: MenuInks = {
    act: colors.TEXT_MUTED,
    tone: (tone) => toneColor(colors, tone),
    section: (color) => sectionInk(color, dark),
  };

  return swipesOf(trailing, leading, fills, inks);
}

function TitleWords({
  title,
  modifiers,
}: {
  readonly title: string;
  readonly modifiers: readonly ModifierConfig[];
}) {
  const marked = searchedTitleMarkdown(title, useContext(RowSearchedContext));

  return marked === undefined ? (
    <Text key={TITLE_LOOK.PLAIN} modifiers={[...modifiers]}>
      {title}
    </Text>
  ) : (
    <Text key={TITLE_LOOK.MARKED} markdownEnabled modifiers={[...modifiers]}>
      {marked}
    </Text>
  );
}

type RowSparedMark = {
  readonly key: string;
  readonly mark: ReactNode;
  readonly drops?: number | undefined;
};

type RowSpared = {
  readonly after: readonly RowSparedMark[];
  readonly end: readonly RowSparedMark[];
  readonly endInset: number;
};

export function RowHead({
  look = ROW_HEAD_LOOK.LIST,
  dot = true,
  unread,
  faded,
  fold,
  mark,
  lead,
  beside,
  title,
  field,
  after,
  ink,
  end,
  trail,
  spared,
}: {
  readonly look?: RowHeadLook | undefined;
  readonly dot?: boolean | undefined;
  readonly unread: boolean;
  readonly faded: boolean;
  readonly fold?: ReactNode;
  readonly mark?: ReactNode;
  readonly lead: ReactNode;
  readonly beside?: ReactNode;
  readonly title: string;
  readonly field?: ReactNode;
  readonly after?: ReactNode;
  readonly ink: string;
  readonly end: ReactNode;
  readonly trail?: ReactNode;
  readonly spared?: RowSpared | undefined;
}) {
  const colors = useColors();
  const system = useContext(RowSystemLookContext);
  const grouped = useContext(RowGroupedContext);
  const lines = useRowLines();
  const stacked = useAccessibilitySize();
  const railGrouped = grouped && !system;

  const leadWidth = useScaledSize(
    (system ? LEAD_COLUMN.SIDEBAR : railGrouped ? LEAD_COLUMN.RAIL : look.column).width,
  );

  const pipSize = useScaledSize(MARK_SIZE.DOT);

  const titled = field ?? (
    <TitleWords
      title={title}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "regular" }),
        foregroundStyle(ink),
        lineLimit(lines.title),
      ]}
    />
  );

  const wordsWith = (afterTitle: ReactNode) =>
    afterTitle === undefined ? (
      titled
    ) : (
      <HStack spacing={SPACE.S1}>
        {titled}
        {afterTitle}
      </HStack>
    );

  const sparedMarksOf = (given: RowSpared) =>
    given.after.length + given.end.length === 0 ? (
      <Spacer minLength={SPACE_OFF_GRID.S2_5} />
    ) : (
      <Group
        modifiers={[
          sparedMarks({
            drops: [...given.after, ...given.end].map((piece) => piece.drops ?? 0),
            ends: [...given.after.map(() => false), ...given.end.map(() => true)],
            endGap: END_GAP,
            gap: SPACE.S5,
            bareGap: SPACE_OFF_GRID.S2_5,
            endInset: given.endInset,
          }),
        ]}
      >
        {given.after.map((piece) => (
          <HStack key={piece.key} modifiers={[padding({ leading: SPACE.S1 }), fixedSize()]}>
            {piece.mark}
          </HStack>
        ))}
        {given.end.map((piece) => (
          <Fragment key={piece.key}>{piece.mark}</Fragment>
        ))}
      </Group>
    );

  const [onlyAfter, ...moreAfter] = spared?.after ?? [];

  const fullAfter =
    onlyAfter === undefined ? undefined : moreAfter.length === 0 ? (
      onlyAfter.mark
    ) : (
      <HStack spacing={SPACE.S1}>
        {[onlyAfter, ...moreAfter].map((piece) => (
          <Fragment key={piece.key}>{piece.mark}</Fragment>
        ))}
      </HStack>
    );

  const fullEnd =
    spared === undefined || spared.end.length === 0 ? undefined : (
      <HStack
        spacing={END_GAP}
        modifiers={
          spared.endInset === 0
            ? [fixedSize()]
            : [padding({ trailing: spared.endInset }), fixedSize()]
        }
      >
        {spared.end.map((piece) => (
          <Fragment key={piece.key}>{piece.mark}</Fragment>
        ))}
      </HStack>
    );

  const fitted =
    spared === undefined || stacked ? undefined : (
      <HStack spacing={0}>
        <HStack modifiers={[layoutPriority(1)]}>{titled}</HStack>
        {sparedMarksOf(spared)}
      </HStack>
    );

  const leadSlot = <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>;

  const led = (
    <HStack spacing={SPACE_OFF_GRID.S2_5} alignment="center">
      {fold}
      {mark === undefined ? null : (
        <HStack modifiers={[frame({ width: leadWidth })]}>{mark}</HStack>
      )}
      {dot && railGrouped && unread ? (
        <Overlay alignment="leading">
          {leadSlot}
          <Overlay.Content>
            <Circle
              modifiers={[
                frame({ width: pipSize, height: pipSize }),
                foregroundStyle(colors.ACCENT),
                opacity(faded ? PIP_FADED_OPACITY : 1),
                offset({ x: -ROW_INSET.CARD_PIP_OFFSET }),
                accessibilityHidden(),
              ]}
            />
          </Overlay.Content>
        </Overlay>
      ) : (
        leadSlot
      )}
    </HStack>
  );

  const named = (
    <HStack spacing={SPACE_OFF_GRID.S2_5} alignment={stacked ? "top" : "center"}>
      {beside}
      {stacked ? (
        <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
          {titled}
          {spared === undefined ? after : fullAfter}
          {spared === undefined ? (
            end
          ) : (
            <HStack spacing={SPACE_OFF_GRID.S2_5}>
              {fullEnd}
              {end}
            </HStack>
          )}
        </VStack>
      ) : (
        (fitted ?? wordsWith(after))
      )}
    </HStack>
  );

  const line = (
    <HStack spacing={SPACE_OFF_GRID.S2_5} alignment={stacked ? "top" : "center"}>
      <HStack
        spacing={railGrouped ? SPACE_OFF_GRID.S2_5 : look.gap}
        alignment={stacked ? "top" : "center"}
      >
        {led}
        {named}
      </HStack>
      {fitted === undefined ? <Spacer /> : null}
      {stacked ? null : end}
      {trail}
    </HStack>
  );

  if (!dot || railGrouped) return line;

  return (
    <HStack spacing={ROW_INSET.GUTTER} alignment={stacked ? "firstTextBaseline" : "center"}>
      <UnreadDot unread={unread} faded={faded} />
      {line}
    </HStack>
  );
}

function titleInk(colors: BrandColors, unread: boolean, done: boolean): string {
  if (done) return colors.TEXT_MUTED;

  return unread ? colors.TEXT : colors.TEXT_BODY;
}

function LineGlyph({ line }: { readonly line: InboxLineKind | undefined }) {
  const look = line === undefined ? undefined : INBOX_LINE_LOOK[line];

  if (look === undefined) return null;

  return <ToneGlyph glyph={look.symbol} tone={look.tone} textStyle={TYPE_ROLE.ROW_LINE} hidden />;
}

function WriterFace({
  writer,
  size,
}: {
  readonly writer: NonNullable<RowHolder["writer"]>;
  readonly size: number;
}) {
  if (writer.agent) return <AgentTile harness={writer.harness} size={size} />;

  return <Avatar name={writer.name} id={writer.id} picture={writer.picture} size={size} />;
}

function HolderMark({
  task,
  size: given = MARK_SIZE.LEAD,
}: {
  readonly task: NonNullable<ListRowProps["task"]>;
  readonly size?: number | undefined;
}) {
  const leadWidth = useScaledSize(given);

  if (task.manager !== undefined) {
    return <ManagerFace face={task.manager.face} size={leadWidth} working={task.manager.working} />;
  }

  if (task.writer !== undefined) return <WriterFace writer={task.writer} size={leadWidth} />;

  return task.status === undefined ? null : <TaskStatusMark status={task.status} />;
}

function LeadMark({ lead }: { readonly lead: RowLead }) {
  const leadWidth = useScaledSize(MARK_SIZE.ROW_RAIL);

  if (lead.person !== undefined) {
    return (
      <Avatar
        name={lead.person.name}
        id={lead.person.id}
        picture={lead.person.picture}
        size={leadWidth}
      />
    );
  }

  if (lead.agent === undefined) return <TaskStatusMark status={lead.status} />;

  return (
    <AgentTile
      harness={lead.agent.harness}
      face={lead.agent.face}
      size={leadWidth}
      look={AGENT_TILE_LOOK.BARE}
    />
  );
}

function GroupedLineGlyph({
  line,
  glyph = GLYPH.INBOX,
}: {
  readonly line: InboxLineKind | undefined;
  readonly glyph?: Glyph | undefined;
}) {
  const colors = useColors();
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const look = line === undefined ? undefined : INBOX_LINE_LOOK[line];

  if (look === undefined) {
    return (
      <RailWell size={railSize} fill={colors.CHIP_HOVER}>
        <ToneGlyph glyph={glyph} tone={STATUS_TONE.NEUTRAL} textStyle={TYPE_ROLE.ROW_LINE} hidden />
      </RailWell>
    );
  }

  return (
    <RailWell size={railSize} fill={toneWash(colors, look.tone)}>
      <ToneGlyph glyph={look.symbol} tone={look.tone} textStyle={TYPE_ROLE.ROW_LINE} hidden />
    </RailWell>
  );
}

function TaskLine({
  task,
  unread,
  done,
  end,
}: {
  readonly task: NonNullable<ListRowProps["task"]>;
  readonly unread: boolean;
  readonly done: boolean;
  readonly end: ReactNode;
}) {
  const colors = useColors();
  const lines = useRowLines();
  const stacked = useAccessibilitySize();
  const leadWidth = useScaledSize(MARK_SIZE.LEAD);

  const name = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LEAD, weight: "semibold" }),
        foregroundStyle(titleInk(colors, unread, done)),
        lineLimit(lines.title),
      ]}
    >
      {task.name}
    </Text>
  );

  return (
    <HStack spacing={ROW_INSET.GUTTER} alignment={stacked ? "firstTextBaseline" : "center"}>
      <UnreadDot unread={unread} faded={done} />
      <HStack spacing={SPACE_OFF_GRID.S2_5} alignment={stacked ? "top" : "center"}>
        <HStack modifiers={[frame({ width: leadWidth })]}>
          <HolderMark task={task} />
        </HStack>
        {stacked ? (
          <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
            {name}
            {end}
          </VStack>
        ) : (
          name
        )}
        <Spacer />
        {stacked ? null : end}
      </HStack>
    </HStack>
  );
}

function FlushLine({ children }: { readonly children: ReactNode }) {
  return (
    <HStack spacing={ROW_INSET.GUTTER} alignment="center">
      <UnreadDot unread={false} />
      {children}
      <Spacer />
    </HStack>
  );
}

function SummaryWords({
  words,
  marks,
  modifiers,
}: {
  readonly words: string;
  readonly marks: readonly MatchRange[] | undefined;
  readonly modifiers: readonly ModifierConfig[];
}) {
  const marked = marks === undefined ? undefined : markedWordsMarkdown(words, marks);

  return marked === undefined ? (
    <Text key={TITLE_LOOK.PLAIN} modifiers={[...modifiers]}>
      {words}
    </Text>
  ) : (
    <Text key={TITLE_LOOK.MARKED} markdownEnabled modifiers={[...modifiers]}>
      {marked}
    </Text>
  );
}

function ThreadLine(props: ListRowProps & { readonly flush: boolean }) {
  const { line, summary, flush, unread = false, done = false } = props;
  const colors = useColors();
  const lines = useRowLines();
  const leadWidth = useScaledSize(MARK_SIZE.LEAD);
  const words = summary?.trim() === "" ? undefined : summary;

  if (words === undefined) return null;

  const text = (
    <SummaryWords
      words={words}
      marks={props.summaryMarks}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        foregroundStyle(unread && !done ? colors.TEXT : colors.TEXT_MUTED),
        lineLimit(lines.line),
      ]}
    />
  );

  if (flush) {
    return (
      <FlushLine>
        <HStack spacing={GLYPH_GAP.COMPACT} alignment="center">
          <LineGlyph line={line} />
          {text}
        </HStack>
      </FlushLine>
    );
  }

  return (
    <HStack spacing={ROW_INSET.GUTTER} alignment="center">
      <UnreadDot unread={false} />
      <HStack spacing={SPACE_OFF_GRID.S2_5} alignment="center">
        <HStack modifiers={[frame({ width: leadWidth })]}>{null}</HStack>
        {text}
        <Spacer />
      </HStack>
    </HStack>
  );
}

export function ListRow(props: ListRowProps) {
  const { id, title, task, line, unread = false, done = false, face, at, due } = props;
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const railWidth = useScaledSize(MARK_SIZE.ROW_RAIL);
  const lines = useRowLines();
  const voiceOver = useVoiceOver();
  const minute = useMinuteWhile(voiceOver && due !== undefined);
  const aged = useAgeWhile(at, voiceOver && due === undefined);
  const now = due === undefined ? aged : minute;

  const end = (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {face === undefined ? null : (
        <Avatar name={face.name} id={face.id} picture={face.picture} size={MARK_SIZE.FACE} />
      )}
      {due !== undefined ? (
        <ReminderDue at={due} />
      ) : at === undefined ? null : (
        <RowTime at={at} look={props.atLook} />
      )}
    </HStack>
  );

  const titleModifiers = [
    font({ textStyle: TYPE_ROLE.ROW_SUBJECT, weight: "regular" }),
    foregroundStyle(titleInk(colors, unread, done)),
    lineLimit(lines.title),
  ];

  const groupedLine = props.detail ?? task?.name;
  const groupedTaskName = groupedLine?.trim() === "" ? undefined : groupedLine;
  const groupedSummary = props.summary?.trim() === "" ? undefined : props.summary?.trim();

  const row: ReactElement = grouped ? (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
      <RowHead
        unread={unread}
        faded={done}
        lead={
          task !== undefined ? (
            <HolderMark task={task} size={MARK_SIZE.ROW_RAIL} />
          ) : props.lead !== undefined ? (
            <LeadMark lead={props.lead} />
          ) : (
            <GroupedLineGlyph line={line} glyph={props.glyph} />
          )
        }
        title={title}
        ink={titleInk(colors, unread, done)}
        end={end}
      />
      {groupedTaskName === undefined ? null : (
        <HStack
          spacing={GLYPH_GAP.COMPACT}
          alignment="center"
          modifiers={[padding({ leading: railWidth + SPACE_OFF_GRID.S2_5 })]}
        >
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
              lineLimit(lines.line),
            ]}
          >
            {groupedTaskName}
          </Text>
          <Spacer />
        </HStack>
      )}
      {groupedSummary === undefined ? null : (
        <HStack
          spacing={GLYPH_GAP.COMPACT}
          alignment="center"
          modifiers={[padding({ leading: railWidth + SPACE_OFF_GRID.S2_5 })]}
        >
          {task === undefined ? null : <LineGlyph line={line} />}
          <SummaryWords
            words={props.summaryMarks === undefined ? groupedSummary : (props.summary ?? "")}
            marks={props.summaryMarks}
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(unread && !done ? colors.TEXT : colors.TEXT_MUTED),
              lineLimit(props.summaryWraps === true ? lines.wrapped : lines.line),
            ]}
          />
          <Spacer />
        </HStack>
      )}
    </VStack>
  ) : props.look === THREAD_ROW_LOOK.PLACE ? (
    <VStack alignment="leading" spacing={ROW_INSET.THREAD_LINE_GAP}>
      <RowHead
        unread={unread}
        faded={done}
        lead={task === undefined ? <LineGlyph line={line} /> : <HolderMark task={task} />}
        title={title}
        ink={titleInk(colors, unread, done)}
        end={end}
      />
      <ThreadLine
        {...props}
        summary={task?.name ?? props.summary}
        summaryMarks={task === undefined ? props.summaryMarks : undefined}
        flush={false}
      />
    </VStack>
  ) : task === undefined ? (
    <VStack alignment="leading" spacing={ROW_INSET.THREAD_LINE_GAP}>
      <RowHead
        unread={unread}
        faded={done}
        lead={<LineGlyph line={line} />}
        title={title}
        ink={titleInk(colors, unread, done)}
        end={end}
      />
      <ThreadLine {...props} flush={false} />
    </VStack>
  ) : (
    <VStack alignment="leading" spacing={0}>
      <TaskLine task={task} unread={unread} done={done} end={end} />
      <VStack alignment="leading" spacing={ROW_INSET.THREAD_PREVIEW_GAP}>
        <FlushLine>
          <TitleWords title={title} modifiers={titleModifiers} />
        </FlushLine>
        <ThreadLine {...props} flush />
      </VStack>
    </VStack>
  );

  return (
    <RowFrame
      {...props}
      id={id}
      testId={ROW_TEST_ID.THREAD}
      row={row}
      heard={props.heard ?? threadHeard(props, now)}
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : ROW_INSET.THREAD_VERTICAL}
    />
  );
}

function threadHeard(props: ListRowProps, moment: number): RowHeard {
  const { title, task, line, summary, unread = false, face, at, due } = props;
  const asks = line !== undefined && INBOX_LINE_LOOK[line]?.tone === STATUS_TONE.ATTENTION;

  return {
    label: title,
    value: [
      unread && UNREAD_WORDS,
      asks && NEEDS_YOU.LABEL,
      props.detail,
      summary?.trim(),
      task?.name,
      task?.status === undefined ? undefined : TASK_STATUS_WORDS[task.status],
      props.lead?.status === undefined ? undefined : TASK_STATUS_WORDS[props.lead.status],
      face?.name,
      due !== undefined
        ? `${REMIND_WORDS.DUE} ${dueText(due, moment)}`
        : at === undefined
          ? undefined
          : props.atLook === ROW_AT_LOOK.CLOCK
            ? timeOfDayText(at)
            : sinceHeard(at, moment),
    ],
  };
}

function taskHeard(props: TaskRowProps, moment: number): RowHeard {
  const {
    name,
    status,
    agent,
    agentsFold,
    unread = false,
    blocked = false,
    agents,
    pullRequest,
    taskKey,
    fold,
    subTasks,
    assignee,
    unassigned = false,
    at,
  } = props;

  return {
    label: name,
    value: [
      agent === undefined ? undefined : KIND_BADGE_HEARD[agent.kind],
      agent?.isPrivate === true && PRIVATE_WORD,
      unread && UNREAD_WORDS,
      status === undefined ? undefined : TASK_STATUS_WORDS[status],
      agent?.working === true && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      blocked && BLOCKED_WORDS,
      subTasks === undefined ? undefined : subTasksHeard(subTasks.finished, subTasks.total),
      ...taskRowAgentsHeard(agents, pullRequest),
      assignee?.name,
      unassigned && NO_ASSIGNEE_HEARD,
      at === undefined ? undefined : sinceHeard(at, moment),
      taskKey,
      fold !== undefined && (fold.open ? SUB_TASKS_SHOWN : SUB_TASKS_HIDDEN),
      agentsFold !== undefined && (agentsFold.open ? AGENTS_SHOWN : AGENTS_HIDDEN),
    ],
  };
}

const NO_ASSIGNEE_HEARD = "No assignee";

const BLOCKED_WORDS = "Blocked";

const SPARED_PIECE = {
  PRIVATE: "private",
  BADGE: "badge",
  BLOCKED: "blocked",
  SUB_TASKS: "sub-tasks",
  PULL_REQUEST: "pull-request",
  AGENTS: "agents",
} as const;

type SparedPiece = (typeof SPARED_PIECE)[keyof typeof SPARED_PIECE];

const SPARED_DROPS: Readonly<Record<SparedPiece, number | undefined>> = {
  [SPARED_PIECE.PRIVATE]: undefined,
  [SPARED_PIECE.BADGE]: 1,
  [SPARED_PIECE.BLOCKED]: undefined,
  [SPARED_PIECE.SUB_TASKS]: undefined,
  [SPARED_PIECE.PULL_REQUEST]: 2,
  [SPARED_PIECE.AGENTS]: 3,
};

const END_GAP = SPACE_OFF_GRID.S1_5;

function PullRequestStateMark({ pullRequest }: { readonly pullRequest: TaskRowPullRequest }) {
  const pull = pullRequestRowMark(pullRequest);

  return <ToneGlyph glyph={pull.symbol} tone={pull.tone} hidden />;
}

function TaskAgentsMark({ agents }: Pick<TaskRowProps, "agents">) {
  switch (agents?.kind) {
    case TASK_AGENTS_STATUS.FAILED:
      return <FailedMark />;
    case TASK_AGENTS_STATUS.WORKING:
      return <WorkingMark />;
    case TASK_AGENTS_STATUS.PULL_REQUEST:
      return <PullRequestStateMark pullRequest={agents.pullRequest} />;

    case TASK_AGENTS_STATUS.NONE:
    case undefined:
      return null;
    default: {
      const unhandled: never = agents;
      throw new Error(
        `A task's agents stand in no status a row draws: ${JSON.stringify(unhandled)}`,
      );
    }
  }
}

const RowDisclosedContext = createContext(false);

const DISCLOSURE_CHEVRON_ROOM = SPACE.S2;

export function RowDisclosure({
  open,
  onOpenChange,
  label,
  sidebarVertical,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly label: ReactNode;
  readonly sidebarVertical?: number | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const inset = useRowInset();
  const system = useContext(RowSystemLookContext);

  return (
    <DisclosureGroup
      isExpanded={open}
      onIsExpandedChange={(next) => {
        if (next !== open) buzz(BUZZ.SELECTION);
        onOpenChange(next);
      }}
      modifiers={[
        ...(system
          ? rowPlacement(colors, inset, { system, sidebarVertical })
          : [
              listRowInsets({ leading: 0, trailing: inset.margin, top: 0, bottom: 0 }),
              listRowBackground("clear"),
              listRowSeparator("hidden"),
            ]),
        accessibilityRemoveTraits(["isHeader"]),
      ]}
    >
      <DisclosureGroup.Label>
        <RowDisclosedContext value={true}>{label}</RowDisclosedContext>
      </DisclosureGroup.Label>
      {children}
    </DisclosureGroup>
  );
}

const SUB_TASK_FOLD: FoldWords = { show: "Show sub-tasks", hide: "Hide sub-tasks" };

const SUB_TASKS_OF = "Sub-tasks of";

const AGENTS_FOLD: FoldWords = { show: "Show agents", hide: "Hide agents" };

const AGENTS_OF = "Agents of";

const FOLD_TARGET = PRESS_SIZE;

export function FoldChevron({
  fold,
  words,
}: {
  readonly fold: RowFold;
  readonly words: FoldWords;
}) {
  const colors = useColors();
  const lead = useScaledSize(MARK_SIZE.LEAD);
  const glyph = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const target = Math.max(FOLD_TARGET, lead);
  const overhang = (target - lead) / 2;

  return (
    <Button
      onPress={() => {
        buzz(BUZZ.SELECTION);
        fold.onToggle();
      }}
      modifiers={[
        buttonStyle("borderless"),
        accessibilityLabel(fold.open ? words.hide : words.show),
        padding({ all: -overhang }),
        zIndex(1),
      ]}
    >
      <Image
        {...glyphImage(fold.open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
        size={glyph}
        color={colors.TEXT_MUTED}
        modifiers={[
          frame({ width: target, height: target }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      />
    </Button>
  );
}

const STATUS_WORD = "Status";

export function StatusRing({
  status,
  menu,
  edge,
  look = ROW_HEAD_LOOK.LIST,
}: {
  readonly status: TaskStatus;
  readonly menu: RowSubmenu | undefined;
  readonly look?: RowHeadLook | undefined;
  readonly edge: number;
}) {
  const colors = useColors();
  const choosing = useContext(RowChoosingContext);
  const lead = useScaledSize(look.column.width);
  const target = Math.max(FOLD_TARGET, lead);
  const mark = <TaskStatusMark status={status} size={look.mark} />;

  if (menu === undefined || choosing) return mark;

  const reach = {
    leading: edge,
    trailing: SPACE_OFF_GRID.S2_5,
    vertical: (target - lead) / 2,
  };

  return (
    <Menu
      label={
        <HStack
          modifiers={[
            frame({ width: lead, height: target }),
            padding({ leading: reach.leading, trailing: reach.trailing }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        >
          {mark}
        </HStack>
      }
      modifiers={[
        menuStyle("button"),
        buttonStyle("borderless"),
        menuIndicator("hidden"),
        accessibilityLabel(STATUS_WORD),
        padding({
          leading: -reach.leading,
          trailing: -reach.trailing,
          top: -reach.vertical,
          bottom: -reach.vertical,
        }),
        zIndex(1),
      ]}
    >
      {menu.choices.map((choice) => (
        <Toggle
          key={choice.label}
          {...choiceContent(choice, colors)}
          isOn={choice.on}
          onIsOnChange={() => choice.onPress()}
        />
      ))}
    </Menu>
  );
}

export function foldActions(fold: RowFold | undefined, words: FoldWords): readonly RowAction[] {
  if (fold === undefined) return [];

  return [
    {
      label: fold.open ? words.hide : words.show,
      symbol: fold.open ? GLYPH.UNFOLDED : GLYPH.FOLDED,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: fold.onToggle,
    },
  ];
}

export function useNestColumn(look: RowHeadLook = ROW_HEAD_LOOK.LIST): number {
  const column = useScaledSize(look.column.width) + look.gap;
  const nest = useScaledSize(look.nest ?? 0);

  return look.nest === undefined ? column : nest;
}

export function TaskRow(props: TaskRowProps) {
  const {
    id,
    name,
    unread = false,
    finished = false,
    taskKey,
    fold,
    agentsFold,
    depth = 0,
    lineage,
  } = props;

  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const disclosed = useContext(RowDisclosedContext);
  const minute = useAgeWhile(props.at, useVoiceOver());
  const look = useContext(TaskRowLookContext);
  const lead = useScaledSize(grouped ? MARK_SIZE.ROW_RAIL : look.column.width);
  const column = useNestColumn(look);
  const folds = [...foldActions(fold, SUB_TASK_FOLD), ...foldActions(agentsFold, AGENTS_FOLD)];

  const subTasksCaret =
    fold === undefined || disclosed ? undefined : (
      <FoldCaretButton
        open={fold.open}
        label={`${SUB_TASKS_OF} ${name}`}
        onToggle={fold.onToggle}
      />
    );

  const agentsCaret =
    agentsFold === undefined ? undefined : (
      <FoldCaretButton
        open={agentsFold.open}
        label={`${AGENTS_OF} ${name}`}
        onToggle={agentsFold.onToggle}
      />
    );

  const indent = grouped
    ? depth * column
    : depth * column + look.column.gutter + lead - LEAD_COLUMN.ROW.span;

  const agentsMarked = props.agents !== undefined && props.agents.kind !== TASK_AGENTS_STATUS.NONE;

  const system = useContext(RowSystemLookContext);

  const badged = props.agent !== undefined && props.agent.badged !== false && !system;

  const blockedMark =
    props.blocked === true ? (
      <ToneGlyph glyph={GLYPH.BLOCKED_BY} tone={STATUS_TONE.NEUTRAL} hidden />
    ) : null;

  const subTasksMark =
    props.subTasks === undefined ? null : (
      <SubTaskProgress done={props.subTasks.finished} total={props.subTasks.total} />
    );

  const timed = props.at !== undefined;

  const kept =
    props.assignee !== undefined || props.unassigned === true || timed || taskKey !== undefined;

  const pieceOf = (key: SparedPiece, mark: ReactNode): readonly RowSparedMark[] =>
    mark === null || mark === undefined ? [] : [{ key, mark, drops: SPARED_DROPS[key] }];

  const spared: RowSpared = {
    after: [
      ...pieceOf(SPARED_PIECE.PRIVATE, props.agent?.isPrivate === true ? <PrivateMark /> : null),
      ...pieceOf(
        SPARED_PIECE.BADGE,
        props.agent === undefined || !badged ? null : <KindBadge kind={props.agent.kind} />,
      ),
    ],
    end: [
      ...pieceOf(SPARED_PIECE.BLOCKED, blockedMark),
      ...pieceOf(SPARED_PIECE.SUB_TASKS, subTasksMark),
      ...pieceOf(
        SPARED_PIECE.PULL_REQUEST,
        props.pullRequest === undefined ? null : (
          <PullRequestStateMark pullRequest={props.pullRequest} />
        ),
      ),
      ...pieceOf(
        SPARED_PIECE.AGENTS,
        agentsMarked ? <TaskAgentsMark agents={props.agents} /> : null,
      ),
    ],
    endInset: kept ? -SPACE.S1 : 0,
  };

  const row: ReactElement = (
    <HStack modifiers={[padding({ leading: depth * column })]}>
      <RowHead
        look={look}
        dot={false}
        unread={unread}
        faded={finished}
        lead={
          props.agent === undefined ? (
            <StatusRing
              status={props.status}
              menu={props.statusMenu}
              edge={inset.margin + look.column.gutter}
              look={look}
            />
          ) : (
            <AgentTile
              harness={props.agent.harness}
              face={props.agent.face}
              size={lead}
              working={props.agent.working}
              look={AGENT_TILE_LOOK.BARE}
            />
          )
        }
        title={name}
        ink={titleInk(colors, unread, finished)}
        spared={spared}
        trail={
          subTasksCaret === undefined || agentsCaret === undefined ? (
            (subTasksCaret ?? agentsCaret)
          ) : (
            <HStack spacing={SPACE.S3}>
              {agentsCaret}
              {subTasksCaret}
            </HStack>
          )
        }
        end={
          !kept ? null : (
            <HStack spacing={END_GAP}>
              {props.assignee === undefined ? null : (
                <Avatar
                  name={props.assignee.name}
                  id={props.assignee.id}
                  picture={props.assignee.picture}
                  size={MARK_SIZE.FACE}
                />
              )}
              {props.unassigned === true ? <UnassignedMark size={MARK_SIZE.FACE} /> : null}
              {timed ? <RowTime at={props.at} /> : null}
              {taskKey === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.TIME }),
                    monospacedDigit(),
                    foregroundStyle(colors.TEXT_MUTED),
                    fixedSize(),
                  ]}
                >
                  {taskKey}
                </Text>
              )}
            </HStack>
          )
        }
      />
    </HStack>
  );

  const lined =
    lineage === undefined ? (
      row
    ) : (
      <LineagedRow
        id={id}
        lineage={lineage}
        step={column}
        lead={lead}
        fill={look.vertical}
        past={system ? LINEAGE_SIZE.SIDEBAR_REACH : 0}
      >
        {row}
      </LineagedRow>
    );

  return (
    <RowFrame
      {...props}
      id={id}
      testId={ROW_TEST_ID.TASK}
      row={lined}
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : look.vertical}
      indent={indent}
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : look.column}
      rule={grouped ? true : look.rule}
      sidebarVertical={look.sidebarVertical}
      menuActions={[...folds, ...(props.menuActions ?? [])]}
      menu={props.menu === undefined ? undefined : [folds, ...props.menu]}
      heard={props.heard ?? taskHeard(props, minute)}
    />
  );
}
