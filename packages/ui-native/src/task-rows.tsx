import {
  Group,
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
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  monospacedDigit,
  onGeometryChange,
  opacity,
  padding,
  redacted,
} from "@expo/ui/swift-ui/modifiers";
import type { UsageHold } from "@repo/features/agent-status";
import type { PullRequestState } from "@repo/features/agent-wire";
import {
  VERSION_CHANGE_HEARD,
  VERSION_HISTORY_WORDS,
} from "@repo/features/description-history-words";
import { VERSION_CHANGE } from "@repo/features/description-version-change";
import type { VersionUnit } from "@repo/features/description-version-diff";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { pullRequestMarkLabel, pullRequestMarkState } from "@repo/features/pull-request-model";
import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import {
  STARTED_STANDING,
  type StartedAgentsStanding,
  startedHeard,
  startedShown,
} from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import { type WriteVia, writeViaWords } from "@repo/features/write-via";
import { type ReactElement, type ReactNode, useContext, useRef, useState } from "react";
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
import { INBOX_LINE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import type { RowDrop } from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import { LineCounts } from "./line-counts.js";
import { lineCountsHeard } from "./line-counts-model.js";
import {
  FoldChevron,
  type LongPressGroup,
  RailWell,
  ROW_ACTION_TONE,
  type RowAction,
  RowFrame,
  RowHead,
  type RowSubmenu,
  type RowSwipe,
  RowTime,
  rowPlacement,
  StatusRing,
} from "./list-row.js";
import { useLoadingGraceOver } from "./loading-grace.js";
import { LongPressMenu } from "./long-press-menu.js";
import { MARKDOWN_LOOK, Markdown, type MarkdownFile, type MarkdownVideo } from "./markdown.js";
import type { MarkedWords } from "./markdown-model.js";
import { AgentTile, Avatar, type Face, FailedMark, ToneGlyph, WorkingMark } from "./marks.js";
import { useAgeWhile } from "./minute.js";
import { useServiceReached } from "./offline-read-model.js";
import { type PageFollowing, PageHeader, type StandingMenus } from "./page-header.js";
import type { PictureRef } from "./picture-source.js";
import { usePlaceholderDrawn } from "./placeholder-scope.js";
import { ProblemLine } from "./problem-line.js";
import { ReminderDue } from "./reminder-mark.js";
import { useRollingCount } from "./rolling-count.js";
import {
  type FoldWords,
  foldActions,
  ROW_HEAD_LOOK,
  ROW_TEST_ID,
  type RowActs,
  type RowFold,
  type RowHeadLook,
  TaskRowLookContext,
  useNestColumn,
  useOnHomeColumn,
} from "./row-look.js";
import { RowGroupedContext, RowSystemLookContext } from "./row-open.js";
import type { RowPreview } from "./row-preview-model.js";
import { useImageInk, useRowInk } from "./selection-ink.js";
import { Text } from "./text.js";
import { type BrandColors, STATUS_TONE, toneColor, toneWash, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  LEAD_COLUMN,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS,
  ROW_INSET,
  RULED_WORDS_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE, type TypeRole } from "./tokens/type.js";
import { UsageHoldMark } from "./usage-hold-mark.js";
import { ViaMark } from "./via-mark.js";

const WORDS_SKELETON = {
  LINES: [
    "Xxxxx xxx xxxxxx xxxx xxxxxxx xxxx xxx xxxxx xxxxxxx",
    "Xxxx xxxxx xxxxxxxx xxx xxxx xxxxx xxxxxx",
    "Xxxxxxx xxx xxxx xxxxx",
  ],
} as const;

const OPENS_NOTHING = (): void => undefined;

const LINE_PART = "· ";

const OPEN_PULL_REQUEST = "Open pull request";

export const LINK_ROW_TONE = {
  PLAIN: "plain",
  ATTENTION: "attention",
  QUIET: "quiet",
} as const;

export type LinkRowTone = (typeof LINK_ROW_TONE)[keyof typeof LINK_ROW_TONE];

export const LINK_ROW_LOOK = {
  LIST: "list",
  HOME: "home",
} as const;

export type LinkRowLook = (typeof LINK_ROW_LOOK)[keyof typeof LINK_ROW_LOOK];

const LINK_HEAD_LOOK = {
  [LINK_ROW_LOOK.LIST]: ROW_HEAD_LOOK.LIST,
  [LINK_ROW_LOOK.HOME]: ROW_HEAD_LOOK.HOME,
} as const satisfies Record<LinkRowLook, RowHeadLook>;

const LINK_GLYPH_STYLE = {
  [LINK_ROW_LOOK.LIST]: TYPE_ROLE.ROW_LINE,
  [LINK_ROW_LOOK.HOME]: TYPE_ROLE.ROW_TITLE,
} as const satisfies Record<LinkRowLook, TypeRole>;

function linkInk(colors: BrandColors, tone: LinkRowTone): string {
  if (tone === LINK_ROW_TONE.ATTENTION) return colors.ATTENTION;

  if (tone === LINK_ROW_TONE.QUIET) return colors.TEXT_MUTED;

  return colors.TEXT_BODY;
}

function EndWords({
  words,
  ink: given,
}: {
  readonly words: string;
  readonly ink?: string | undefined;
}) {
  const colors = useColors();
  const ink = useRowInk(given ?? colors.TEXT_MUTED);
  const lines = useAccessibilitySize() ? 2 : 1;

  return (
    <Text
      modifiers={[font({ textStyle: TYPE_ROLE.TIME }), monospacedDigit(), ...ink, lineLimit(lines)]}
    >
      {words}
    </Text>
  );
}

function LeadGlyph({
  symbol,
  ink,
  textStyle = TYPE_ROLE.ROW_LINE,
}: {
  readonly symbol: Glyph;
  readonly ink: string;
  readonly textStyle?: TypeRole;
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

function RowLine({
  past = 0,
  children,
}: {
  readonly past?: number | undefined;
  readonly children: ReactNode;
}) {
  const grouped = useContext(RowGroupedContext);
  const home = useOnHomeColumn();
  const stacked = useAccessibilitySize();

  const lead = useScaledSize(
    grouped ? MARK_SIZE.ROW_RAIL : home ? ROW_HEAD_LOOK.AGENTS.column.width : MARK_SIZE.LEAD,
  );

  const dot = useScaledSize(MARK_SIZE.UNREAD);

  const leading = grouped
    ? lead + SPACE_OFF_GRID.S2_5 + past
    : home
      ? lead + ROW_HEAD_LOOK.AGENTS.gap + past
      : dot + ROW_INSET.GUTTER + lead + SPACE_OFF_GRID.S2_5 + past;

  const inset = padding({ leading });

  if (stacked) {
    return (
      <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5} modifiers={[inset]}>
        {children}
      </VStack>
    );
  }

  return (
    <HStack spacing={SPACE.S1} alignment="center" modifiers={[inset]}>
      {children}
      <Spacer />
    </HStack>
  );
}

type TaskHeadProps = {
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly priority: TaskPriority | undefined;
  readonly assignee: Face & { readonly nobody: boolean };
  readonly following?: PageFollowing | undefined;
  readonly menus?: StandingMenus | undefined;
  readonly onUnderBar?: ((under: boolean) => void) | undefined;
};

function useUnderBar(onUnderBar: ((under: boolean) => void) | undefined) {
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

export function TaskHead(props: TaskHeadProps) {
  const { name, status, priority, assignee, following, menus } = props;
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
        menus={menus}
      />
    </VStack>
  );
}

const AGENT_ROW_STATE = {
  WORKING: "working",
  FAILED: "failed",
  REST: "rest",
} as const;

type AgentRowState = (typeof AGENT_ROW_STATE)[keyof typeof AGENT_ROW_STATE];

type AgentRowProps = {
  readonly id: string;
  readonly name: string;
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly state: AgentRowState;
  readonly usageHold?: UsageHold | undefined;
  readonly runsOn?: string | undefined;
  readonly runsOnGlyph?: Glyph | undefined;
  readonly task?: string | undefined;
  readonly pullRequest?:
    | {
        readonly number: number;
        readonly state: PullRequestState;
        readonly queued?: true | undefined;
        readonly additions: number;
        readonly deletions: number;
        readonly onPress: () => void;
      }
    | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly leadingActions?: readonly RowSwipe[] | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly preview?: RowPreview | undefined;
  readonly question?: RowQuestion | undefined;
  readonly depth?: number | undefined;
  readonly fold?: RowFold | undefined;
  readonly started?: StartedAgentsStanding | undefined;
  readonly unread?: boolean | undefined;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
};

const AGENT_UNREAD = "Unread";

const STARTED_SHOWN = "Agents it started shown";
const STARTED_HIDDEN = "Agents it started hidden";

function startedFold(name: string): FoldWords {
  return { show: `Show agents started by ${name}`, hide: `Hide agents started by ${name}` };
}

function agentHeard(props: AgentRowProps) {
  const { name, state, usageHold, runsOn, task, started, pullRequest, fold, unread } = props;

  return {
    label: name,
    value: [
      unread === true && AGENT_UNREAD,
      state === AGENT_ROW_STATE.WORKING && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      state === AGENT_ROW_STATE.FAILED && GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
      usageHold !== undefined && usageHoldWords(undefined, usageHold, Date.now()),
      runsOn,
      task,
      (started?.working ?? 0) > 0 && startedHeard(started?.working ?? 0, STARTED_STANDING.WORKING),
      (started?.failed ?? 0) > 0 && startedHeard(started?.failed ?? 0, STARTED_STANDING.FAILED),
      pullRequest !== undefined &&
        `Pull request #${pullRequest.number}, ${pullRequestMarkLabel(pullRequest)}, ${lineCountsHeard(pullRequest.additions, pullRequest.deletions)}`,
      fold !== undefined && (fold.open ? STARTED_SHOWN : STARTED_HIDDEN),
    ],
  };
}

function PullRequestMark({
  pullRequest,
}: {
  readonly pullRequest: NonNullable<AgentRowProps["pullRequest"]>;
}) {
  const colors = useColors();
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];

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
          foregroundStyle(colors.TEXT_MUTED),
          ...(stacked ? [] : [lineLimit(1)]),
        ]}
      >
        {words}
      </Text>
    </HStack>
  );
}

export function AgentRow(props: AgentRowProps) {
  const { id, name, harness, state, usageHold, runsOn, pullRequest, task, fold, started } = props;
  const depth = props.depth ?? 0;
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const resting = state === AGENT_ROW_STATE.REST;
  const startedWorking = started?.working ?? 0;
  const startedFailed = started?.failed ?? 0;

  const told =
    !resting ||
    usageHold !== undefined ||
    pullRequest !== undefined ||
    startedWorking + startedFailed > 0;

  const stacked = useAccessibilitySize();
  const home = useOnHomeColumn();
  const look = home ? ROW_HEAD_LOOK.AGENTS : ROW_HEAD_LOOK.LIST;
  const unread = props.unread === true;
  const tile = useScaledSize(grouped ? MARK_SIZE.ROW_RAIL : home ? look.mark : MARK_SIZE.LEAD);
  const column = useNestColumn();
  const folding = startedFold(name);

  const row: ReactElement = (
    <VStack
      alignment="leading"
      spacing={SPACE_OFF_GRID.S0_5}
      modifiers={[
        padding({ leading: depth * column }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      <RowHead
        look={look}
        dot={!home}
        unread={unread}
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
        ink={home && !unread ? colors.TEXT_BODY : colors.TEXT}
        end={
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {props.runsOnGlyph === undefined ? null : (
              <ToneGlyph glyph={props.runsOnGlyph} tone={STATUS_TONE.NEUTRAL} hidden />
            )}
            {runsOn === undefined ? null : <EndWords words={runsOn} />}
          </HStack>
        }
      />
      {!told && task === undefined ? null : (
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
          {task === undefined || !told || stacked ? null : (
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
          {usageHold === undefined ? null : <UsageHoldMark hold={usageHold} />}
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
        </RowLine>
      )}
    </VStack>
  );

  return (
    <RowFrame
      id={id}
      row={row}
      vertical={look.vertical}
      dot={!home}
      column={look.column}
      rule={look.rule}
      indent={(depth + (fold === undefined ? 0 : 1)) * column}
      trailingActions={props.trailingActions}
      leadingActions={props.leadingActions}
      menu={[
        [...foldActions(fold, folding), ...pullRequestActions(pullRequest)],
        ...(props.menu ?? []),
      ]}
      preview={props.preview}
      question={props.question}
      onDrop={props.onDrop}
      heard={agentHeard(props)}
    />
  );
}

type ThreadLinkRowProps = RowActs & {
  readonly id: string;
  readonly title: string;
  readonly holder: string;
  readonly line: InboxLineKind;
  readonly needsYou: boolean;
  readonly unread: boolean;
  readonly done: boolean;
  readonly at: number;
  readonly due?: number | undefined;
};

export function ThreadLinkRow(props: ThreadLinkRowProps) {
  const { id, title, holder, line, needsYou, unread, done, at, due } = props;
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const home = useOnHomeColumn();
  const headLook = home ? ROW_HEAD_LOOK.AGENTS : ROW_HEAD_LOOK.LIST;
  const now = useAgeWhile(at, useVoiceOver());
  const look = INBOX_LINE_LOOK[line];

  return (
    <RowFrame
      {...props}
      id={id}
      testId={ROW_TEST_ID.THREAD}
      vertical={headLook.vertical}
      dot={!home}
      column={headLook.column}
      rule={headLook.rule}
      heard={{
        label: title,
        value: [
          unread && AGENT_UNREAD,
          needsYou && NEEDS_YOU.LABEL,
          holder,
          due === undefined ? sinceHeard(at, now) : `${REMIND_WORDS.DUE} ${dueText(due, now)}`,
        ],
      }}
      row={
        <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
          <RowHead
            look={headLook}
            dot={!home}
            unread={unread}
            faded={done}
            lead={
              <ToneGlyph
                glyph={look?.symbol ?? GLYPH.THREAD}
                tone={look?.tone ?? STATUS_TONE.NEUTRAL}
                textStyle={TYPE_ROLE.ROW_TITLE}
                hidden
              />
            }
            title={title}
            ink={unread ? colors.TEXT : colors.TEXT_BODY}
            end={due === undefined ? <RowTime at={at} /> : <ReminderDue at={due} />}
          />
          <RowLine>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                lineLimit(stacked ? 2 : 1),
              ]}
            >
              {holder}
            </Text>
          </RowLine>
        </VStack>
      }
    />
  );
}

type RelationRowProps = {
  readonly id: string;
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly relation?: string | undefined;
  readonly relationMark?: { readonly glyph: Glyph; readonly attention: boolean } | undefined;
  readonly faded?: boolean | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly statusMenu?: RowSubmenu | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly question?: RowQuestion | undefined;
};

export function RelationRow({
  id,
  name,
  status,
  relation,
  relationMark,
  faded = false,
  trailingActions,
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
  readonly detail?: string | undefined;
  readonly tone?: LinkRowTone | undefined;
  readonly onPress: () => void;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly look?: LinkRowLook | undefined;
};

export function LinkRow({
  symbol,
  label,
  detail,
  tone = LINK_ROW_TONE.PLAIN,
  onPress,
  menu,
  look: given,
}: LinkRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const ink = linkInk(colors, tone);
  const inTree = useContext(TaskRowLookContext) === ROW_HEAD_LOOK.AGENTS && given === undefined;
  const system = useContext(RowSystemLookContext) && inTree;
  const home = inTree && !grouped;
  const rowLook = given ?? (home ? LINK_ROW_LOOK.HOME : LINK_ROW_LOOK.LIST);
  const look = home ? ROW_HEAD_LOOK.AGENTS : LINK_HEAD_LOOK[rowLook];

  const dot = !grouped && look === ROW_HEAD_LOOK.LIST;

  const placement = rowPlacement(colors, inset, {
    dot,
    column: grouped ? LEAD_COLUMN.RAIL : look.column,
    vertical: grouped ? ROW_INSET.CARD_VERTICAL : look.vertical,
    grouped,
    system,
    sidebarVertical: look.sidebarVertical,
    rule: look.rule,
  });

  const placed = menu === undefined ? placement : [];

  const leadGlyph = <LeadGlyph symbol={symbol} ink={ink} textStyle={LINK_GLYPH_STYLE[rowLook]} />;

  const button = (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        ...placed,
        buttonStyle("borderless"),
        accessibilityLabel(label),
        ...(detail === undefined ? [] : [accessibilityValue(detail)]),
      ]}
    >
      <HStack modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}>
        <RowHead
          look={look}
          dot={dot}
          unread={false}
          faded={false}
          lead={
            grouped ? (
              <RailWell size={railSize} fill={colors.CHIP_HOVER}>
                {leadGlyph}
              </RailWell>
            ) : (
              leadGlyph
            )
          }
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

type PullRequestRowProps = {
  readonly title: string;
  readonly number: number;
  readonly state: PullRequestState;
  readonly queued?: true | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
  readonly onPress: () => void;
};

export function PullRequestRow({
  title,
  number,
  state,
  queued,
  additions,
  deletions,
  onPress,
}: PullRequestRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const stacked = useAccessibilitySize();
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const mark = { state, queued };
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(mark)];
  const stateLabel = pullRequestMarkLabel(mark);

  const hasCounts =
    additions !== undefined && deletions !== undefined && (additions > 0 || deletions > 0);

  const statusInk =
    look.tone === STATUS_TONE.NEUTRAL ? colors.TEXT_MUTED : toneColor(colors, look.tone);

  const placement = rowPlacement(colors, inset, {
    dot: false,
    column: grouped ? LEAD_COLUMN.RAIL : undefined,
    vertical: grouped ? ROW_INSET.CARD_VERTICAL : ROW_INSET.VERTICAL,
    grouped,
  });

  const heardParts = [
    `#${number}`,
    stateLabel,
    ...(hasCounts ? [lineCountsHeard(additions, deletions)] : []),
  ];

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        ...placement,
        buttonStyle("borderless"),
        accessibilityLabel(title),
        accessibilityValue(heardParts.join(", ")),
      ]}
    >
      <VStack
        alignment="leading"
        spacing={SPACE_OFF_GRID.S0_5}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        <RowHead
          dot={false}
          unread={false}
          faded={false}
          lead={
            <RailWell size={railSize} fill={toneWash(colors, look.tone)}>
              <ToneGlyph
                glyph={look.symbol}
                tone={look.tone}
                textStyle={TYPE_ROLE.ROW_LINE}
                hidden
              />
            </RailWell>
          }
          title={title}
          ink={colors.TEXT}
          end={null}
        />
        <RowLine>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              monospacedDigit(),
              foregroundStyle(colors.TEXT_MUTED),
              layoutPriority(1),
            ]}
          >
            {`#${number}`}
          </Text>
          {hasCounts ? (
            <LineCounts
              additions={additions}
              deletions={deletions}
              textStyle={TYPE_ROLE.ROW_LINE}
            />
          ) : null}
          {stacked ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
              ]}
            >
              {LINE_PART.trim()}
            </Text>
          )}
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
              foregroundStyle(statusInk),
              ...(stacked ? [] : [lineLimit(1)]),
            ]}
          >
            {stateLabel}
          </Text>
        </RowLine>
      </VStack>
    </SwiftUIButton>
  );
}

type SectionMoreRowProps = {
  readonly label: string;
  readonly expanded?: boolean | undefined;
  readonly onPress: () => void;
};

export function SectionMoreRow({ label, expanded = false, onPress }: SectionMoreRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const railWidth = useScaledSize(MARK_SIZE.ROW_RAIL);
  const chevronSize = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  const placement = rowPlacement(colors, inset, {
    dot: false,
    column: grouped ? LEAD_COLUMN.RAIL : undefined,
    vertical: grouped ? ROW_INSET.CARD_VERTICAL : ROW_INSET.VERTICAL,
    grouped,
  });

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[...placement, buttonStyle("borderless"), accessibilityLabel(label)]}
    >
      <HStack
        spacing={GLYPH_GAP.COMPACT}
        alignment="center"
        modifiers={[
          padding({ leading: grouped ? railWidth + SPACE_OFF_GRID.S2_5 : 0 }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.ACCENT_TEXT),
          ]}
        >
          {label}
        </Text>
        <Image
          {...glyphImage(expanded ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
          size={chevronSize}
          color={colors.ACCENT_TEXT}
        />
        <Spacer />
      </HStack>
    </SwiftUIButton>
  );
}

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
  readonly id: string;
  readonly symbol: Glyph;
  readonly label: string;
  readonly count?: number | undefined;
};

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
          end={counted ? <EndWords words={String(count)} ink={colors.ATTENTION} /> : null}
        />
      }
    />
  );
}

export const VERSION_WRITER = {
  PERSON: "person",
  AGENT: "agent",
  EARLIER: "earlier",
} as const;

export type VersionWriter =
  | { readonly kind: typeof VERSION_WRITER.PERSON; readonly face: Face }
  | {
      readonly kind: typeof VERSION_WRITER.AGENT;
      readonly name: string;
      readonly harness: ModelProvider | undefined;
    }
  | { readonly kind: typeof VERSION_WRITER.EARLIER };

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
  readonly writer: VersionWriter;
  readonly name: string;
  readonly via?: WriteVia | undefined;
  readonly summary: string;
  readonly at: number;
  readonly current: boolean;
  readonly first: boolean;
  readonly onPress: () => void;
  readonly menu?: readonly LongPressGroup[] | undefined;
};

export function VersionRow({
  writer,
  name,
  via,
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
  const now = useAgeWhile(at, useVoiceOver());

  const placed = [
    ...rowPlacement(colors, inset),
    ...(first ? [listRowSeparator("hidden", "top")] : []),
  ];

  const button = (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        ...(menu === undefined ? placed : []),
        buttonStyle("borderless"),
        accessibilityLabel(`${name}${writeViaWords(via)}`),
        accessibilityValue([said, sinceHeard(at, now)].join(", ")),
      ]}
    >
      <VStack alignment="leading" spacing={ROW_INSET.THREAD_LINE_GAP}>
        <RowHead
          unread={false}
          faded={false}
          lead={<VersionMark writer={writer} />}
          title={name}
          after={via === undefined ? undefined : <ViaMark via={via} />}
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
  readonly label: string;
  readonly act: string;
  readonly onPress: () => void;
};

export function FailedReadRow({ label, act, onPress }: FailedReadRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const reached = useServiceReached();

  if (!reached) return null;

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5} modifiers={rowPlacement(colors, inset, { grouped })}>
      <HStack modifiers={grouped ? [] : [padding({ leading: ROW_INSET.UNREAD_LEAD })]}>
        <ProblemLine text={label} />
      </HStack>
      <Spacer />
      <Button label={act} look={BUTTON_LOOK.BORDERED} size={BUTTON_SIZE.SMALL} onPress={onPress} />
    </HStack>
  );
}

type WordsComments = {
  readonly count: number;
  readonly heard: string;
  readonly onOpen: () => void;
};

type WordsRowProps = {
  readonly words: string;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly menuActions?: readonly RowAction[] | undefined;
  readonly comments?: WordsComments | undefined;
  readonly last?: boolean | undefined;
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  readonly fileAt?: ((written: string) => MarkdownFile | undefined) | undefined;
  readonly githubWords?: boolean | undefined;
  readonly change?: VersionUnit["change"] | undefined;
  readonly onPressAt?: ((x: number, y: number) => void) | undefined;
  readonly placeholder?: string | undefined;
  readonly edge?: WordsEdge | undefined;
  readonly menuGroups?: readonly LongPressGroup[] | undefined;
  readonly reactions?: readonly ReactionPill[] | undefined;
  readonly folded?: boolean | undefined;
  readonly marked?: readonly MarkedWords[] | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
  readonly reading?: string | undefined;
};

export function WordsRowSkeleton({ heard }: { readonly heard: string }) {
  const over = useLoadingGraceOver();
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, over);

  return (
    <Group modifiers={[opacity(over ? 1 : 0)]}>
      <WordsRow words="" onOpenLink={OPENS_NOTHING} reading={heard} />
    </Group>
  );
}

export function FieldRow({ children }: { readonly children: ReactNode }) {
  return (
    <VStack
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({ leading: SPACE.S4, trailing: SPACE.S4, top: SPACE.S1, bottom: SPACE.S5 }),
        frame({
          maxWidth: Number.POSITIVE_INFINITY,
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

export const WORDS_EDGE = {
  PAGE: "page",
  ROWS: "rows",
} as const;

export type WordsEdge = (typeof WORDS_EDGE)[keyof typeof WORDS_EDGE];

const FOLDED_HEIGHT = LAYOUT_SIZE.FOLDED_DESCRIPTION;

const FOLD_FADE = LAYOUT_SIZE.FOLD_FADE;

const CHANGE_BAR = {
  [VERSION_CHANGE.ADDED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.CHANGED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.REMOVED]: { color: "DANGER", dimmed: true },
} as const satisfies Record<
  keyof typeof VERSION_CHANGE_HEARD,
  { readonly color: keyof BrandColors; readonly dimmed: boolean }
>;

const STRUCK_OPACITY = 0.62;

const CHANGE_BAR_WIDTH = MARK_SIZE.CHANGE_BAR;

function unlaid(box: DOMRect): boolean {
  return box.width === 0 && box.height === 0;
}

function pressWithin(event: GestureResponderEvent, frame: HostInstance | null) {
  const { locationX, locationY } = event.nativeEvent;
  let under: HostInstance["parentElement"] = event.target instanceof Object ? event.target : null;

  while (under !== null && unlaid(under.getBoundingClientRect())) under = under.parentElement;

  if (frame === null || under === null) return { x: locationX, y: locationY };

  const from = frame.getBoundingClientRect();
  const at = under.getBoundingClientRect();

  return { x: at.left - from.left + locationX, y: at.top - from.top + locationY };
}

const CHANGED_STYLE = StyleSheet.create({
  words: { paddingLeft: RULED_WORDS_INSET },
  bar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: CHANGE_BAR_WIDTH,
    borderRadius: RADIUS.PILL,
  },
  struck: { opacity: STRUCK_OPACITY },
});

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

function CommentCount({ comments }: { readonly comments: WordsComments }) {
  const colors = useColors();
  const rolling = useRollingCount(comments.count);

  return (
    <SwiftUIButton
      onPress={comments.onOpen}
      modifiers={[buttonStyle("borderless"), accessibilityLabel(comments.heard)]}
    >
      <HStack
        spacing={GLYPH_GAP.COMPACT}
        modifiers={[
          padding({ top: SPACE.S1 }),
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "top" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Image
          {...glyphImage(GLYPH.COMMENT)}
          size={MARK_SIZE.INLINE_GLYPH}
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
  githubWords,
  change = VERSION_CHANGE.SAME,
  onPressAt,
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
  const grouped = useContext(RowGroupedContext);
  const foldedHeight = useScaledSize(FOLDED_HEIGHT);
  const pressed = useRef<HostInstance>(null);

  const blank = placeholder !== undefined && words.trim() === "";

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

  const held =
    reading === undefined ? (
      <LongPressMenu groups={[menuActions, ...menuGroups]}>{host}</LongPressMenu>
    ) : (
      <VStack
        alignment="leading"
        spacing={SPACE.S1}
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
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({
          leading: edge === WORDS_EDGE.ROWS ? inset.lead : SPACE.S4,
          trailing: edge === WORDS_EDGE.ROWS ? inset.margin : SPACE.S4,
          top: SPACE.S1,
          bottom: last ? SPACE.S5 : SPACE.S1,
        }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <VStack
        alignment="leading"
        spacing={SPACE.S1}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        {!folded ? (
          <VStack modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}>
            {held}
          </VStack>
        ) : (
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
                  colors: ["clear", grouped ? colors.GROUPED : colors.GROUND],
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
