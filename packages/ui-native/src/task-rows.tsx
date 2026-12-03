// task-rows.tsx -- the rows a task's page and the Tasks list draw beside the task rows: a task's head, an agent, a related task, a row that opens somewhere, a place, a version, a failed read, and a description's words.

import {
  HStack,
  Image,
  Rectangle,
  Spacer,
  Button as SwiftUIButton,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityElement,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  clipped,
  disabled,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  monospacedDigit,
  onGeometryChange,
  padding,
  redacted,
} from "@expo/ui/swift-ui/modifiers";
import type { PullRequestState } from "@repo/features/agent-wire";
import {
  VERSION_CHANGE_HEARD,
  VERSION_HISTORY_WORDS,
} from "@repo/features/description-history-words";
import { VERSION_CHANGE, type VersionUnit } from "@repo/features/description-version-diff";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { needsYouWords } from "@repo/features/inbox-list-model";
import type { LinkStanding } from "@repo/features/link-standing-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { pullRequestMarkLabel, pullRequestMarkState } from "@repo/features/pull-request-model";
import {
  STARTED_STANDING,
  type StartedAgentsStanding,
  startedHeard,
  startedShown,
} from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { sinceHeard } from "@repo/features/time-format";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  type HostInstance,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import type { RowQuestion } from "./asks.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button, type ReactionPill, ReactionPills } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { HostedViews } from "./hosted-views.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { useRowInset } from "./layout-margin.js";
import { LineCounts, lineCountsHeard } from "./line-counts.js";
import {
  FoldChevron,
  type FoldWords,
  foldActions,
  type LongPressGroup,
  LongPressMenu,
  ROW_ACTION_TONE,
  ROW_HEAD_LOOK,
  ROW_TEST_ID,
  type RowAction,
  type RowFold,
  RowFrame,
  RowHead,
  type RowHeadLook,
  type RowSubmenu,
  type RowSwipe,
  RowTime,
  rowPlacement,
  StatusRing,
  useNestColumn,
} from "./list-row.js";
import { MARKDOWN_LOOK, Markdown, type MarkdownFile, type MarkdownVideo } from "./markdown.js";
import type { MarkedWords } from "./markdown-model.js";
import { AgentTile, Avatar, type Face, FailedMark, ToneGlyph, WorkingMark } from "./marks.js";
import { useAgeWhile } from "./minute.js";
import { useServiceReached } from "./offline-read-model.js";
import { type PageFollowing, PageHeader, type StandingMenus } from "./page-header.js";
import type { PictureRef } from "./picture-source.js";
import { ProblemLine } from "./problem-line.js";
import { useRollingCount } from "./rolling-count.js";
import type { RowPreview } from "./row-preview-model.js";
import { useImageInk, useRowInk } from "./selection-ink.js";
import { Text } from "./text.js";
import { type BrandColors, STATUS_TONE, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  MARK_SIZE,
  PRESS_SIZE,
  ROW_INSET,
  ROW_MIN_HEIGHT,
  SPACE,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/**
 * The placeholder words of a description while it is read, one declaration
 * its skeleton draws from (`WordsRowSkeleton`): a paragraph's lines, of
 * which only their lengths show under the system's redaction. Note that
 * they are filler no description draws loaded, since SwiftUI still names a
 * redacted text by its words and a flow waits on loaded words' own.
 */
const WORDS_SKELETON = {
  LINES: [
    "Xxxxx xxx xxxxxx xxxx xxxxxxx xxxx xxx xxxxx xxxxxxx",
    "Xxxx xxxxx xxxxxxxx xxx xxxx xxxxx xxxxxx",
    "Xxxxxxx xxx xxxx xxxxx",
  ],
} as const;

/** No link a placeholder opens. */
const OPENS_NOTHING = (): void => undefined;

/** What parts the pieces of an agent's line. */
const LINE_PART = "· ";

/** What an agent row's long-press menu opens its pull request with. */
const OPEN_PULL_REQUEST = "Open pull request";

/** How a press-through row's words read: the attention ink for what waits on you, the body's ink for a place or an act, as the panel's quiet New agent and New sub-task stand, or the muted ink for an add that ends a group, as Home's Add task does. */
export const LINK_ROW_TONE = {
  PLAIN: "plain",
  ATTENTION: "attention",
  QUIET: "quiet",
} as const;

export type LinkRowTone = (typeof LINK_ROW_TONE)[keyof typeof LINK_ROW_TONE];

/** Where a press-through row stands: among a list's rows, its glyph past the unread dot's column, or among Home's, its glyph on the task rows' 24 pt column at the margin, as Home's Automations and Add task rows stand. */
export const LINK_ROW_LOOK = {
  LIST: "list",
  HOME: "home",
} as const;

export type LinkRowLook = (typeof LINK_ROW_LOOK)[keyof typeof LINK_ROW_LOOK];

/** Each look's row head (`ROW_HEAD_LOOK`). */
const LINK_HEAD_LOOK = {
  [LINK_ROW_LOOK.LIST]: ROW_HEAD_LOOK.LIST,
  [LINK_ROW_LOOK.HOME]: ROW_HEAD_LOOK.HOME,
} as const satisfies Record<LinkRowLook, RowHeadLook>;

/** The text style each look's glyph is drawn at, so it grows with Dynamic Type: a list's at its muted line's, and Home's at its title's, as a place's row stands its glyph, nearer the task rows' 24 pt marks beside it. */
const LINK_GLYPH_STYLE = {
  [LINK_ROW_LOOK.LIST]: TYPE_ROLE.ROW_LINE,
  [LINK_ROW_LOOK.HOME]: TYPE_ROLE.ROW_TITLE,
} as const satisfies Record<LinkRowLook, (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE]>;

/** The ink a press-through row's words and glyph stand in. */
function linkInk(colors: BrandColors, tone: LinkRowTone): string {
  if (tone === LINK_ROW_TONE.ATTENTION) return colors.ATTENTION;

  if (tone === LINK_ROW_TONE.QUIET) return colors.TEXT_MUTED;

  return colors.TEXT_BODY;
}

/** A row's words at the line's end, in the time's style, in the muted ink or the one given, with tabular figures, and on the sidebar's selection in the selection's one ink. */
function EndWords({
  words,
  ink: given,
}: {
  readonly words: string;
  readonly ink?: string | undefined;
}) {
  const colors = useColors();
  const ink = useRowInk(given ?? colors.TEXT_MUTED);
  // Note that at an accessibility size the end stands under the title with the row's width, so a long name, such as a device's, wraps to a second line rather than being cut.
  const lines = useAccessibilitySize() ? 2 : 1;

  return (
    <Text
      modifiers={[font({ textStyle: TYPE_ROLE.TIME }), monospacedDigit(), ...ink, lineLimit(lines)]}
    >
      {words}
    </Text>
  );
}

/** A row's lead glyph in an ink, at a text style's size, so it grows with Dynamic Type beside the row's words: the muted line's unless the row asks for its title's. */
function LeadGlyph({
  symbol,
  ink,
  textStyle = TYPE_ROLE.ROW_LINE,
}: {
  readonly symbol: Glyph;
  readonly ink: string;
  readonly textStyle?: (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE];
}) {
  const drawn = useImageInk(ink);

  return (
    <Image
      {...glyphImage(symbol)}
      {...drawn.color}
      modifiers={[font({ textStyle }), ...drawn.modifiers]}
    />
  );
}

/**
 * A row's line under its title, in the row line's style, set in to the
 * title's words. At an
 * accessibility size each fact stands on a line of its own, as Mail's rows
 * stack, since side by side they broke mid-word.
 */
function RowLine({
  past = 0,
  children,
}: {
  /** How much more stands before the title's words, such as a parent's fold. */
  readonly past?: number | undefined;
  readonly children: ReactNode;
}) {
  const stacked = useAccessibilitySize();
  const lead = useScaledSize(MARK_SIZE.LEAD);
  // Note that the line starts where the title's words do: past the unread dot, its gutter, and the lead's column, each mark as it grows with the reader's text, and past whatever else leads the title.
  const dot = useScaledSize(MARK_SIZE.UNREAD);
  const inset = padding({ leading: dot + ROW_INSET.GUTTER + lead + SPACE.ROW + past });

  if (stacked) {
    return (
      <VStack alignment="leading" spacing={2} modifiers={[inset]}>
        {children}
      </VStack>
    );
  }

  return (
    <HStack spacing={SPACE.TIGHT + 1} alignment="center" modifiers={[inset]}>
      {children}
      <Spacer />
    </HStack>
  );
}

type TaskHeadProps = {
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly priority: TaskPriority | undefined;
  /** Who it is assigned to, or the words for no one. */
  readonly assignee: Face & { readonly nobody: boolean };
  /** Who created it and when, the line under its chips: "Created by Ada Lovelace · Oct 5". */
  readonly createdBy?: string | undefined;
  /** Who follows it, as a chip under its fields; none where it carries no followers. */
  readonly following?: PageFollowing | undefined;
  /** What a press on each of its chips offers, where the reader may change that field. */
  readonly menus?: StandingMenus | undefined;
  /** Told whether the head has scrolled wholly under the bar, each time that turns, so the bar may name the task once its heading is out of sight; none where nothing listens. */
  readonly onUnderBar?: ((under: boolean) => void) | undefined;
};

/**
 * Tells `onUnderBar` whether the head stands wholly above where it first
 * stood, at the list's top under the bar, each time that turns. Note that
 * the first frame SwiftUI reports is taken as that place, since the page
 * opens at its top, and a pull down only moves the head below it.
 */
function useUnderBar(onUnderBar: ((under: boolean) => void) | undefined) {
  // Note that where the head first stood and whether it is under the bar are kept across frames in one holder of the hook's own, since only a turn is told.
  const [seen] = useState<{ rest: number | undefined; under: boolean }>(() => ({
    rest: undefined,
    under: false,
  }));

  if (onUnderBar === undefined) return [];

  return [
    onGeometryChange(({ y, height }) => {
      seen.rest ??= y;
      const now = y + height <= seen.rest;

      if (now === seen.under) return;
      seen.under = now;
      onUnderBar(now);
    }),
  ];
}

/**
 * A task's head as the first row of its page: its name as the page's
 * heading, its status, priority and assignee as small chips, each opening
 * the menu of its field's values where it carries one, who follows
 * it as a chip that opens them, and who created it. Its path stands in the
 * bar above until it scrolls under the bar (`onUnderBar`).
 */
export function TaskHead(props: TaskHeadProps) {
  const { name, status, priority, assignee, createdBy, following, menus } = props;
  const watched = useUnderBar(props.onUnderBar);

  return (
    <VStack
      alignment="leading"
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...watched,
      ]}
    >
      <PageHeader
        title={name}
        status={status}
        priority={priority}
        assignee={assignee}
        following={following}
        byline={createdBy}
        menus={menus}
      />
    </VStack>
  );
}

/** What an agent is doing, as its line says it: at work, failed, or at rest. */
export const AGENT_ROW_STATE = {
  WORKING: "working",
  FAILED: "failed",
  REST: "rest",
} as const;

export type AgentRowState = (typeof AGENT_ROW_STATE)[keyof typeof AGENT_ROW_STATE];

type AgentRowProps = {
  /** The row's id, which its list's `onSelect` is called with. */
  readonly id: string;
  readonly name: string;
  /** The provider whose harness it runs in, whose mark its tile wears; the hard hat where it is not known. */
  readonly harness?: ModelProvider | undefined;
  /** A Manager's face, which leads the row in its tile's place, livelier while it works, as the panel's sidebar row wears it (`ManagerGlyph`); none for any other agent. */
  readonly face?: ManagerFace | undefined;
  readonly state: AgentRowState;
  /** Where it runs: "Cloud", or the device's name; none where the list does not know it, such as the share page's, read from a snapshot. */
  readonly runsOn?: string | undefined;
  /** The glyph that leads where it runs, as the panel's row draws it: the cloud's, or its device's. */
  readonly runsOnGlyph?: Glyph | undefined;
  /** How many of its threads wait on the reader; none said at none. */
  readonly waiting: number;
  /** The task it works on, named first in its line where the list holds agents of many tasks, as ⌘K's agent rows name it; none on the task's own page. */
  readonly task?: string | undefined;
  /** The pull request it opened: its state's glyph and number in its line, and Open pull request in its long-press menu. */
  readonly pullRequest?:
    | {
        readonly number: number;
        readonly state: PullRequestState;
        /** Whether GitHub's merge queue holds it, which its glyph says as the panel's does. */
        readonly queued?: true | undefined;
        /** The lines it adds and removes, as GitHub last answered the service, which its mark ends with in the complete green and danger's red, as the desktop's task card ends its line. */
        readonly additions: number;
        readonly deletions: number;
        readonly onPress: () => void;
      }
    | undefined;
  /** What a swipe from the trailing edge reveals, such as Stop or Archive, the first of it on a full swipe. */
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  /** What a swipe from the leading edge reveals, such as a Manager's Pin, the first of it on a full swipe. */
  readonly leadingActions?: readonly RowSwipe[] | undefined;
  /** Its long press menu past its fold and its pull request, in the panel's agent menu's groups (`agentMenuGroups`): its links, Rename, Stop and Archive, and last and alone, Permanently delete. Its swipes stand behind the swipe alone. */
  readonly menu?: readonly LongPressGroup[] | undefined;
  /** What its long press lifts over its menu (`agentPreview`). */
  readonly preview?: RowPreview | undefined;
  /** What its acts ask first, such as Archive, standing by the row; none where its acts never ask. */
  readonly question?: RowQuestion | undefined;
  /** How deep it stands nested under the agent that started it, which sets it in from the list's edge; at the top unless said. */
  readonly depth?: number | undefined;
  /** The fold of the agents it started, where it started any: whether they stand open under it, and what its chevron's press does. Its caller holds it and draws them as rows of their own under it, a level deeper. */
  readonly fold?: RowFold | undefined;
  /** Where the agents it started stand, at every depth; none where it started none. */
  readonly started?: StartedAgentsStanding | undefined;
  /** Whether it said something the reader has not read, as a Manager's chat does, which its unread dot says as a task's row says its own; read unless said. */
  readonly unread?: boolean | undefined;
};

/** What an unread agent's row is heard as first, as a task's row is. */
const AGENT_UNREAD = "Unread";

/** Whether an agent's row says the agents it started stand open under it, as a task's row says its sub-tasks. */
const STARTED_SHOWN = "Agents it started shown";
const STARTED_HIDDEN = "Agents it started hidden";

/** What an agent's fold is heard as, folded and open, naming the agent. */
function startedFold(name: string): FoldWords {
  return { show: `Show agents started by ${name}`, hide: `Hide agents started by ${name}` };
}

/** What an agent row is heard as: its name, then where it stands, where it runs, its task, the agents it started, its pull request, what of it needs you, and whether the agents it started stand open. */
function agentHeard(props: AgentRowProps) {
  const { name, state, runsOn, task, started, pullRequest, waiting, fold, unread } = props;

  return {
    label: name,
    value: [
      unread === true && AGENT_UNREAD,
      state === AGENT_ROW_STATE.WORKING && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      state === AGENT_ROW_STATE.FAILED && GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
      runsOn,
      task,
      (started?.working ?? 0) > 0 && startedHeard(started?.working ?? 0, STARTED_STANDING.WORKING),
      (started?.failed ?? 0) > 0 && startedHeard(started?.failed ?? 0, STARTED_STANDING.FAILED),
      pullRequest !== undefined &&
        `Pull request #${pullRequest.number}, ${pullRequestMarkLabel(pullRequest)}, ${lineCountsHeard(pullRequest.additions, pullRequest.deletions)}`,
      waiting > 0 && needsYouWords(waiting),
      fold !== undefined && (fold.open ? STARTED_SHOWN : STARTED_HIDDEN),
    ],
  };
}

/** An agent's pull request in its line: its state's glyph, its number, and the lines it adds and removes, which the row's long-press menu opens. */
function PullRequestMark({
  pullRequest,
}: {
  readonly pullRequest: NonNullable<AgentRowProps["pullRequest"]>;
}) {
  const colors = useColors();
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];

  // Note that the mark keeps its whole width ahead of the state's words, so a narrow line, such as the folded Duo's, cuts "Working" beside its mark rather than a count of lines.
  return (
    <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[layoutPriority(1)]}>
      <ToneGlyph glyph={look.symbol} tone={look.tone} textStyle={TYPE_ROLE.ROW_LINE} hidden />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          monospacedDigit(),
          foregroundStyle(colors.TEXT_MUTED),
          accessibilityValue(pullRequestMarkLabel(pullRequest)),
        ]}
      >
        {`#${pullRequest.number}`}
      </Text>
      <LineCounts
        additions={pullRequest.additions}
        deletions={pullRequest.deletions}
        textStyle={TYPE_ROLE.ROW_LINE}
      />
    </HStack>
  );
}

/** The row's menu act that opens its pull request, its number and state under its words; none without one. */
function pullRequestActions(pullRequest: AgentRowProps["pullRequest"]): readonly RowAction[] {
  if (pullRequest === undefined) return [];

  return [
    {
      label: OPEN_PULL_REQUEST,
      symbol: GLYPH.PULL_REQUEST,
      detail: `#${pullRequest.number} · ${pullRequestMarkLabel(pullRequest)}`,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: pullRequest.onPress,
    },
  ];
}

/** What an agent's line says of a state, its own or the agents' it started: the spinner or the alert, then its words (Working, Failed, "2 working"). */
function AgentStateWords({
  working,
  words,
}: {
  readonly working: boolean;
  readonly words: string;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {working ? <WorkingMark /> : <FailedMark />}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          // Note that Failed stands muted beside the failed mark, which already carries the red, as the panel marks a failed agent by its glyph alone.
          foregroundStyle(colors.TEXT_MUTED),
          // Note that the words keep to one line, so where a narrow line, such as the folded Duo's, gives a pull request's mark the room first, they are cut ("Work…") rather than wrapped; at the accessibility sizes each fact stands on a line of its own (`RowLine`), where they wrap rather than cut.
          ...(stacked ? [] : [lineLimit(1)]),
        ]}
      >
        {words}
      </Text>
    </HStack>
  );
}

/**
 * One agent on a task, as a row: its tile, its name with where it runs at
 * the line's end, and under them what it is doing, how many of the agents
 * it started, at every depth, still work and failed, its pull request, and how many of its threads
 * wait on the reader, in the accent, since they want you. An agent that
 * started others leads with the fold a parent task's row leads with, whose
 * press opens them; its caller draws them as rows of their own under it, a
 * level deeper, as a task's sub-tasks stand. One that said something the
 * reader has not read, as a Manager's chat does, leads with the unread dot.
 */
export function AgentRow(props: AgentRowProps) {
  const { id, name, harness, state, runsOn, waiting, pullRequest, task, fold, started } = props;
  const depth = props.depth ?? 0;
  const colors = useColors();
  const resting = state === AGENT_ROW_STATE.REST;
  const startedWorking = started?.working ?? 0;
  const startedFailed = started?.failed ?? 0;
  const told = !resting || pullRequest !== undefined || startedWorking + startedFailed > 0;
  // Note that the facts stand one to a line at the accessibility sizes (`RowLine`), where the needs-you count leads its own line with no separator, and the tile grows with the title.
  const stacked = useAccessibilitySize();
  const tile = useScaledSize(MARK_SIZE.LEAD);
  // Note that each level stands in past the agent that started it, and the words past a fold, by a lead's column, so a nested agent's tile stands under its starter's at every size.
  const column = useNestColumn();
  const folding = startedFold(name);

  // Note that the whole row takes a press, its tile and the room between its pieces included, so a tap on the tile opens the agent as a tap on its name does.
  const row: ReactElement = (
    <VStack
      alignment="leading"
      spacing={2}
      modifiers={[
        padding({ leading: depth * column }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      <RowHead
        unread={props.unread === true}
        faded={false}
        fold={fold === undefined ? undefined : <FoldChevron fold={fold} words={folding} />}
        lead={
          <AgentTile
            harness={harness}
            size={tile}
            face={props.face}
            working={state === AGENT_ROW_STATE.WORKING}
          />
        }
        title={name}
        ink={colors.TEXT}
        end={
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {props.runsOnGlyph === undefined ? null : (
              <ToneGlyph glyph={props.runsOnGlyph} tone={STATUS_TONE.NEUTRAL} hidden />
            )}
            {runsOn === undefined ? null : <EndWords words={runsOn} />}
          </HStack>
        }
      />
      {!told && waiting === 0 && task === undefined ? null : (
        <RowLine past={fold === undefined ? 0 : column}>
          {task === undefined ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                lineLimit(stacked ? 2 : 1),
              ]}
            >
              {task}
            </Text>
          )}
          {task === undefined || (!told && waiting === 0) || stacked ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
              ]}
            >
              {LINE_PART.trim()}
            </Text>
          )}
          {resting ? null : (
            <AgentStateWords
              working={state === AGENT_ROW_STATE.WORKING}
              words={
                state === AGENT_ROW_STATE.WORKING
                  ? GLYPH_STATE_WORDS[GLYPH_STATE.WORKING]
                  : GLYPH_STATE_WORDS[GLYPH_STATE.FAILED]
              }
            />
          )}
          {startedWorking === 0 ? null : (
            <AgentStateWords
              working
              words={startedShown(startedWorking, STARTED_STANDING.WORKING)}
            />
          )}
          {startedFailed === 0 ? null : (
            <AgentStateWords
              working={false}
              words={startedShown(startedFailed, STARTED_STANDING.FAILED)}
            />
          )}
          {pullRequest === undefined ? null : <PullRequestMark pullRequest={pullRequest} />}
          {waiting === 0 ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.ACCENT_TEXT),
                layoutPriority(1),
              ]}
            >
              {`${told && !stacked ? LINE_PART : ""}${needsYouWords(waiting)}`}
            </Text>
          )}
        </RowLine>
      )}
    </VStack>
  );

  return (
    <RowFrame
      id={id}
      row={row}
      indent={(depth + (fold === undefined ? 0 : 1)) * column}
      trailingActions={props.trailingActions}
      leadingActions={props.leadingActions}
      menu={[
        [...foldActions(fold, folding), ...pullRequestActions(pullRequest)],
        ...(props.menu ?? []),
      ]}
      preview={props.preview}
      question={props.question}
      heard={agentHeard(props)}
    />
  );
}

type RelationRowProps = {
  readonly id: string;
  readonly name: string;
  readonly status: TaskStatus | undefined;
  /** How the task stands to this one: "Blocked by", "Blocks"; or, in a picker, its key or why it cannot be picked; none where its section says it, as a task's Sub-tasks does. */
  readonly relation?: string | undefined;
  /** The relation's kind's glyph, which leads its words as the panel's relation pill does, and whether it wants the reader, as a blocker still open does, which draws both in the attention ink. */
  readonly relationMark?: { readonly glyph: Glyph; readonly attention: boolean } | undefined;
  /** Whether its words stand muted: a finished task's, as the panel mutes a settled row's name, or one a picker cannot pick, as it dims a task that cannot take the relation. */
  readonly faded?: boolean | undefined;
  /** What a swipe from the trailing edge reveals, such as Remove relation. */
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  /** Menus its long press menu holds, such as Change relation. */
  readonly menuSubmenus?: readonly RowSubmenu[] | undefined;
  /** Its status as a menu its ring opens, as a task's row does (`StatusRing`); none in a picker, or where the task is unknown, where the ring is its mark alone. */
  readonly statusMenu?: RowSubmenu | undefined;
  /** Its long press menu whole, in the panel's order: a related task's Change relation and Remove relation, then the task's own menu, as its Tasks row holds it; where given, its swipes stand behind the swipe alone and `menuSubmenus` is left out. */
  readonly menu?: readonly LongPressGroup[] | undefined;
  /** What its menu's acts ask first, standing by the row (`RowAsking`); none where they never ask. */
  readonly question?: RowQuestion | undefined;
};

/** A task related to the one shown, or one a picker offers: its status ring and name, and at the line's end how it stands to this one, led by its kind's glyph where given, its swipe and long press holding what changes that. */
export function RelationRow({
  id,
  name,
  status,
  relation,
  relationMark,
  faded = false,
  trailingActions,
  menuSubmenus,
  statusMenu,
  menu,
  question,
}: RelationRowProps) {
  const colors = useColors();
  const inset = useRowInset();

  const row: ReactElement = (
    <RowHead
      unread={false}
      faded={faded}
      lead={
        status === undefined ? (
          <ToneGlyph glyph={GLYPH.TASK} tone={STATUS_TONE.NEUTRAL} textStyle={TYPE_ROLE.ROW_LINE} />
        ) : (
          <StatusRing status={status} menu={statusMenu} edge={inset.lead} />
        )
      }
      title={name}
      ink={faded ? colors.TEXT_MUTED : colors.TEXT_BODY}
      end={
        relation === undefined ? undefined : (
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {relationMark === undefined ? null : (
              <ToneGlyph
                glyph={relationMark.glyph}
                tone={relationMark.attention ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL}
                hidden
              />
            )}
            <EndWords
              words={relation}
              ink={relationMark?.attention === true ? colors.ACCENT_TEXT : undefined}
            />
          </HStack>
        )
      }
    />
  );

  return (
    <RowFrame
      id={id}
      row={row}
      trailingActions={trailingActions}
      menuSubmenus={menuSubmenus}
      menu={menu}
      question={question}
      heard={{
        label: name,
        value: [status === undefined ? undefined : TASK_STATUS_WORDS[status], relation],
      }}
    />
  );
}

type LinkRowProps = {
  readonly symbol: Glyph;
  readonly label: string;
  /** Words at the line's end in the muted ink, such as a page's age. */
  readonly detail?: string | undefined;
  readonly tone?: LinkRowTone | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
  /** What its long press holds, in the panel's right-click menu's groups for what it opens, such as a page's Copy link; none for a row that acts rather than opens, such as New agent. */
  readonly menu?: readonly LongPressGroup[] | undefined;
  /** How its lead and words stand (`LINK_ROW_LOOK`): a list's row where none is given. */
  readonly look?: LinkRowLook | undefined;
};

/**
 * A row pressed to go somewhere or act, in a row's columns: its glyph, its
 * words, and its detail at the line's end, with no mark of where it goes,
 * as the panel's draw none: Automations, New agent, a page, or the threads
 * that need you. A row that opens something, such as a page, holds the
 * panel's menu for it on a long press (`LongPressMenu`).
 */
export function LinkRow({
  symbol,
  label,
  detail,
  tone = LINK_ROW_TONE.PLAIN,
  disabled: off = false,
  onPress,
  menu,
  look: rowLook = LINK_ROW_LOOK.LIST,
}: LinkRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const ink = linkInk(colors, tone);
  const look = LINK_HEAD_LOOK[rowLook];

  // Note that Home's look stands no unread dot's column, its glyph on the task rows' column at the margin, as a task's row stands its ring.
  const dot = look === ROW_HEAD_LOOK.LIST;

  const placement = rowPlacement(colors, inset, {
    dot,
    column: look.column,
    vertical: look.vertical,
  });

  // Note that a held row stands its place in the list on the frame around its menu, as `RowFrame` does, since the menu wraps the button.
  const placed = menu === undefined ? placement : [];

  const button = (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        disabled(off),
        ...placed,
        buttonStyle("borderless"),
        accessibilityLabel(label),
        // Note that the detail is heard after the label, since the label stands for the whole row.
        ...(detail === undefined ? [] : [accessibilityValue(detail)]),
      ]}
    >
      {/* Note that the shape stands on the row's own stack, the button's label, so a press on the row's blank run past its words still goes, since a borderless button answers only where its label is hit. */}
      <HStack modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}>
        <RowHead
          look={look}
          dot={dot}
          unread={false}
          faded={false}
          lead={<LeadGlyph symbol={symbol} ink={ink} textStyle={LINK_GLYPH_STYLE[rowLook]} />}
          title={label}
          ink={ink}
          end={detail === undefined ? null : <EndWords words={detail} />}
        />
      </HStack>
    </SwiftUIButton>
  );

  if (menu === undefined) return button;

  return (
    <HStack modifiers={placement}>
      <LongPressMenu groups={menu}>{button}</LongPressMenu>
    </HStack>
  );
}

/**
 * The row that ends a group of Home's and adds to it, as Home ends a
 * section with + Add task, as Reminders ends a list with New Reminder: the
 * system's + on the task rows' column (`LINK_ROW_LOOK.HOME`) and its words
 * in the muted ink, so it reads as an act rather than a row of the group.
 */
export function AddRow({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <LinkRow
      symbol={GLYPH.ADD}
      label={label}
      tone={LINK_ROW_TONE.QUIET}
      onPress={onPress}
      look={LINK_ROW_LOOK.HOME}
    />
  );
}

type PlaceRowProps = {
  /** The id its list picks it by, as a row's own id is, so the list stands it selected while its place is in front. */
  readonly id: string;
  readonly symbol: Glyph;
  readonly label: string;
  /** How many wait there, drawn at the line's end in the attention ink, as the panel's Inbox row counts what waits on you; none at nothing. */
  readonly count?: number | undefined;
};

/**
 * A place an iPad's sidebar goes to, as the panel's sidebar heads its tasks
 * with Search, Inbox, Tasks and Automations: its glyph, its
 * name, and what waits there. It is picked through its list, as a task's
 * row is, so the place in front stands on the list's selected fill, as
 * Mail's mailboxes stand in its sidebar.
 */
export function PlaceRow({ id, symbol, label, count }: PlaceRowProps) {
  const colors = useColors();
  const counted = count !== undefined && count > 0;

  return (
    <RowFrame
      id={id}
      dot={false}
      testId={ROW_TEST_ID.PLACE}
      heard={{ label, value: [counted ? String(count) : undefined] }}
      row={
        <RowHead
          dot={false}
          unread={false}
          faded={false}
          lead={
            <LeadGlyph symbol={symbol} ink={colors.TEXT_MUTED} textStyle={TYPE_ROLE.ROW_TITLE} />
          }
          title={label}
          ink={colors.TEXT_BODY}
          end={
            counted ? (
              // Note that a selected place's count stands in the selection's one ink (`EndWords`), as iOS's sidebar turns a count with its selection, since the attention ink is copper and vanished on the copper fill.
              <EndWords words={String(count)} ink={colors.ATTENTION} />
            ) : null
          }
        />
      }
    />
  );
}

/** Who wrote a version, by the mark its row leads with: a person, an agent, or the history from before versions were kept. */
export const VERSION_WRITER = {
  PERSON: "person",
  AGENT: "agent",
  EARLIER: "earlier",
} as const;

/** A version's writer as its mark draws them: a person by their face, an agent by its tile, name and harness's mark where it is known, and the earlier history by a mark of its own. */
export type VersionWriter =
  | { readonly kind: typeof VERSION_WRITER.PERSON; readonly face: Face }
  | {
      readonly kind: typeof VERSION_WRITER.AGENT;
      readonly name: string;
      readonly harness: ModelProvider | undefined;
    }
  | { readonly kind: typeof VERSION_WRITER.EARLIER };

/** A version's writer's mark at a row's lead, as the panel's version rows lead: a person's face, an agent's tile with its harness's mark, or the history glyph for the history before versions were kept; each grows with Dynamic Type, as a face does. */
function VersionMark({ writer }: { readonly writer: VersionWriter }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.LEAD);

  switch (writer.kind) {
    case VERSION_WRITER.PERSON:
      return <Avatar name={writer.face.name} picture={writer.face.picture} size={size} />;
    case VERSION_WRITER.AGENT:
      return <AgentTile harness={writer.harness} size={size} />;
    case VERSION_WRITER.EARLIER:
      return <LeadGlyph symbol={GLYPH.HISTORY} ink={colors.TEXT_MUTED} />;
  }
}

type VersionRowProps = {
  /** Who wrote the version, as its mark draws them. */
  readonly writer: VersionWriter;
  /** The writer as the row names them, such as "You". */
  readonly name: string;
  /** What the version did, such as "3 changes". */
  readonly summary: string;
  /** When it was last saved. */
  readonly at: number;
  /** Whether it is the description as it stands, which its line says first. */
  readonly current: boolean;
  /** Whether it heads its list, which then draws no hairline over it, as a plain list in Mail or Files begins. */
  readonly first: boolean;
  readonly onPress: () => void;
  /** What its long press holds, in the panel's version row menu's groups: its links, then Restore this version on any but the description as it stands. */
  readonly menu?: readonly LongPressGroup[] | undefined;
};

/**
 * A description's version in its history, as the panel's version row stands
 * and as Mail stands a message: the writer's face, their name and the time
 * at the line's end, and what the version did under them on up to two lines,
 * "Current" leading it on the description as it stands. VoiceOver hears it
 * as one element, the writer then what it did and when, the time in words.
 */
export function VersionRow({
  writer,
  name,
  summary,
  at,
  current,
  first,
  onPress,
  menu,
}: VersionRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const said = current ? `${VERSION_HISTORY_WORDS.CURRENT} · ${summary}` : summary;
  // Note that the row's time moves on natively (`RowTime`), so the row reads its age only while VoiceOver reads what it is heard as, turning as its drawn time turns.
  const now = useAgeWhile(at, useVoiceOver());

  const placed = [
    ...rowPlacement(colors, inset),
    // Note that a headless plain list draws a hairline over its first row, which iOS's own plain lists leave out.
    ...(first ? [listRowSeparator("hidden", "top")] : []),
  ];

  const button = (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        // Note that a held row stands its place in the list on the frame around its menu, as `RowFrame` does, since the menu wraps the button.
        ...(menu === undefined ? placed : []),
        buttonStyle("borderless"),
        accessibilityLabel(name),
        accessibilityValue([said, sinceHeard(at, now)].join(", ")),
      ]}
    >
      <VStack alignment="leading" spacing={ROW_INSET.THREAD_LINE_GAP}>
        <RowHead
          unread={false}
          faded={false}
          lead={<VersionMark writer={writer} />}
          title={name}
          ink={colors.TEXT}
          end={<RowTime at={at} />}
        />
        <RowLine>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
              lineLimit(2),
            ]}
          >
            {said}
          </Text>
        </RowLine>
      </VStack>
    </SwiftUIButton>
  );

  if (menu === undefined) return button;

  return (
    <HStack modifiers={placed}>
      <LongPressMenu groups={menu}>{button}</LongPressMenu>
    </HStack>
  );
}

type FailedReadRowProps = {
  /** What could not be read, such as the description. */
  readonly label: string;
  /** The act's words, such as Try again. */
  readonly act: string;
  readonly onPress: () => void;
};

/**
 * A row saying a part of a page could not be read, as `ProblemLine` says
 * every problem in the app: the alert glyph in the attention ink standing
 * where a row's mark does, and the muted words beside it; then its one act at
 * the row's end as the system's small bordered capsule in the ink, as Mail
 * says a message could not be loaded. Note that only the capsule takes a
 * press, so the row reads as a line that says, with the act beside it.
 * While the phone does not reach the service (`ServiceReached`), it draws
 * nothing, so the page keeps what it holds and the app's one offline
 * notice says why, as the panel's line among rows says nothing offline.
 */
export function FailedReadRow({ label, act, onPress }: FailedReadRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const reached = useServiceReached();

  if (!reached) return null;

  return (
    <HStack spacing={SPACE.ROW} modifiers={rowPlacement(colors, inset)}>
      {/* Note that the line steps past the unread dot and its gutter, so its glyph stands where a row's lead mark does. */}
      <HStack modifiers={[padding({ leading: MARK_SIZE.UNREAD + ROW_INSET.GUTTER })]}>
        <ProblemLine text={label} />
      </HStack>
      <Spacer />
      <Button label={act} look={BUTTON_LOOK.BORDERED} size={BUTTON_SIZE.SMALL} onPress={onPress} />
    </HStack>
  );
}

/** How many comment threads stand open on a block, and what opens them. */
type WordsComments = {
  readonly count: number;
  /** What the count is heard as: "2 comments". */
  readonly heard: string;
  readonly onOpen: () => void;
};

type WordsRowProps = {
  readonly words: string;
  /** The task's repository, `owner/name`, whose GitHub pages are its files' chips. */
  readonly repository?: string | null | undefined;
  /** Opens a link or a chip pressed, by the address it was written as, where the app draws it or in Safari. */
  readonly onOpenLink: (address: string) => void;
  /** What a long press on the words offers, such as Comment on one block of a description; none where the words are read alone. */
  readonly menuActions?: readonly RowAction[] | undefined;
  /** The comment threads standing open on the words, counted beside them; none where none stand. */
  readonly comments?: WordsComments | undefined;
  /** How far under the words the next row stands: a page's gap after the last block, a block's own gap between blocks. */
  readonly last?: boolean | undefined;
  /** The address a picture is drawn from, by the address its words name it by, such as a description's picture read through the host; each from the address it names where none is given. */
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  /** The video a picture's address names, played in its place; none where none is given. */
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  /** The file a picture's address names, such as a description's PDF, drawn as its chip in its place. */
  readonly fileAt?: ((written: string) => MarkdownFile | undefined) | undefined;
  /** What GitHub holds of a pull request or issue a chip in the words names, by its page, which the chip says where it stands. */
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  /** Whether the words are GitHub's, whose raw HTML is read as GitHub's page draws it, every other tag unseen. */
  readonly githubWords?: boolean | undefined;
  /** How the words stand against the version before them, where they are a version's section, which a bar at their leading edge marks; none where they are read alone. */
  readonly change?: VersionUnit["change"] | undefined;
  /** Takes a press on the words, by how far in from their start it landed, as a description edited in place puts the caret there; none where the words are read alone. A link or a chip pressed still opens. */
  readonly onPressAt?: ((x: number, y: number) => void) | undefined;
  /** Tells how tall the row stands in its list each time its words are laid out, such as a description's block, whose room the field taking the words' place keeps (`FieldRow`'s `room`); none where nothing takes their place. */
  readonly onRoom?: ((room: number) => void) | undefined;
  /** Muted words standing in the words' place while they are blank, as a field's placeholder stands, so a press on them starts writing them, as an empty Notion page's prompt does; none leaves blank words blank. */
  readonly placeholder?: string | undefined;
  /** Where its words start: the screen's edge, or the rows' leading marks'; the screen's edge where none is given. */
  readonly edge?: WordsEdge | undefined;
  /** Groups its long press menu holds after its acts, such as a pull request description's Add reaction; none where it offers nothing more. */
  readonly menuGroups?: readonly LongPressGroup[] | undefined;
  /** The reactions the words wear, drawn as pills under them (`ReactionPills`); none where they wear none. */
  readonly reactions?: readonly ReactionPill[] | undefined;
  /** Whether the words stand cut to their first dozen lines or so, fading into the ground at their foot, as a long pull request description stands until Show more. */
  readonly folded?: boolean | undefined;
  /** The words comment threads stand on, by offsets into the words, each underlined and opening its thread on a press (`onOpenMarked`); none marks nothing. */
  readonly marked?: readonly MarkedWords[] | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
  /** While the words are still read: what VoiceOver hears the row as, the row standing the placeholder lines of words (`WORDS_SKELETON`) under the system's redaction in the words' place (`WordsRowSkeleton`); none once they are read. */
  readonly reading?: string | undefined;
};

/**
 * A description's words while they are read: their own row (`WordsRow`),
 * standing their placeholder lines under the system's redaction where the
 * words will stand, as Mail and Notes stand a placeholder rather than a
 * spinner where a part of a page that is already drawn is still read; heard
 * as `heard`.
 */
export function WordsRowSkeleton({ heard }: { readonly heard: string }) {
  return <WordsRow words="" onOpenLink={OPENS_NOTHING} reading={heard} />;
}

/**
 * A document's field as a row of a list, as a task's description edited in
 * place stands where its words were read: the field, grown to its words,
 * hosted in the row as the read words are, with the same insets, so the
 * words stand where they stood. Given a `room`, the row stands at least that
 * tall, the field at its top, so the list never shrinks under the reader as
 * the field takes the place of the rows that stood there.
 *
 * Note that the field lays out its words only once it stands, and stood 44
 * pt tall until then, so the list lost the read rows' whole height at once.
 * A list scrolled far down a long description then stood at its top, and
 * on a short window, the folded iPhone Duo's, the field's row stood below
 * the screen, where the list never built it: the field never took the
 * keyboard (STAG-9133).
 */
export function FieldRow({
  room,
  children,
}: {
  /** The least the row stands, in points, insets included, such as the room the rows it takes the place of stood in (`WordsRow`'s `onRoom`); none for its field's own height. */
  readonly room?: number | undefined;
  readonly children: ReactNode;
}) {
  const insets = { top: SPACE.TIGHT, bottom: SPACE.PAGE };

  return (
    <VStack
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({ leading: SPACE.EDGE, trailing: SPACE.EDGE, ...insets }),
        frame({
          maxWidth: Number.POSITIVE_INFINITY,
          minHeight: Math.max(0, (room ?? 0) - insets.top - insets.bottom),
          alignment: "topLeading",
        }),
      ]}
    >
      <HostedViews matchContents={{ vertical: true }}>
        <View>{children}</View>
      </HostedViews>
    </VStack>
  );
}

/**
 * Where a description's words start: at the screen's edge, as a task's page
 * stands them under its grouped headers, or where a list's rows start their
 * leading marks (`inset.lead`), as a pull request's page stands its heading,
 * its rows, and its words on one edge.
 */
export const WORDS_EDGE = {
  PAGE: "page",
  ROWS: "rows",
} as const;

export type WordsEdge = (typeof WORDS_EDGE)[keyof typeof WORDS_EDGE];

/** How tall folded words stand at the body's size, about twelve of its lines. */
const FOLDED_HEIGHT = 264;

/** How tall the fade at the foot of folded words stands, about two lines of the body. */
const FOLD_FADE = 44;

/** The bar a version's section wears by how it changed, as the panel's version page edges one: green for words written, red for words struck, which also stand dimmed. */
const CHANGE_BAR = {
  [VERSION_CHANGE.ADDED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.CHANGED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.REMOVED]: { color: "DANGER", dimmed: true },
} as const satisfies Record<
  keyof typeof VERSION_CHANGE_HEARD,
  { readonly color: keyof BrandColors; readonly dimmed: boolean }
>;

/**
 * How far a struck section's words fade, as the panel draws them in its quiet
 * ink. Note that it fades no further than keeps the body's ink at WCAG's
 * 4.5:1 on the ground, in the light theme and the dark: about 5:1 on white
 * and 6.7:1 on near-black.
 */
const STRUCK_OPACITY = 0.62;

/** How wide a changed section's bar stands, in points. */
const CHANGE_BAR_WIDTH = 3;

/** Whether a box was never laid out, as a run of words nested in a paragraph is not, its words measured from the paragraph. */
function unlaid(box: DOMRect): boolean {
  return box.width === 0 && box.height === 0;
}

/**
 * Where a press landed in `frame`, the view whose press it fired, in points
 * from its top left. Note that React Native measures a press's place from
 * the native view under the finger, such as a list item's own words, never
 * from the view that took the press, so a press on a list's second item
 * read as one on its first. So the view under the finger is found as laid
 * out, the nearest box from the press's target up (a nested run of words
 * standing in its paragraph's), and its offset in `frame` is added, both
 * read from the one layout, which stands true inside hosted views wherever
 * SwiftUI scrolled them.
 */
function pressWithin(event: GestureResponderEvent, frame: HostInstance | null) {
  const { locationX, locationY } = event.nativeEvent;
  // Note that the new architecture hands a press's target as its element, where the old handed its tag.
  let under: HostInstance["parentElement"] = event.target instanceof Object ? event.target : null;

  while (under !== null && unlaid(under.getBoundingClientRect())) under = under.parentElement;

  if (frame === null || under === null) return { x: locationX, y: locationY };

  const from = frame.getBoundingClientRect();
  const at = under.getBoundingClientRect();

  return { x: at.left - from.left + locationX, y: at.top - from.top + locationY };
}

/**
 * A changed section: its words in the page's own column, set in by the
 * bar's room, and the bar standing in that room the words' whole height.
 * Note that the words never stand in a row beside the bar, because a row
 * the host measured with no width of its own laid them out at their whole
 * length, so a changed section's lines ran past the page cut off rather
 * than wrapping, as an unchanged one's wrap.
 */
const CHANGED_STYLE = StyleSheet.create({
  words: { paddingLeft: CHANGE_BAR_WIDTH + SPACE.ROW },
  bar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: CHANGE_BAR_WIDTH,
    borderRadius: CHANGE_BAR_WIDTH / 2,
  },
  struck: { opacity: STRUCK_OPACITY },
});

/**
 * A version's section at its leading edge's bar, heard before the words as
 * how the section changed, since the bar itself says nothing to VoiceOver.
 */
function ChangedWords({
  change,
  children,
}: {
  readonly change: VersionUnit["change"];
  readonly children: ReactNode;
}) {
  const colors = useColors();

  if (change === VERSION_CHANGE.SAME) return children;
  const bar = CHANGE_BAR[change];

  return (
    <View style={CHANGED_STYLE.words}>
      <View
        accessible
        accessibilityLabel={VERSION_CHANGE_HEARD[change]}
        style={[CHANGED_STYLE.bar, { backgroundColor: colors[bar.color] }]}
      />
      <View style={bar.dimmed ? CHANGED_STYLE.struck : undefined}>{children}</View>
    </View>
  );
}

/** The count of a block's open comment threads at its trailing edge, as a document's margin marks them, opening them on a press. */
function CommentCount({ comments }: { readonly comments: WordsComments }) {
  const colors = useColors();
  const rolling = useRollingCount(comments.count);

  return (
    <SwiftUIButton
      onPress={comments.onOpen}
      modifiers={[buttonStyle("borderless"), accessibilityLabel(comments.heard)]}
    >
      {/* Note that the count stands in Apple's least target, the shape on that frame rather than on the button, since a borderless button takes a press only where its label is hit. */}
      {/* Note that it stands at its target's top, set down a little, so it reads level with the block's first line, a heading's or a paragraph's, rather than 22 pt down the target's middle. */}
      <HStack
        spacing={GLYPH_GAP.COMPACT}
        modifiers={[
          padding({ top: SPACE.TIGHT }),
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "top" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Image
          {...glyphImage(GLYPH.COMMENT)}
          size={MARK_SIZE.GLYPH - 2}
          color={colors.TEXT_MUTED}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME }),
            monospacedDigit(),
            foregroundStyle(colors.TEXT_MUTED),
            ...rolling,
          ]}
        >
          {String(comments.count)}
        </Text>
      </HStack>
    </SwiftUIButton>
  );
}

/**
 * A description's words as a row of a list, read-only and flat on the
 * ground: the Markdown drawn in React Native views hosted in the row, as
 * wide as the list and as tall as the words, since SwiftUI has no piece
 * that draws the panel's Markdown. Given acts, a long press lifts the words
 * over the system's menu of them, as a document's block offers Comment;
 * given comments, their count stands at the words' trailing edge.
 */
export function WordsRow({
  words,
  repository,
  onOpenLink,
  menuActions = [],
  comments,
  last = true,
  pictureSource,
  videoAt,
  fileAt,
  linkStanding,
  githubWords,
  change = VERSION_CHANGE.SAME,
  onPressAt,
  onRoom,
  placeholder,
  folded = false,
  menuGroups = [],
  reactions,
  edge = WORDS_EDGE.PAGE,
  marked,
  onOpenMarked,
  reading,
}: WordsRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const foldedHeight = useScaledSize(FOLDED_HEIGHT);
  const pressed = useRef<HostInstance>(null);

  // Note that blank words stand their placeholder, muted as a field's, which VoiceOver hears as the button it is.
  const blank = placeholder !== undefined && words.trim() === "";

  // Note that the press on written words is theirs, not VoiceOver's: the words stay read as words, each chip its own action, and the page's ⋯ edits them.
  const host = (
    <HostedViews matchContents={{ vertical: true }}>
      <Pressable
        ref={pressed}
        accessible={blank}
        accessibilityRole={blank ? "button" : undefined}
        accessibilityLabel={blank ? placeholder : undefined}
        disabled={onPressAt === undefined}
        onPress={(event) => {
          const { x, y } = pressWithin(event, pressed.current);
          onPressAt?.(x, y);
        }}
        // Note that the row stands its words with its insets above and below them, and never under the list's least row height.
        onLayout={
          onRoom === undefined
            ? undefined
            : ({ nativeEvent }) =>
                onRoom(
                  Math.max(
                    ROW_MIN_HEIGHT,
                    nativeEvent.layout.height + SPACE.TIGHT + (last ? SPACE.PAGE : SPACE.TIGHT),
                  ),
                )
        }
      >
        <ChangedWords change={change}>
          <Markdown
            words={blank ? placeholder : words}
            look={blank ? MARKDOWN_LOOK.STEPPED_BACK : undefined}
            repository={repository}
            onOpenLink={onOpenLink}
            pictureSource={pictureSource}
            videoAt={videoAt}
            fileAt={fileAt}
            linkStanding={linkStanding}
            githubWords={githubWords}
            marked={marked}
            onOpenMarked={onOpenMarked}
            headings
            diagrams
          />
        </ChangedWords>
      </Pressable>
    </HostedViews>
  );

  // Note that words still read stand as their placeholder lines, in the body's style the words are drawn in, under the system's redaction, heard as the read under way; SwiftUI draws them, since the system redacts its own words alone.
  const held =
    reading === undefined ? (
      <LongPressMenu groups={[menuActions, ...menuGroups]}>{host}</LongPressMenu>
    ) : (
      <VStack
        alignment="leading"
        spacing={SPACE.TIGHT}
        modifiers={[
          redacted(),
          accessibilityElement("ignore"),
          accessibilityLabel(reading),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {WORDS_SKELETON.LINES.map((line) => (
          <Text key={line} modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE })]}>
            {line}
          </Text>
        ))}
      </VStack>
    );

  return (
    <HStack
      alignment="top"
      spacing={SPACE.ROW}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({
          leading: edge === WORDS_EDGE.ROWS ? inset.lead : SPACE.EDGE,
          trailing: edge === WORDS_EDGE.ROWS ? inset.margin : SPACE.EDGE,
          top: SPACE.TIGHT,
          bottom: last ? SPACE.PAGE : SPACE.TIGHT,
        }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <VStack
        alignment="leading"
        spacing={SPACE.TIGHT}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        {!folded ? (
          <VStack modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}>
            {held}
          </VStack>
        ) : (
          // Note that folded words are laid out whole and cut by their frame, so a block is never split mid-structure, and their foot fades into the ground rather than cutting a line in half.
          <ZStack alignment="bottom">
            <VStack
              modifiers={[
                frame({
                  maxWidth: Number.POSITIVE_INFINITY,
                  maxHeight: foldedHeight,
                  alignment: "topLeading",
                }),
                clipped(),
              ]}
            >
              {held}
            </VStack>
            <Rectangle
              modifiers={[
                frame({ height: FOLD_FADE }),
                foregroundStyle({
                  type: "linearGradient",
                  colors: ["clear", colors.GROUND],
                  startPoint: { x: 0.5, y: 0 },
                  endPoint: { x: 0.5, y: 1 },
                }),
              ]}
            />
          </ZStack>
        )}
        {reactions === undefined || reactions.length === 0 ? null : (
          <ReactionPills pills={reactions} />
        )}
      </VStack>
      {comments === undefined || comments.count === 0 ? null : <CommentCount comments={comments} />}
    </HStack>
  );
}
