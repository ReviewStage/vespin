import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import { type WriteVia, writeViaWords } from "@repo/features/write-via";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { ChoiceButtons } from "./choice-buttons.js";
import { FacedRow } from "./faced-row.js";
import { GLYPH } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import type { Face } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile, useMinuteWhile } from "./minute.js";
import { NativeAskNote } from "./native-ask-note.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowDue, NativeRowTime, NativeTaskStatusMark } from "./native-row-marks.js";
import { NativeAgentTile, RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import type { ChipOption } from "./option-chips.js";
import { ROW_TEST_ID, type RowActs, type RowHeard } from "./row-look.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET } from "./tokens/space.js";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { ROLE_SIZE } from "./tokens/type.js";

const TITLE_LINES = { STANDARD: 2, ACCESSIBILITY: 4 } as const;

const LINE_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

const BADGE_GLYPH_SCALE = 2 / 3;

const ASIDE_PART = " · ";

const UNREAD_WORDS = "Unread";

export type ActivityFace =
  | {
      readonly agent: true;
      readonly harness?: ModelProvider | undefined;
      readonly manager?: ManagerFace | undefined;
    }
  | { readonly agent: false; readonly person: Face };

export type ActivityOption = ChipOption;

type ActivityRowProps = RowActs & {
  readonly id: string;
  readonly who: string;
  readonly via?: WriteVia | undefined;
  readonly did: string;
  readonly face: ActivityFace;
  readonly kind: InboxLineKind;
  readonly needsYou: boolean;
  readonly task?: { readonly name: string; readonly status: TaskStatus } | undefined;
  readonly title: string;
  readonly aside?: string | undefined;
  readonly unread: boolean;
  readonly done: boolean;
  readonly waitsOn?: Face | undefined;
  readonly at?: number | undefined;
  readonly due?: number | undefined;
  readonly options?: readonly ActivityOption[] | undefined;
  readonly note?: string | undefined;
};

function wordsInk(colors: BrandColors, unread: boolean, done: boolean): string {
  if (done) return colors.TEXT_MUTED;

  return unread ? colors.TEXT : colors.TEXT_BODY;
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  writer: { fontSize: ROLE_SIZE.WRITER, fontWeight: "700" },
  badge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});

export function ActivityFaceMark({
  face,
  size,
}: {
  readonly face: ActivityFace;
  readonly size: number;
}) {
  return face.agent ? (
    <NativeAgentTile harness={face.harness} face={face.manager} size={size} />
  ) : (
    <NativeAvatar
      name={face.person.name}
      id={face.person.id}
      picture={face.person.picture}
      size={size}
    />
  );
}

function KindFace({ face, kind, needsYou }: Pick<ActivityRowProps, "face" | "kind" | "needsYou">) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const badge = useScaledSize(MARK_SIZE.KIND_BADGE);

  return (
    <View style={{ width: size, height: size }}>
      <ActivityFaceMark face={face} size={size} />
      <View
        style={[
          styles.badge,
          {
            width: badge,
            height: badge,
            borderRadius: badge / 2,
            backgroundColor: colors.GROUND,
          },
        ]}
      >
        <NativeGlyph
          glyph={INBOX_LINE_LOOK[kind]?.symbol ?? GLYPH.COMMENT}
          size={badge * BADGE_GLYPH_SCALE}
          color={toneColor(colors, needsYou ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL)}
        />
      </View>
    </View>
  );
}

export function ActivityRow(props: ActivityRowProps) {
  const { who, via, did, face, kind, needsYou, task, title, aside, unread, done } = props;
  const { waitsOn, at, due, note, options = [] } = props;
  const colors = useColors();
  const large = useAccessibilitySize();
  const ink = wordsInk(colors, unread, done);
  const voiceOver = useVoiceOver();
  const minute = useMinuteWhile(voiceOver && due !== undefined);
  const aged = useAgeWhile(at, voiceOver && due === undefined);
  const lines = large ? LINE_LINES.ACCESSIBILITY : LINE_LINES.STANDARD;

  return (
    <NativeRowFrame
      {...props}
      testId={ROW_TEST_ID.THREAD}
      heard={
        options.length > 0
          ? undefined
          : (props.heard ?? activityHeard(props, due === undefined ? aged : minute))
      }
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
      row={
        <FacedRow
          dot={{ unread, faded: done }}
          face={<KindFace face={face} kind={kind} needsYou={needsYou} />}
          title={
            <RowWords size={ROLE_SIZE.ROW_TITLE} ink={ink} lines={lines}>
              <NativeText style={styles.writer}>{who}</NativeText>
              {via === undefined ? null : (
                <NativeText style={{ color: colors.TEXT_MUTED }}>{writeViaWords(via)}</NativeText>
              )}
              {` ${did}`}
            </RowWords>
          }
          end={
            <View style={styles.line}>
              {waitsOn === undefined ? null : (
                <NativeAvatar
                  name={waitsOn.name}
                  id={waitsOn.id}
                  picture={waitsOn.picture}
                  size={MARK_SIZE.FACE}
                />
              )}
              {due !== undefined ? (
                <NativeRowDue at={due} />
              ) : at === undefined ? null : (
                <NativeRowTime at={at} />
              )}
            </View>
          }
          under={
            <>
              {options.length === 0 ? null : <ChoiceButtons options={options} />}
              {note === undefined ? null : <NativeAskNote words={note} />}
            </>
          }
        >
          {task === undefined ? null : (
            <View style={styles.line}>
              <NativeTaskStatusMark status={task.status} />
              <RowWords ink={colors.TEXT_MUTED} lines={lines}>
                {task.name}
              </RowWords>
            </View>
          )}
          <RowWords
            size={ROLE_SIZE.ROW_TITLE}
            ink={ink}
            lines={large ? TITLE_LINES.ACCESSIBILITY : TITLE_LINES.STANDARD}
          >
            {aside === undefined ? title : `${title}${ASIDE_PART}${aside}`}
          </RowWords>
        </FacedRow>
      }
    />
  );
}

function activityHeard(props: ActivityRowProps, moment: number): RowHeard {
  const { who, via, did, needsYou, task, title, aside, unread, waitsOn, at, due } = props;

  return {
    label: title,
    value: [
      unread && UNREAD_WORDS,
      needsYou && NEEDS_YOU.LABEL,
      `${who}${writeViaWords(via)} ${did}`,
      aside,
      task?.name,
      task === undefined ? undefined : TASK_STATUS_WORDS[task.status],
      waitsOn?.name,
      due !== undefined
        ? `${REMIND_WORDS.DUE} ${dueText(due, moment)}`
        : at === undefined
          ? undefined
          : sinceHeard(at, moment),
    ],
  };
}
