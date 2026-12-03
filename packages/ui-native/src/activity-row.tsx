// activity-row.tsx -- a thread as the Activity tab lists it: who did what beside their face, its task, its title, and a decide's options answered in place.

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
import { useContext, useState, useEffect } from "react";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { AskNote } from "./ask-card.js";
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
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** How many lines an Activity row's title takes: two at the standard sizes, more at an accessibility size, so it still reads. */
const TITLE_LINES = { STANDARD: 2, ACCESSIBILITY: 4 } as const;

/** How many lines its who-did-what and its task take: one each at the standard sizes, more at an accessibility size. */
const LINE_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

/** How much of the kind's badge its glyph fills. */
const BADGE_GLYPH_SCALE = 2 / 3;

/** What parts the title from what stands after it, as the panel's lines part their pieces. */
const ASIDE_PART = " · ";

/** The words VoiceOver hears for an unread row, said where no dot is drawn. */
const UNREAD_WORDS = "Unread";

/** Who did it, by their face: an agent's tile, a Manager's face standing in it, or a member's picture or letter. */
export type ActivityFace =
  | {
      readonly agent: true;
      /** The harness its model runs in, which its tile wears; none where it is not known. */
      readonly harness?: ModelProvider | undefined;
      /** A Manager's face, which stands in the tile's place. */
      readonly manager?: ManagerFaceValue | undefined;
    }
  | { readonly agent: false; readonly person: Face };

/** One option of the decide a row answers in place: its words, whether the agent recommends it, and the press that answers with it. */
export type ActivityOption = {
  readonly label: string;
  readonly recommended: boolean;
  readonly onPress: () => void;
};

type ActivityRowProps = RowActs & {
  readonly id: string;
  /** Who did it: an agent's name, a member's, or You. */
  readonly who: string;
  /** What they did, after their name: "asked", "needs you" (`@repo/features/inbox-list-model`'s `INBOX_DID`). */
  readonly did: string;
  readonly face: ActivityFace;
  /** What the thread is, whose glyph its face wears at its corner. */
  readonly kind: InboxLineKind;
  /** Whether an ask in it waits on the reader, which alone draws the glyph in copper. */
  readonly needsYou: boolean;
  /** Its task, the status ring leading the name, under who did what; none for a thread on no task, a Manager's, whose face already names it. */
  readonly task?: { readonly name: string; readonly status: TaskStatus } | undefined;
  /** The thread's title, the line under its task, which names the thread on every row and which the row is heard by, so VoiceOver, Voice Control and a flow find it by the words it shows. */
  readonly title: string;
  /** What stands after the title, such as a do's steps left. */
  readonly aside?: string | undefined;
  readonly unread: boolean;
  readonly done: boolean;
  /** The teammate a thread of someone else's waits on, whose face stands before the time. */
  readonly waitsOn?: Face | undefined;
  /** When it last changed, in epoch milliseconds. */
  readonly at?: number | undefined;
  /** When a reminder the reader set comes back, said in the time's place. */
  readonly due?: number | undefined;
  /** The open decide's options, each answered in one press; none where nothing is answered in place. */
  readonly options?: readonly ActivityOption[] | undefined;
  /** What the last press's answer did not do, standing under the options. */
  readonly note?: string | undefined;
};

/** The ink the row's words stand in: muted once done, the full ink while unread, and the body's at rest. */
function wordsInk(colors: BrandColors, unread: boolean, done: boolean): string {
  if (done) return colors.TEXT_MUTED;

  return unread ? colors.TEXT : colors.TEXT_BODY;
}

/**
 * Who did it, as round 4's Activity row leads with them: their face at the
 * row's face size, an agent's tile or a Manager's face, or a member's
 * picture, wearing the glyph of what the thread is at its corner, on a
 * disc of the ground, as an app's icon wears its badge: copper while the
 * thread needs the reader, the muted ink otherwise. It is never heard,
 * since the row's words say who and what.
 */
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

/** How far past its room the options' line may run and still stand, in points, since measured widths round. */
const ROUNDING = 1;

/**
 * A decide's options, each a capsule answered in one press, the one the
 * agent recommends filled in copper. Note that they stand on one line, as
 * the few short options a row offers (`ACTIVITY_PRESS_CHARACTERS_MOST`)
 * fit, until an unseen copy that never cuts measures them wider than their
 * room, as at a large text size, where they stand one under the other, so
 * no capsule is squeezed until its words break; they never start stacked,
 * which would grow every row a frame after it is drawn.
 */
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
        // Note that the room is measured as the width the row gives the options, never their own, since a frame with no least width took the line's whole width and the options never stacked.
        frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        onGeometryChange(({ width }) => setRoom(width)),
      ]}
    >
      {stacked ? (
        <VStack alignment="leading" spacing={SPACE.CHIP}>
          {chips}
        </VStack>
      ) : (
        <HStack spacing={SPACE.CHIP} modifiers={[fixedSize()]}>
          {chips}
        </HStack>
      )}
      {/* Note that the copy measuring the line takes no room and is neither seen nor heard. */}
      <HStack modifiers={[frame({ width: 0, height: 0 }), hidden(), accessibilityHidden(true)]}>
        <HStack
          spacing={SPACE.CHIP}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setLine(width))]}
        >
          {chips}
        </HStack>
      </HStack>
    </ZStack>
  );
}

/**
 * A thread as the Activity tab lists it (round 4, Nov 27, 2026), as Slack's
 * Activity reads: the copper unread dot in the margin while it is unread,
 * centered on the face, as Messages centers its own; who did it by their
 * face, wearing
 * the glyph of what the thread is, copper only while it needs the reader;
 * then, 12 pt past the face, their name in bold and what they did, with the
 * time at the line's end, a teammate it waits on before it; the task under
 * that, its status ring leading its name, muted; the thread's title in the
 * body style, a do's steps left after it; and, for a decide waiting on the reader, its options as capsules,
 * each answering in one press. Rows stand parted by air rather than
 * hairlines. An unread row also stands its words in the full ink, and is
 * heard as unread. Its acts are `RowFrame`'s, as every row's: its
 * swipes, its long press with its preview, its link, and, heard as one
 * element, its menu's acts as VoiceOver's Actions; a row holding its
 * options stays apart instead, as a row holding a button of its own does,
 * so each press is reached.
 */
export function ActivityRow(props: ActivityRowProps) {
  // Rig-only probe, never merged: counts each commit of this row (`apps/mobile/src/row-probe.ts`).
  useEffect(() =>
    (globalThis as { __vespinRowProbe?: (kind: string, id: string) => void }).__vespinRowProbe?.(
      "ActivityRow",
      props.id,
    ),
  );
  const { id, who, did, face, kind, needsYou, task, title, aside, unread, done } = props;
  const { waitsOn, at, due, note } = props;
  // Note that in Select mode a press only ticks the row, so its options step aside, as its swipes and its menu do.
  const choosing = useContext(RowChoosingContext);
  const options = choosing ? [] : (props.options ?? []);
  const colors = useColors();
  const large = useAccessibilitySize();
  const ink = wordsInk(colors, unread, done);
  // Note that the row's time moves on natively (`RowTime`), so the row reads its age only while VoiceOver reads what it is heard as, turning as its drawn time turns, and otherwise never draws again as the minute turns; a reminder's words, which turn with the day, read the minute instead.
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

  // Note that the unread dot stands in the margin centered on the face, as Messages centers its dot on a conversation's photo, drawn clear while read so the face and every word keep their columns.
  const row = (
    <HStack alignment="top" spacing={ROW_INSET.GUTTER}>
      <HStack modifiers={[frame({ height: faceSize })]}>
        <UnreadDot unread={unread} faded={done} />
      </HStack>
      <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
        <KindFace face={face} kind={kind} needsYou={needsYou} />
        <VStack alignment="leading" spacing={SPACE.ROW}>
          <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
            {/* Note that at an accessibility size the time stands under who did what, as a row's end stacks, so the name keeps the row's width. */}
            {large ? (
              <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
                {whoDid}
                {end}
              </VStack>
            ) : (
              <HStack alignment="firstTextBaseline" spacing={SPACE.ROW}>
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
      // Note that a row holding its options' presses stays apart rather than heard as one element, which would hide them, so VoiceOver and a flow reach each press.
      heard={options.length > 0 ? undefined : (props.heard ?? activityHeard(props, now))}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}

/** What VoiceOver hears of an Activity row: its title, then unread, what waits on you, who did what, what stands after the title, its task and the task's status, whom it waits on, and when. */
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
