import type { UsageHold } from "@repo/features/agent-status";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { MatchRange } from "@repo/features/search-tokens";
import { TASK_AGENTS_STATUS, type TaskAgentsStatus } from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import { type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import type { RowLineage } from "./agent-tree-model.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import { KIND_BADGE, KIND_BADGE_HEARD, type KindBadgeKind } from "./kind-badge.js";
import { type Face, subTasksHeard } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile, useMinuteWhile } from "./minute.js";
import { NativeWorkingFace, NativeWorkingMark } from "./native-marks.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeMarkedWords, NativeRowHead, NativeTitleWords, RowDot } from "./native-row-head.js";
import {
  NativeFailedMark,
  NativePrivateMark,
  NativeRowDue,
  NativeRowTime,
  NativeTaskStatusMark,
  NativeUsageHoldMark,
} from "./native-row-marks.js";
import {
  NativeAgentTile,
  NativeFoldCaretButton,
  NativeKindBadge,
  NativeRailWell,
  NativeStatusRing,
  NativeSubTaskProgress,
  NativeToneGlyph,
  NativeUnassignedMark,
  RowWords,
} from "./native-row-parts.js";
import type { SparedPiece } from "./native-spared-marks.js";
import { LineagedRow } from "./row-lineage.js";
import {
  type FoldWords,
  foldActions,
  ROW_TEST_ID,
  type RowActs,
  type RowFold,
  type RowHeard,
  TaskRowLookContext,
  useNestColumn,
  useRowLines,
} from "./row-look.js";
import type { RowSubmenu } from "./row-menu-model.js";
import { RowGroupedContext, RowSystemLookContext } from "./row-open.js";
import {
  pullRequestRowMark,
  type TaskRowPullRequest,
  taskRowAgentsHeard,
} from "./task-row-model.js";
import { type BrandColors, toneWash, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  LINEAGE_SIZE,
  MARK_SIZE,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { ROLE_SIZE } from "./tokens/type.js";

const UNREAD_WORDS = "Unread";
const AGENTS_SHOWN = "Agents shown";
const AGENTS_HIDDEN = "Agents hidden";
const SUB_TASKS_SHOWN = "Sub-tasks shown";
const SUB_TASKS_HIDDEN = "Sub-tasks hidden";

type RowHolder = { readonly name: string } & (
  | {
      readonly status?: TaskStatus | undefined;
      readonly manager?: undefined;
      readonly writer?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly manager: { readonly face: ManagerFace; readonly working: boolean };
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
        readonly face?: ManagerFace | undefined;
        readonly harness?: ModelProvider | undefined;
      };
      readonly status?: undefined;
      readonly person?: undefined;
    }
  | { readonly agent?: undefined; readonly status: TaskStatus; readonly person?: undefined }
  | { readonly agent?: undefined; readonly status?: undefined; readonly person: Face };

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
  readonly unread?: boolean | undefined;
  readonly done?: boolean | undefined;
  readonly face?: Face | undefined;
  readonly at?: number | undefined;
  readonly due?: number | undefined;
};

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
        readonly face?: ManagerFace | undefined;
        readonly harness?: ModelProvider | undefined;
        readonly working: boolean;
        readonly lock?: string | undefined;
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
    readonly usageHold?: UsageHold | undefined;
    readonly taskKey?: string | undefined;
    readonly fold?: RowFold | undefined;
    readonly agentsFold?: RowFold | undefined;
    readonly depth?: number | undefined;
    readonly lineage?: RowLineage | undefined;
  };

const END_GAP = SPACE_OFF_GRID.S1_5;

const SUB_TASK_FOLD: FoldWords = { show: "Show sub-tasks", hide: "Hide sub-tasks" };

const SUB_TASKS_OF = "Sub-tasks of";

const AGENTS_FOLD: FoldWords = { show: "Show agents", hide: "Hide agents" };

const AGENTS_OF = "Agents of";

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  top: { alignItems: "flex-start" },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  centered: { alignItems: "center" },
});

function titleInk(colors: BrandColors, unread: boolean, done: boolean): string {
  if (done) return colors.TEXT_MUTED;

  return unread ? colors.TEXT : colors.TEXT_BODY;
}

function filled(words: string | undefined): string | undefined {
  return words?.trim() === "" ? undefined : words;
}

function LineGlyph({ line }: { readonly line: InboxLineKind | undefined }) {
  const look = line === undefined ? undefined : INBOX_LINE_LOOK[line];

  return look === undefined ? null : (
    <NativeToneGlyph glyph={look.symbol} tone={look.tone} size={ROLE_SIZE.ROW_LINE} />
  );
}

function FaceMark({ face, size }: { readonly face: Face; readonly size: number }) {
  return <NativeAvatar name={face.name} id={face.id} picture={face.picture} size={size} />;
}

function HolderMark({
  task,
  size: given = MARK_SIZE.LEAD,
}: {
  readonly task: RowHolder;
  readonly size?: number | undefined;
}) {
  const size = useScaledSize(given);

  if (task.manager !== undefined) {
    return (
      <NativeWorkingFace face={task.manager.face} size={size} working={task.manager.working} />
    );
  }

  if (task.writer !== undefined) {
    return task.writer.agent ? (
      <NativeAgentTile harness={task.writer.harness} size={size} />
    ) : (
      <FaceMark face={task.writer} size={size} />
    );
  }

  return task.status === undefined ? null : <NativeTaskStatusMark status={task.status} />;
}

function LeadMark({ lead }: { readonly lead: RowLead }) {
  const size = useScaledSize(MARK_SIZE.ROW_RAIL);

  if (lead.person !== undefined) return <FaceMark face={lead.person} size={size} />;

  if (lead.agent === undefined) return <NativeTaskStatusMark status={lead.status} />;

  return <NativeAgentTile harness={lead.agent.harness} face={lead.agent.face} size={size} />;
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

  return (
    <NativeRailWell
      size={railSize}
      fill={look === undefined ? colors.CHIP_HOVER : toneWash(colors, look.tone)}
    >
      <NativeToneGlyph
        glyph={look?.symbol ?? glyph}
        tone={look?.tone ?? STATUS_TONE.NEUTRAL}
        size={ROLE_SIZE.ROW_LINE}
      />
    </NativeRailWell>
  );
}

function ThreadEnd({ face, at, due }: Pick<ListRowProps, "face" | "at" | "due">) {
  if (face === undefined && at === undefined && due === undefined) return null;

  return (
    <View style={[styles.line, { gap: GLYPH_GAP.COMPACT }]}>
      {face === undefined ? null : <FaceMark face={face} size={MARK_SIZE.FACE} />}
      {due !== undefined ? (
        <NativeRowDue at={due} />
      ) : at === undefined ? null : (
        <NativeRowTime at={at} />
      )}
    </View>
  );
}

function TaskLine({
  task,
  unread,
  done,
  end,
}: {
  readonly task: RowHolder;
  readonly unread: boolean;
  readonly done: boolean;
  readonly end: ReactNode;
}) {
  const colors = useColors();
  const lines = useRowLines();
  const stacked = useAccessibilitySize();
  const leadWidth = useScaledSize(MARK_SIZE.LEAD);
  const placed = [styles.line, stacked ? styles.top : undefined];

  const name = (
    <RowWords
      size={ROLE_SIZE.ROW_TITLE}
      weight="600"
      ink={titleInk(colors, unread, done)}
      lines={lines.title}
    >
      {task.name}
    </RowWords>
  );

  return (
    <View style={[...placed, { gap: ROW_INSET.GUTTER }]}>
      <RowDot unread={unread} faded={done} />
      <View style={[...placed, styles.grows, { gap: SPACE_OFF_GRID.S2_5 }]}>
        <View style={[styles.centered, { width: leadWidth }]}>
          <HolderMark task={task} />
        </View>
        {stacked ? (
          <View style={[styles.grows, { gap: SPACE_OFF_GRID.S0_5 }]}>
            {name}
            {end}
          </View>
        ) : (
          <>
            <View style={styles.grows}>{name}</View>
            {end}
          </>
        )}
      </View>
    </View>
  );
}

function SummaryWords({
  words,
  marks,
  ink,
  lines,
}: {
  readonly words: string;
  readonly marks: readonly MatchRange[] | undefined;
  readonly ink: string;
  readonly lines: number;
}) {
  return (
    <RowWords ink={ink} lines={lines}>
      {marks === undefined ? words : <NativeMarkedWords words={words} marks={marks} />}
    </RowWords>
  );
}

function ThreadLine({
  line,
  summary,
  summaryMarks,
  unread = false,
  done = false,
  flush,
}: Pick<ListRowProps, "line" | "summary" | "summaryMarks" | "unread" | "done"> & {
  readonly flush: boolean;
}) {
  const colors = useColors();
  const lines = useRowLines();
  const lead = useScaledSize(MARK_SIZE.LEAD);
  const dot = useScaledSize(MARK_SIZE.UNREAD) + ROW_INSET.GUTTER;
  const words = filled(summary);

  if (words === undefined) return null;

  return (
    <View
      style={[
        styles.line,
        {
          gap: GLYPH_GAP.COMPACT,
          paddingLeft: flush ? dot : dot + lead + SPACE_OFF_GRID.S2_5,
        },
      ]}
    >
      {flush ? <LineGlyph line={line} /> : null}
      <SummaryWords
        words={words}
        marks={summaryMarks}
        ink={unread && !done ? colors.TEXT : colors.TEXT_MUTED}
        lines={lines.line}
      />
    </View>
  );
}

function GroupedThread(props: ListRowProps & { readonly end: ReactNode }) {
  const { title, task, line, unread = false, done = false, end } = props;
  const colors = useColors();
  const lines = useRowLines();
  const under = useScaledSize(MARK_SIZE.ROW_RAIL) + SPACE_OFF_GRID.S2_5;
  const place = filled(props.detail ?? task?.name);
  const summary = filled(props.summary);

  return (
    <View style={{ gap: SPACE_OFF_GRID.S0_5 }}>
      <NativeRowHead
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
      {place === undefined ? null : (
        <View style={{ paddingLeft: under }}>
          <RowWords ink={colors.TEXT_MUTED} lines={lines.line}>
            {place}
          </RowWords>
        </View>
      )}
      {summary === undefined ? null : (
        <View style={[styles.line, { paddingLeft: under, gap: GLYPH_GAP.COMPACT }]}>
          {task === undefined ? null : <LineGlyph line={line} />}
          <SummaryWords
            words={props.summaryMarks === undefined ? summary.trim() : summary}
            marks={props.summaryMarks}
            ink={unread && !done ? colors.TEXT : colors.TEXT_MUTED}
            lines={props.summaryWraps === true ? lines.wrapped : lines.line}
          />
        </View>
      )}
    </View>
  );
}

function PlainThread(props: ListRowProps & { readonly end: ReactNode }) {
  const { title, task, line, unread = false, done = false, end } = props;
  const colors = useColors();
  const lines = useRowLines();
  const dot = useScaledSize(MARK_SIZE.UNREAD) + ROW_INSET.GUTTER;
  const ink = titleInk(colors, unread, done);

  if (task !== undefined && props.look !== THREAD_ROW_LOOK.PLACE) {
    return (
      <View>
        <TaskLine task={task} unread={unread} done={done} end={end} />
        <View style={{ gap: ROW_INSET.THREAD_PREVIEW_GAP }}>
          <View style={{ paddingLeft: dot }}>
            <NativeTitleWords
              title={title}
              ink={ink}
              lines={lines.title}
              size={ROLE_SIZE.ROW_LINE}
            />
          </View>
          <ThreadLine {...props} flush />
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: ROW_INSET.THREAD_LINE_GAP }}>
      <NativeRowHead
        unread={unread}
        faded={done}
        lead={task === undefined ? <LineGlyph line={line} /> : <HolderMark task={task} />}
        title={title}
        ink={ink}
        end={end}
      />
      <ThreadLine
        {...props}
        summary={task?.name ?? props.summary}
        summaryMarks={task === undefined ? props.summaryMarks : undefined}
        flush={false}
      />
    </View>
  );
}

export function ListRow(props: ListRowProps) {
  const { at, due } = props;
  const grouped = useContext(RowGroupedContext);
  const voiceOver = useVoiceOver();
  const minute = useMinuteWhile(voiceOver && due !== undefined);
  const aged = useAgeWhile(at, voiceOver && due === undefined);
  const end = <ThreadEnd face={props.face} at={at} due={due} />;

  return (
    <NativeRowFrame
      {...props}
      testId={ROW_TEST_ID.THREAD}
      row={grouped ? <GroupedThread {...props} end={end} /> : <PlainThread {...props} end={end} />}
      heard={props.heard ?? threadHeard(props, due === undefined ? aged : minute)}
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
    usageHold,
  } = props;

  return {
    label: name,
    value: [
      agent === undefined ? undefined : KIND_BADGE_HEARD[agent.kind],
      agent?.lock,
      unread && UNREAD_WORDS,
      status === undefined ? undefined : TASK_STATUS_WORDS[status],
      agent?.working === true && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      usageHold !== undefined && usageHoldWords(undefined, usageHold, moment),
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

type SparedPieceKind = (typeof SPARED_PIECE)[keyof typeof SPARED_PIECE];

const SPARED_DROPS: Readonly<Record<SparedPieceKind, number | undefined>> = {
  [SPARED_PIECE.PRIVATE]: undefined,
  [SPARED_PIECE.BADGE]: 1,
  [SPARED_PIECE.BLOCKED]: undefined,
  [SPARED_PIECE.SUB_TASKS]: undefined,
  [SPARED_PIECE.PULL_REQUEST]: 2,
  [SPARED_PIECE.AGENTS]: 3,
};

function PullRequestStateMark({ pullRequest }: { readonly pullRequest: TaskRowPullRequest }) {
  const pull = pullRequestRowMark(pullRequest);

  return <NativeToneGlyph glyph={pull.symbol} tone={pull.tone} />;
}

function agentsMark(agents: TaskRowProps["agents"]): ReactNode {
  switch (agents?.kind) {
    case TASK_AGENTS_STATUS.FAILED:
      return <NativeFailedMark />;
    case TASK_AGENTS_STATUS.WORKING:
      return <NativeWorkingMark />;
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

function sparedPiece(key: SparedPieceKind, mark: ReactNode): readonly SparedPiece[] {
  return mark === null || mark === undefined ? [] : [{ key, mark, drops: SPARED_DROPS[key] }];
}

function TaskEnd({
  assignee,
  unassigned = false,
  usageHold,
  at,
  taskKey,
}: Pick<TaskRowProps, "assignee" | "unassigned" | "usageHold" | "at" | "taskKey">) {
  const colors = useColors();

  return (
    <View style={[styles.line, { gap: END_GAP }]}>
      {assignee === undefined ? null : <FaceMark face={assignee} size={MARK_SIZE.FACE} />}
      {unassigned ? <NativeUnassignedMark size={MARK_SIZE.FACE} /> : null}
      {usageHold !== undefined ? (
        <NativeUsageHoldMark hold={usageHold} />
      ) : at === undefined ? null : (
        <NativeRowTime at={at} />
      )}
      {taskKey === undefined ? null : (
        <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1} figures>
          {taskKey}
        </RowWords>
      )}
    </View>
  );
}

function TaskFolds({ name, fold, agentsFold }: Pick<TaskRowProps, "name" | "fold" | "agentsFold">) {
  if (fold === undefined && agentsFold === undefined) return null;

  return (
    <View style={[styles.line, { gap: SPACE.S3 }]}>
      {agentsFold === undefined ? null : (
        <NativeFoldCaretButton
          open={agentsFold.open}
          label={`${AGENTS_OF} ${name}`}
          onToggle={agentsFold.onToggle}
        />
      )}
      {fold === undefined ? null : (
        <NativeFoldCaretButton
          open={fold.open}
          label={`${SUB_TASKS_OF} ${name}`}
          onToggle={fold.onToggle}
        />
      )}
    </View>
  );
}

export function TaskRow(props: TaskRowProps) {
  const { id, name, agent, fold, agentsFold, lineage, subTasks, pullRequest } = props;
  const { unread = false, finished = false, depth = 0 } = props;
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);
  const look = useContext(TaskRowLookContext);
  const minute = useAgeWhile(props.at, useVoiceOver());
  const lead = useScaledSize(grouped ? MARK_SIZE.ROW_RAIL : look.column.width);
  const column = useNestColumn(look);
  const manager = agent?.kind === KIND_BADGE.MANAGER;
  const agentFolds = foldActions(agentsFold, AGENTS_FOLD);
  const folds = [...foldActions(fold, SUB_TASK_FOLD), ...(manager ? [] : agentFolds)];
  const badged = agent !== undefined && agent.badged !== false && !system;

  const kept =
    props.assignee !== undefined ||
    props.unassigned === true ||
    props.at !== undefined ||
    props.taskKey !== undefined;

  const row = (
    <View style={{ paddingLeft: depth * column }}>
      <NativeRowHead
        look={look}
        dot={false}
        unread={unread}
        faded={finished}
        lead={
          agent === undefined ? (
            <NativeStatusRing
              status={props.status}
              menu={props.statusMenu}
              size={look.mark}
              width={look.column.width}
            />
          ) : (
            <NativeAgentTile
              harness={agent.harness}
              face={agent.face}
              size={lead}
              working={agent.working}
            />
          )
        }
        title={name}
        ink={titleInk(colors, unread, finished)}
        spared={{
          after: [
            ...sparedPiece(
              SPARED_PIECE.PRIVATE,
              agent?.lock === undefined ? null : <NativePrivateMark />,
            ),
            ...sparedPiece(
              SPARED_PIECE.BADGE,
              badged ? <NativeKindBadge kind={agent.kind} /> : null,
            ),
          ],
          end: [
            ...sparedPiece(
              SPARED_PIECE.BLOCKED,
              props.blocked === true ? (
                <NativeToneGlyph glyph={GLYPH.BLOCKED_BY} tone={STATUS_TONE.NEUTRAL} />
              ) : null,
            ),
            ...sparedPiece(
              SPARED_PIECE.SUB_TASKS,
              subTasks === undefined ? null : (
                <NativeSubTaskProgress done={subTasks.finished} total={subTasks.total} />
              ),
            ),
            ...sparedPiece(
              SPARED_PIECE.PULL_REQUEST,
              pullRequest === undefined ? null : <PullRequestStateMark pullRequest={pullRequest} />,
            ),
            ...sparedPiece(SPARED_PIECE.AGENTS, agentsMark(props.agents)),
          ],
          endInset: kept ? -SPACE.S1 : 0,
        }}
        trail={<TaskFolds name={name} fold={fold} agentsFold={agentsFold} />}
        end={kept ? <TaskEnd {...props} /> : null}
      />
    </View>
  );

  return (
    <NativeRowFrame
      {...props}
      testId={ROW_TEST_ID.TASK}
      row={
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
        )
      }
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : look.vertical}
      indent={
        grouped ? depth * column : depth * column + look.column.gutter + lead - LEAD_COLUMN.ROW.span
      }
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : look.column}
      rule={grouped || look.rule}
      sidebarVertical={look.sidebarVertical}
      menu={[folds, ...(props.menu ?? [])]}
      menuOpens={!manager}
      heardActs={manager ? agentFolds : undefined}
      heard={props.heard ?? taskHeard(props, minute)}
    />
  );
}
