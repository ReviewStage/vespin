import { STATUS_TONE } from "@repo/brand/status-tone";
import { TASK_AGENTS_STATUS } from "@repo/features/task-agents-model";
import { type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useScaledSize, useVoiceOver } from "./accessibility.js";
import { GLYPH } from "./glyph.js";
import { KIND_BADGE } from "./kind-badge.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile } from "./minute.js";
import { NativeWorkingMark } from "./native-marks.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowHead } from "./native-row-head.js";
import {
  NativeFailedMark,
  NativePrivateMark,
  NativeRowTime,
  NativeUsageHoldMark,
} from "./native-row-marks.js";
import {
  NativeAgentTile,
  NativeFoldCaretButton,
  NativeKindBadge,
  NativeStatusRing,
  NativeSubTaskProgress,
  NativeToneGlyph,
  NativeUnassignedMark,
  RowWords,
} from "./native-row-parts.js";
import type { SparedPiece } from "./native-spared-marks.js";
import { NativeLineagedRow } from "./row-lineage.js";
import { foldActions, ROW_TEST_ID, TaskRowLookContext, useNestColumn } from "./row-look.js";
import { RowGroupedContext, RowSystemLookContext } from "./row-open.js";
import {
  AGENTS_FOLD,
  AGENTS_OF,
  SPARED_DROPS,
  SPARED_PIECE,
  type SparedPieceKind,
  SUB_TASK_FOLD,
  SUB_TASKS_OF,
  type TaskRowProps,
  taskHeard,
} from "./task-row-look.js";
import { pullRequestRowMark, type TaskRowPullRequest } from "./task-row-model.js";
import { titleInk } from "./thread-row-look.js";
import { useColors } from "./tokens/colors.js";
import {
  LEAD_COLUMN,
  LINEAGE_SIZE,
  MARK_SIZE,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const END_GAP = SPACE_OFF_GRID.S1_5;

const styles = StyleSheet.create({ line: { flexDirection: "row", alignItems: "center" } });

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
      {assignee === undefined ? null : (
        <NativeAvatar
          name={assignee.name}
          id={assignee.id}
          picture={assignee.picture}
          size={MARK_SIZE.FACE}
        />
      )}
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

export function FabricTaskRow(props: TaskRowProps) {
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
          <NativeLineagedRow
            id={id}
            lineage={lineage}
            step={column}
            lead={lead}
            fill={look.vertical}
            past={system ? LINEAGE_SIZE.SIDEBAR_REACH : 0}
          >
            {row}
          </NativeLineagedRow>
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
