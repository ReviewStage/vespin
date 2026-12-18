import { HStack, Image, Spacer, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  foregroundStyle,
  frame,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { LATER_SECTION_LABEL } from "@repo/features/later-list-words";
import { isDue, LATER_FILTER } from "@repo/features/later-model";
import {
  LATER_SUBJECT,
  type LaterRow as LaterRowValue,
  type LaterSubjectKind,
} from "@repo/features/later-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { dueText } from "@repo/features/time-format";
import type { ReactElement } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { ROW_TEST_ID, type RowActs, RowFrame, type RowHeard } from "./list-row.js";
import { AgentTile, Avatar } from "./marks.js";
import { useMinute } from "./minute.js";
import { MESSAGE_MARK_LOOK, ReminderDue, ReminderMark } from "./reminder-mark.js";
import { replayPrivate } from "./replay-private.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PREVIEW_LINES = { STANDARD: 2, ACCESSIBILITY: 5 } as const;

const PLACE_PART = " · ";

const OVERDUE_WORDS = LATER_SECTION_LABEL[LATER_FILTER.OVERDUE];

const SET_ASIDE_WORDS = LATER_SECTION_LABEL[LATER_FILTER.NO_REMINDER];

export type LaterKnownSubject = Extract<LaterRowValue["subject"], { kind: LaterSubjectKind }>;

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterKnownSubject, { kind: Kind }>;

type LaterRowProps = RowActs & {
  readonly id: string;
  readonly subject: LaterKnownSubject;
  readonly savedAt: number;
  readonly remindAt: number | null;
  readonly pictureOf?: ((userId: string) => string | undefined) | undefined;
  readonly agentOf?: ((agentId: string) => LaterAgentLook | undefined) | undefined;
};

export interface LaterAgentLook {
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

type SubjectBody<Kind extends LaterSubjectKind> = (props: {
  readonly subject: SubjectOf<Kind>;
  readonly end: ReactElement;
  readonly pictureOf: LaterRowProps["pictureOf"];
  readonly agentOf: LaterRowProps["agentOf"];
}) => ReactElement;

type SubjectRead<Kind extends LaterSubjectKind> = {
  readonly Body: SubjectBody<Kind>;
  readonly heard: (subject: SubjectOf<Kind>) => RowHeard;
};

function MessageBody({
  subject,
  end,
  pictureOf,
  agentOf,
}: Parameters<SubjectBody<typeof LATER_SUBJECT.MESSAGE>>[0]) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const writer = subject.authorName ?? subject.title ?? "";
  const place = subject.title === null || subject.title === writer ? undefined : subject.title;
  const agent = subject.agentId === null ? undefined : agentOf?.(subject.agentId);

  const heading = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        foregroundStyle(colors.TEXT),
        ...(large ? [] : [lineLimit(1)]),
      ]}
    >
      <Text modifiers={[font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" })]}>{writer}</Text>
      {place === undefined ? null : (
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{`${PLACE_PART}${place}`}</Text>
      )}
    </Text>
  );

  return (
    <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
      <HStack modifiers={[frame({ width: faceSize, height: faceSize }), accessibilityHidden()]}>
        {subject.authorUserId === null ? (
          <AgentTile harness={agent?.harness} face={agent?.face} size={faceSize} />
        ) : (
          <Avatar
            name={writer}
            id={subject.authorUserId}
            picture={pictureOf?.(subject.authorUserId)}
            size={faceSize}
          />
        )}
      </HStack>
      <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
        {large ? (
          <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
            {heading}
            {end}
          </VStack>
        ) : (
          <HStack alignment="firstTextBaseline" spacing={SPACE_OFF_GRID.S2_5}>
            {heading}
            <Spacer />
            {end}
          </HStack>
        )}
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_BODY),
            lineLimit(large ? PREVIEW_LINES.ACCESSIBILITY : PREVIEW_LINES.STANDARD),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            replayPrivate(),
          ]}
        >
          {subject.preview}
        </Text>
      </VStack>
    </HStack>
  );
}

const LATER_SUBJECT_READ = {
  [LATER_SUBJECT.MESSAGE]: {
    Body: MessageBody,
    heard: (subject) => ({
      label: subject.preview,
      value: [subject.authorName ?? undefined, subject.title ?? undefined],
    }),
  },
} as const satisfies { readonly [Kind in LaterSubjectKind]: SubjectRead<Kind> };

function LaterEnd({
  remindAt,
  savedAt,
  now,
}: Pick<LaterRowProps, "remindAt" | "savedAt"> & { readonly now: number }) {
  const colors = useColors();
  const clock = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  if (remindAt === null) return <ReminderMark look={MESSAGE_MARK_LOOK.SET_ASIDE} />;

  if (!isDue({ savedAt, remindAt, completedAt: null }, now)) return <ReminderDue at={remindAt} />;

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image
        {...glyphImage(GLYPH.TIME)}
        size={clock}
        color={colors.ATTENTION}
        modifiers={[accessibilityHidden(true)]}
      />
      <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
            foregroundStyle(colors.ATTENTION),
          ]}
        >
          {OVERDUE_WORDS}
        </Text>
        {` ${dueText(remindAt, now)}`}
      </Text>
    </HStack>
  );
}

function laterHeard(props: LaterRowProps, now: number): RowHeard {
  const { subject, remindAt, savedAt } = props;
  const read = LATER_SUBJECT_READ[subject.kind];
  const told = read.heard(subject);

  const when =
    remindAt === null
      ? SET_ASIDE_WORDS
      : isDue({ savedAt, remindAt, completedAt: null }, now)
        ? `${OVERDUE_WORDS} ${dueText(remindAt, now)}`
        : `${REMIND_WORDS.DUE} ${dueText(remindAt, now)}`;

  return { label: told.label, value: [...told.value, when] };
}

export function LaterRow(props: LaterRowProps) {
  const { id, subject, remindAt, savedAt, pictureOf, agentOf } = props;
  const now = useMinute();
  const { Body } = LATER_SUBJECT_READ[subject.kind];

  const end = <LaterEnd remindAt={remindAt} savedAt={savedAt} now={now} />;

  return (
    <RowFrame
      {...props}
      id={id}
      testId={ROW_TEST_ID.LATER}
      row={<Body subject={subject} end={end} pictureOf={pictureOf} agentOf={agentOf} />}
      heard={props.heard ?? laterHeard(props, now)}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}
