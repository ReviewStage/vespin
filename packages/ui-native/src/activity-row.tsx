import { Circle, HStack, Image, Spacer, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  fixedSize,
  foregroundStyle,
  frame,
  hidden,
  lineLimit,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import { useContext, useState } from "react";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { CHIP_LOOK, Chip } from "./button.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import { ROW_TEST_ID, type RowActs, RowFrame, type RowHeard, RowTime } from "./list-row.js";
import { AgentTile, Avatar, type Face, TaskStatusMark, UnreadDot } from "./marks.js";
import { useAgeWhile, useMinuteWhile } from "./minute.js";
import { ReminderDue } from "./reminder-mark.js";
import { RowChoosingContext } from "./row-open.js";
import { Text } from "./text.js";
import { type BrandColors, STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const TITLE_LINES = { STANDARD: 2, ACCESSIBILITY: 4 } as const;

const LINE_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

const BADGE_GLYPH_SCALE = 2 / 3;

const ASIDE_PART = " · ";

const UNREAD_WORDS = "Unread";

export type ActivityFace =
  | {
      readonly agent: true;
      readonly harness?: ModelProvider | undefined;
      readonly manager?: ManagerFaceValue | undefined;
    }
  | { readonly agent: false; readonly person: Face };

export type ActivityOption = {
  readonly label: string;
  readonly recommended: boolean;
  readonly onPress: () => void;
};

type ActivityRowProps = RowActs & {
  readonly id: string;
  readonly who: string;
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

function KindFace({ face, kind, needsYou }: Pick<ActivityRowProps, "face" | "kind" | "needsYou">) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const badge = useScaledSize(MARK_SIZE.KIND_BADGE);
  const glyph = INBOX_LINE_LOOK[kind]?.symbol ?? GLYPH.COMMENT;

  return (
    <ZStack
      alignment="bottomTrailing"
      modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}
    >
      {face.agent ? (
        <AgentTile harness={face.harness} face={face.manager} size={size} />
      ) : (
        <Avatar
          name={face.person.name}
          id={face.person.id}
          picture={face.person.picture}
          size={size}
        />
      )}
      <ZStack modifiers={[frame({ width: badge, height: badge })]}>
        <Circle modifiers={[foregroundStyle(colors.GROUND)]} />
        <Image
          {...glyphImage(glyph)}
          size={badge * BADGE_GLYPH_SCALE}
          color={toneColor(colors, needsYou ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL)}
        />
      </ZStack>
    </ZStack>
  );
}

const ROUNDING = 1;

function OptionChips({ options }: { readonly options: readonly ActivityOption[] }) {
  const [line, setLine] = useState<number | undefined>(undefined);
  const [room, setRoom] = useState<number | undefined>(undefined);
  const stacked = line !== undefined && room !== undefined && line > room + ROUNDING;

  const chips = options.map((option) => (
    <Chip
      key={option.label}
      label={option.label}
      look={option.recommended ? CHIP_LOOK.RECOMMENDED : CHIP_LOOK.OPTION}
      onPress={option.onPress}
    />
  ));

  return (
    <ZStack
      alignment="topLeading"
      modifiers={[
        frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        onGeometryChange(({ width }) => setRoom(width)),
      ]}
    >
      {stacked ? (
        <VStack alignment="leading" spacing={SPACE.S2}>
          {chips}
        </VStack>
      ) : (
        <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
          {chips}
        </HStack>
      )}
      <HStack modifiers={[frame({ width: 0, height: 0 }), hidden(), accessibilityHidden(true)]}>
        <HStack
          spacing={SPACE.S2}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setLine(width))]}
        >
          {chips}
        </HStack>
      </HStack>
    </ZStack>
  );
}

export function ActivityRow(props: ActivityRowProps) {
  const { id, who, did, face, kind, needsYou, task, title, aside, unread, done } = props;
  const { waitsOn, at, due, note } = props;
  const choosing = useContext(RowChoosingContext);
  const options = choosing ? [] : (props.options ?? []);
  const colors = useColors();
  const large = useAccessibilitySize();
  const ink = wordsInk(colors, unread, done);
  const voiceOver = useVoiceOver();
  const minute = useMinuteWhile(voiceOver && due !== undefined);
  const aged = useAgeWhile(at, voiceOver && due === undefined);
  const now = due === undefined ? aged : minute;
  const lines = large ? LINE_LINES.ACCESSIBILITY : LINE_LINES.STANDARD;
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);

  const end = (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {waitsOn === undefined ? null : (
        <Avatar
          name={waitsOn.name}
          id={waitsOn.id}
          picture={waitsOn.picture}
          size={MARK_SIZE.FACE}
        />
      )}
      {due !== undefined ? <ReminderDue at={due} /> : at === undefined ? null : <RowTime at={at} />}
    </HStack>
  );

  const whoDid = (
    <Text
      modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(ink), lineLimit(lines)]}
    >
      <Text modifiers={[font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" })]}>{who}</Text>
      <Text>{` ${did}`}</Text>
    </Text>
  );

  const row = (
    <HStack alignment="top" spacing={ROW_INSET.GUTTER}>
      <HStack modifiers={[frame({ height: faceSize })]}>
        <UnreadDot unread={unread} faded={done} />
      </HStack>
      <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
        <KindFace face={face} kind={kind} needsYou={needsYou} />
        <VStack alignment="leading" spacing={SPACE_OFF_GRID.S2_5}>
          <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
            {large ? (
              <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
                {whoDid}
                {end}
              </VStack>
            ) : (
              <HStack alignment="firstTextBaseline" spacing={SPACE_OFF_GRID.S2_5}>
                {whoDid}
                <Spacer />
                {end}
              </HStack>
            )}
            {task === undefined ? null : (
              <HStack spacing={GLYPH_GAP.COMPACT}>
                <TaskStatusMark status={task.status} />
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                    lineLimit(lines),
                  ]}
                >
                  {task.name}
                </Text>
              </HStack>
            )}
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_TITLE }),
                foregroundStyle(ink),
                lineLimit(large ? TITLE_LINES.ACCESSIBILITY : TITLE_LINES.STANDARD),
                frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
              ]}
            >
              {aside === undefined ? title : `${title}${ASIDE_PART}${aside}`}
            </Text>
          </VStack>
          {options.length === 0 ? null : <OptionChips options={options} />}
          {note === undefined ? null : <AskNote words={note} />}
        </VStack>
      </HStack>
    </HStack>
  );

  return (
    <RowFrame
      {...props}
      id={id}
      testId={ROW_TEST_ID.THREAD}
      row={row}
      heard={options.length > 0 ? undefined : (props.heard ?? activityHeard(props, now))}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}

function activityHeard(props: ActivityRowProps, moment: number): RowHeard {
  const { who, did, needsYou, task, title, aside, unread, waitsOn, at, due } = props;

  return {
    label: title,
    value: [
      unread && UNREAD_WORDS,
      needsYou && NEEDS_YOU.LABEL,
      `${who} ${did}`,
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
