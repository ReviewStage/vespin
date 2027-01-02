import { STATUS_TONE } from "@repo/brand/status-tone";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { pullRequestMarkLabel, pullRequestMarkState } from "@repo/features/pull-request-model";
import { STARTED_STANDING, startedShown } from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import { type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { useRowInset } from "./layout-margin.js";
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
  foldActions,
  ROW_HEAD_LOOK,
  ROW_TEST_ID,
  TaskRowLookContext,
  useNestColumn,
  useOnHomeColumn,
} from "./row-look.js";
import { RowGroupedContext } from "./row-open.js";
import {
  AGENT_ROW_STATE,
  type AgentRowProps,
  agentHeard,
  LINE_PART,
  LINK_HEAD_LOOK,
  LINK_ROW_LOOK,
  LINK_ROW_TONE,
  type LinkRowLook,
  type LinkRowProps,
  linkInk,
  type PlaceRowProps,
  type PullRequestRowProps,
  pullRequestActions,
  pullRequestCounts,
  pullRequestHeard,
  pullRequestStateInk,
  type RelationRowProps,
  type SectionMoreRowProps,
  startedFold,
  type ThreadLinkRowProps,
  threadLinkHeard,
  VERSION_WRITER,
  type VersionRowProps,
  type VersionWriter,
  versionHeard,
  versionSaid,
} from "./task-rows-look.js";
import { toneWash, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  MARK_SIZE,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { NativeViaMark } from "./via-mark.js";

const LINK_GLYPH_SIZE = {
  [LINK_ROW_LOOK.LIST]: ROLE_SIZE.ROW_LINE,
  [LINK_ROW_LOOK.HOME]: ROLE_SIZE.ROW_TITLE,
} as const satisfies Record<LinkRowLook, number>;

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  under: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  underStacked: { gap: SPACE_OFF_GRID.S0_5 },
  parts: { gap: SPACE_OFF_GRID.S0_5 },
  version: { gap: ROW_INSET.THREAD_LINE_GAP },
  whole: { flexShrink: 0 },
});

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

function Quiet({
  lines,
  children,
}: {
  readonly lines?: number | undefined;
  readonly children: ReactNode;
}) {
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

export function FabricAgentRow(props: AgentRowProps) {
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

export function FabricRelationRow({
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

export function FabricLinkRow({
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

export function FabricPlaceRow({ id, symbol, label, count }: PlaceRowProps) {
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

export function FabricThreadLinkRow(props: ThreadLinkRowProps) {
  const { title, holder, line, unread, done, at, due } = props;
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
      heard={threadLinkHeard(props, now)}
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
            <Quiet lines={stacked ? undefined : 1}>{holder}</Quiet>
          </RowLine>
        </View>
      }
    />
  );
}

export function FabricPullRequestRow(props: PullRequestRowProps) {
  const { title, number, onPress } = props;
  const counts = pullRequestCounts(props);
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const stacked = useAccessibilitySize();
  const railSize = useScaledSize(MARK_SIZE.ROW_RAIL);
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(props)];

  return (
    <NativeRowFrame
      onPress={onPress}
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : undefined}
      heard={pullRequestHeard(props)}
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
            <View style={styles.whole}>
              <Quiet>{`#${number}`}</Quiet>
            </View>
            {counts === undefined ? null : (
              <NativeLineCounts {...counts} size={ROLE_SIZE.ROW_LINE} />
            )}
            {stacked ? null : <Between />}
            <RowWords
              weight="500"
              ink={pullRequestStateInk(colors, look.tone)}
              lines={stacked ? undefined : 1}
            >
              {pullRequestMarkLabel(props)}
            </RowWords>
          </RowLine>
        </View>
      }
    />
  );
}

export function FabricSectionMoreRow({ label, expanded = false, onPress }: SectionMoreRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const railWidth = useScaledSize(MARK_SIZE.ROW_RAIL);
  const chevron = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <NativeRowFrame
      onPress={onPress}
      dot={false}
      column={grouped ? LEAD_COLUMN.RAIL : undefined}
      indent={grouped ? 0 : inset.lead - inset.text}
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

export function FabricVersionRow(props: VersionRowProps) {
  const { writer, name, via, at, onPress, menu } = props;
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const now = useAgeWhile(at, useVoiceOver());

  return (
    <NativeRowFrame
      onPress={onPress}
      menu={menu}
      heard={versionHeard(props, now)}
      row={
        <View style={styles.version}>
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
            <Quiet lines={stacked ? undefined : 2}>{versionSaid(props)}</Quiet>
          </RowLine>
        </View>
      }
    />
  );
}
