import { STATUS_TONE } from "@repo/brand/status-tone";
import type { InboxLineKind } from "@repo/features/inbox-list-model";
import type { MatchRange } from "@repo/features/search-tokens";
import { type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import type { Face } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile, useMinuteWhile } from "./minute.js";
import { NativeWorkingFace } from "./native-marks.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeMarkedWords, NativeRowHead, NativeTitleWords, RowDot } from "./native-row-head.js";
import { NativeRowDue, NativeRowTime, NativeTaskStatusMark } from "./native-row-marks.js";
import { NativeAgentTile, NativeRailWell, NativeToneGlyph, RowWords } from "./native-row-parts.js";
import { ROW_TEST_ID, useRowLines } from "./row-look.js";
import { RowGroupedContext } from "./row-open.js";
import {
  type ListRowProps,
  type RowHolder,
  type RowLead,
  THREAD_ROW_LOOK,
  threadHeard,
  titleInk,
} from "./thread-row-look.js";
import { toneWash, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  top: { alignItems: "flex-start" },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  centered: { alignItems: "center" },
});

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

export function FabricListRow(props: ListRowProps) {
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
