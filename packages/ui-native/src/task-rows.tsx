import type { UsageHold } from "@repo/features/agent-status";
import type { PullRequestState } from "@repo/features/agent-wire";
import { VERSION_HISTORY_WORDS } from "@repo/features/description-history-words";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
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
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import { type WriteVia, writeViaWords } from "@repo/features/write-via";
import { type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import type { RowQuestion } from "./asks.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import type { RowDrop } from "./interactions.js";
import { lineCountsHeard } from "./line-counts-model.js";
import type { Face } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile } from "./minute.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeWorkingMark } from "./native-marks.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowHead } from "./native-row-head.js";
import {
  NativeFailedMark,
  NativeRowDue,
  NativeRowTime,
  NativeUsageHoldMark,
} from "./native-row-marks.js";
import {
  NativeAgentTile,
  NativeFoldChevron,
  NativeLineCounts,
  NativeRailWell,
  NativeStatusRing,
  NativeToneGlyph,
  RowWords,
} from "./native-row-parts.js";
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
import {
  type LongPressGroup,
  ROW_ACTION_TONE,
  type RowAction,
  type RowSubmenu,
  type RowSwipe,
} from "./row-menu-model.js";
import { RowGroupedContext } from "./row-open.js";
import type { RowPreview } from "./row-preview-model.js";
import { type BrandColors, toneColor, toneWash, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  MARK_SIZE,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { NativeViaMark } from "./via-mark.js";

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

const LINK_GLYPH_SIZE = {
  [LINK_ROW_LOOK.LIST]: ROLE_SIZE.ROW_LINE,
  [LINK_ROW_LOOK.HOME]: ROLE_SIZE.ROW_TITLE,
} as const satisfies Record<LinkRowLook, number>;

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  under: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  underStacked: { gap: SPACE_OFF_GRID.S0_5 },
  parts: { gap: SPACE_OFF_GRID.S0_5 },
  whole: { flexShrink: 0 },
});

function linkInk(colors: BrandColors, tone: LinkRowTone): string {
  if (tone === LINK_ROW_TONE.ATTENTION) return colors.ATTENTION;

  if (tone === LINK_ROW_TONE.QUIET) return colors.TEXT_MUTED;

  return colors.TEXT_BODY;
}

function EndWords({ words, ink }: { readonly words: string; readonly ink?: string | undefined }) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <RowWords size={ROLE_SIZE.TIME} ink={ink ?? colors.TEXT_MUTED} lines={stacked ? 2 : 1} figures>
      {words}
    </RowWords>
  );
}

function LeadGlyph({
  symbol,
  ink,
  size = ROLE_SIZE.ROW_LINE,
}: {
  readonly symbol: Glyph;
  readonly ink: string;
  readonly size?: number | undefined;
}) {
  return <NativeGlyph glyph={symbol} size={useScaledSize(size)} color={ink} />;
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

  const paddingLeft = grouped
    ? lead + SPACE_OFF_GRID.S2_5 + past
    : home
      ? lead + ROW_HEAD_LOOK.AGENTS.gap + past
      : dot + ROW_INSET.GUTTER + lead + SPACE_OFF_GRID.S2_5 + past;

  return (
    <View style={[stacked ? styles.underStacked : styles.under, { paddingLeft }]}>{children}</View>
  );
}

function Quiet({ lines, children }: { readonly lines?: number; readonly children: ReactNode }) {
  const colors = useColors();

  return (
    <RowWords ink={colors.TEXT_MUTED} lines={lines} figures>
      {children}
    </RowWords>
  );
}

function Between() {
  return (
    <View style={styles.whole}>
      <Quiet>{LINE_PART.trim()}</Quiet>
    </View>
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
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];

  return (
    <View style={[styles.line, styles.whole, { gap: GLYPH_GAP.COMPACT }]}>
      <NativeToneGlyph glyph={look.symbol} tone={look.tone} size={ROLE_SIZE.ROW_LINE} />
      <Quiet>{`#${pullRequest.number}`}</Quiet>
      <NativeLineCounts
        additions={pullRequest.additions}
        deletions={pullRequest.deletions}
        size={ROLE_SIZE.ROW_LINE}
      />
    </View>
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
    <View style={[styles.line, styles.whole, { gap: GLYPH_GAP.COMPACT }]}>
      {working ? <NativeWorkingMark /> : <NativeFailedMark />}
      <RowWords ink={colors.TEXT_MUTED} lines={stacked ? undefined : 1}>
        {words}
      </RowWords>
    </View>
  );
}

function AgentStanding({ props, past }: { readonly props: AgentRowProps; readonly past: number }) {
  const { state, usageHold, pullRequest, task, started } = props;
  const stacked = useAccessibilitySize();
  const resting = state === AGENT_ROW_STATE.REST;
  const startedWorking = started?.working ?? 0;
  const startedFailed = started?.failed ?? 0;

  const told =
    !resting ||
    usageHold !== undefined ||
    pullRequest !== undefined ||
    startedWorking + startedFailed > 0;

  if (!told && task === undefined) return null;

  return (
    <RowLine past={past}>
      {task === undefined ? null : <Quiet lines={stacked ? 2 : 1}>{task}</Quiet>}
      {task === undefined || !told || stacked ? null : <Between />}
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
      {usageHold === undefined ? null : <NativeUsageHoldMark hold={usageHold} />}
      {startedWorking === 0 ? null : (
        <AgentStateWords working words={startedShown(startedWorking, STARTED_STANDING.WORKING)} />
      )}
      {startedFailed === 0 ? null : (
        <AgentStateWords
          working={false}
          words={startedShown(startedFailed, STARTED_STANDING.FAILED)}
        />
      )}
      {pullRequest === undefined ? null : <PullRequestMark pullRequest={pullRequest} />}
    </RowLine>
  );
}

export function AgentRow(props: AgentRowProps) {
  const { id, name, runsOn, runsOnGlyph, pullRequest, fold, unread = false, depth = 0 } = props;
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const home = useOnHomeColumn();
  const look = home ? ROW_HEAD_LOOK.AGENTS : ROW_HEAD_LOOK.LIST;
  const tile = useScaledSize(grouped ? MARK_SIZE.ROW_RAIL : home ? look.mark : MARK_SIZE.LEAD);
  const column = useNestColumn();
  const folding = startedFold(name);

  return (
    <NativeRowFrame
      id={id}
      row={
        <View style={[styles.parts, { paddingLeft: depth * column }]}>
          <NativeRowHead
            look={look}
            dot={!home}
            unread={unread}
            faded={false}
            fold={
              fold === undefined ? undefined : <NativeFoldChevron fold={fold} words={folding} />
            }
            lead={
              <NativeAgentTile
                harness={props.harness}
                size={tile}
                face={props.face}
                working={props.state === AGENT_ROW_STATE.WORKING}
              />
            }
            title={name}
            ink={home && !unread ? colors.TEXT_BODY : colors.TEXT}
            end={
              runsOn === undefined && runsOnGlyph === undefined ? null : (
                <View style={[styles.line, { gap: GLYPH_GAP.COMPACT }]}>
                  {runsOnGlyph === undefined ? null : (
                    <NativeToneGlyph glyph={runsOnGlyph} tone={STATUS_TONE.NEUTRAL} />
                  )}
                  {runsOn === undefined ? null : <EndWords words={runsOn} />}
                </View>
              )
            }
          />
          <AgentStanding props={props} past={fold === undefined ? 0 : column} />
        </View>
      }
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
  const { title, holder, line, needsYou, unread, done, at, due } = props;
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const home = useOnHomeColumn();
  const headLook = home ? ROW_HEAD_LOOK.AGENTS : ROW_HEAD_LOOK.LIST;
  const now = useAgeWhile(at, useVoiceOver());
  const look = INBOX_LINE_LOOK[line];

  return (
    <NativeRowFrame
      {...props}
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
        <View style={styles.parts}>
          <NativeRowHead
            look={headLook}
            dot={!home}
            unread={unread}
            faded={done}
            lead={
              <NativeToneGlyph
                glyph={look?.symbol ?? GLYPH.THREAD}
                tone={look?.tone ?? STATUS_TONE.NEUTRAL}
                size={ROLE_SIZE.ROW_TITLE}
              />
            }
            title={title}
            ink={unread ? colors.TEXT : colors.TEXT_BODY}
            end={due === undefined ? <NativeRowTime at={at} /> : <NativeRowDue at={due} />}
          />
          <RowLine>
            <Quiet lines={stacked ? 2 : 1}>{holder}</Quiet>
          </RowLine>
        </View>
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
  const attention = relationMark?.attention === true;

  return (
    <NativeRowFrame
      id={id}
      row={
        <NativeRowHead
          unread={false}
          faded={faded}
          lead={
            status === undefined ? (
              <NativeToneGlyph
                glyph={GLYPH.TASK}
                tone={STATUS_TONE.NEUTRAL}
                size={ROLE_SIZE.ROW_LINE}
              />
            ) : (
              <NativeStatusRing
                status={status}
                menu={statusMenu}
                size={ROW_HEAD_LOOK.LIST.mark}
                width={ROW_HEAD_LOOK.LIST.column.width}
              />
            )
          }
          title={name}
          ink={faded ? colors.TEXT_MUTED : colors.TEXT_BODY}
          end={
            relation === undefined ? null : (
              <View style={[styles.line, { gap: GLYPH_GAP.COMPACT }]}>
                {relationMark === undefined ? null : (
                  <NativeToneGlyph
                    glyph={relationMark.glyph}
                    tone={attention ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL}
                  />
                )}
                <EndWords words={relation} ink={attention ? colors.ACCENT_TEXT : undefined} />
              </View>
            )
          }
        />
      }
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
  const grouped = useContext(RowGroupedContext);
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const ink = linkInk(colors, tone);
  const inTree = useContext(TaskRowLookContext) === ROW_HEAD_LOOK.AGENTS && given === undefined;
  const home = inTree && !grouped;
  const rowLook = given ?? (home ? LINK_ROW_LOOK.HOME : LINK_ROW_LOOK.LIST);
  const look = home ? ROW_HEAD_LOOK.AGENTS : LINK_HEAD_LOOK[rowLook];
  const dot = !grouped && look === ROW_HEAD_LOOK.LIST;
  const lead = <LeadGlyph symbol={symbol} ink={ink} size={LINK_GLYPH_SIZE[rowLook]} />;

  return (
    <NativeRowFrame
      onPress={onPress}
      menu={menu}
      heard={{ label, value: [detail] }}
      dot={dot}
      column={grouped ? LEAD_COLUMN.RAIL : look.column}
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : look.vertical}
      sidebarVertical={look.sidebarVertical}
      rule={look.rule}
      row={
        <NativeRowHead
          look={look}
          dot={dot}
          unread={false}
          faded={false}
          lead={
            grouped ? (
              <NativeRailWell size={railSize} fill={colors.CHIP_HOVER}>
                {lead}
              </NativeRailWell>
            ) : (
              lead
            )
          }
          title={label}
          ink={ink}
          end={detail === undefined ? null : <EndWords words={detail} />}
        />
      }
    />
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
  const grouped = useContext(RowGroupedContext);
  const stacked = useAccessibilitySize();
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const mark = { state, queued };
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(mark)];
  const stateLabel = pullRequestMarkLabel(mark);

  const hasCounts =
    additions !== undefined && deletions !== undefined && (additions > 0 || deletions > 0);

  return (
    <NativeRowFrame
      onPress={onPress}
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : undefined}
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : ROW_INSET.VERTICAL}
      heard={{
        label: title,
        value: [`#${number}`, stateLabel, hasCounts && lineCountsHeard(additions, deletions)],
      }}
      row={
        <View style={styles.parts}>
          <NativeRowHead
            dot={false}
            unread={false}
            faded={false}
            lead={
              <NativeRailWell size={railSize} fill={toneWash(colors, look.tone)}>
                <NativeToneGlyph glyph={look.symbol} tone={look.tone} size={ROLE_SIZE.ROW_LINE} />
              </NativeRailWell>
            }
            title={title}
            ink={colors.TEXT}
          />
          <RowLine>
            <Quiet>{`#${number}`}</Quiet>
            {hasCounts ? (
              <NativeLineCounts
                additions={additions}
                deletions={deletions}
                size={ROLE_SIZE.ROW_LINE}
              />
            ) : null}
            {stacked ? null : <Between />}
            <RowWords
              weight="500"
              ink={
                look.tone === STATUS_TONE.NEUTRAL ? colors.TEXT_MUTED : toneColor(colors, look.tone)
              }
              lines={stacked ? undefined : 1}
            >
              {stateLabel}
            </RowWords>
          </RowLine>
        </View>
      }
    />
  );
}

type SectionMoreRowProps = {
  readonly label: string;
  readonly expanded?: boolean | undefined;
  readonly onPress: () => void;
};

export function SectionMoreRow({ label, expanded = false, onPress }: SectionMoreRowProps) {
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const railWidth = useScaledSize(MARK_SIZE.ROW_RAIL);
  const chevron = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <NativeRowFrame
      onPress={onPress}
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : undefined}
      vertical={grouped ? ROW_INSET.CARD_VERTICAL : ROW_INSET.VERTICAL}
      heard={{ label, value: [] }}
      row={
        <View
          style={[
            styles.line,
            {
              gap: GLYPH_GAP.COMPACT,
              paddingLeft: grouped ? railWidth + SPACE_OFF_GRID.S2_5 : 0,
            },
          ]}
        >
          <RowWords weight="600" ink={colors.ACCENT_TEXT}>
            {label}
          </RowWords>
          <NativeGlyph
            glyph={expanded ? GLYPH.UNFOLDED : GLYPH.FOLDED}
            size={chevron}
            color={colors.ACCENT_TEXT}
          />
        </View>
      }
    />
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
  const counted = count !== undefined && count > 0 ? String(count) : undefined;

  return (
    <NativeRowFrame
      id={id}
      dot={false}
      testId={ROW_TEST_ID.PLACE}
      heard={{ label, value: [counted] }}
      row={
        <NativeRowHead
          dot={false}
          unread={false}
          faded={false}
          lead={<LeadGlyph symbol={symbol} ink={colors.TEXT_MUTED} size={ROLE_SIZE.ROW_TITLE} />}
          title={label}
          ink={colors.TEXT_BODY}
          end={counted === undefined ? null : <EndWords words={counted} ink={colors.ATTENTION} />}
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
      return <NativeAvatar name={writer.face.name} picture={writer.face.picture} size={size} />;
    case VERSION_WRITER.AGENT:
      return <NativeAgentTile harness={writer.harness} size={size} />;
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
  onPress,
  menu,
}: VersionRowProps) {
  const colors = useColors();
  const said = current ? `${VERSION_HISTORY_WORDS.CURRENT} · ${summary}` : summary;
  const now = useAgeWhile(at, useVoiceOver());

  return (
    <NativeRowFrame
      onPress={onPress}
      menu={menu}
      heard={{ label: `${name}${writeViaWords(via)}`, value: [said, sinceHeard(at, now)] }}
      row={
        <View style={{ gap: ROW_INSET.THREAD_LINE_GAP }}>
          <NativeRowHead
            unread={false}
            faded={false}
            lead={<VersionMark writer={writer} />}
            title={name}
            after={via === undefined ? undefined : <NativeViaMark via={via} />}
            ink={colors.TEXT}
            end={<NativeRowTime at={at} />}
          />
          <RowLine>
            <Quiet lines={2}>{said}</Quiet>
          </RowLine>
        </View>
      }
    />
  );
}
