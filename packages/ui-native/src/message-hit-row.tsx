import { Circle, HStack, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  foregroundStyle,
  frame,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import type { MatchRange } from "@repo/features/search-tokens";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard } from "@repo/features/time-format";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import type { ActivityFace } from "./activity-row.js";
import { font } from "./font.js";
import type { Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import { RowFrame, RowTime } from "./list-row.js";
import { AgentTile, Avatar, TaskStatusMark, ToneGlyph, UnreadDot } from "./marks.js";
import { useAgeWhile } from "./minute.js";
import { ROW_TEST_ID, type RowActs } from "./row-look.js";
import { markedParts } from "./searched-title-model.js";
import { Text } from "./text.js";
import { STATUS_TONE, toneWash, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const LINES = {
  TITLE: { STANDARD: 1, ACCESSIBILITY: 6 },
  SNIPPET: { STANDARD: 2, WRAPPED: 4, ACCESSIBILITY: 6 },
} as const;

export const MESSAGE_HIT_LEAD = {
  FACE: "face",
  STATUS: "status",
  GLYPH: "glyph",
} as const;

export type MessageHitLead =
  | { readonly kind: typeof MESSAGE_HIT_LEAD.FACE; readonly face: ActivityFace }
  | { readonly kind: typeof MESSAGE_HIT_LEAD.STATUS; readonly status: TaskStatus }
  | {
      readonly kind: typeof MESSAGE_HIT_LEAD.GLYPH;
      readonly glyph: Glyph;
      readonly line?: InboxLineKind | undefined;
    };

type MessageHitRowProps = RowActs & {
  readonly id: string;
  readonly who: string;
  readonly place: string | undefined;
  readonly snippet: string;
  readonly marks: readonly MatchRange[];
  readonly wraps: boolean;
  readonly lead: MessageHitLead;
  readonly at: number;
};

function leadHeard(lead: MessageHitLead): string | undefined {
  switch (lead.kind) {
    case MESSAGE_HIT_LEAD.FACE:
      return undefined;
    case MESSAGE_HIT_LEAD.STATUS:
      return TASK_STATUS_WORDS[lead.status];
    case MESSAGE_HIT_LEAD.GLYPH:
      return lead.line !== undefined && INBOX_LINE_LOOK[lead.line]?.tone === STATUS_TONE.ATTENTION
        ? NEEDS_YOU.LABEL
        : undefined;
  }
}

function HitFace({ lead }: { readonly lead: MessageHitLead }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const placed = [frame({ width: size, height: size }), accessibilityHidden()];

  switch (lead.kind) {
    case MESSAGE_HIT_LEAD.FACE:
      return (
        <ZStack modifiers={placed}>
          {lead.face.agent ? (
            <AgentTile harness={lead.face.harness} face={lead.face.manager} size={size} />
          ) : (
            <Avatar
              name={lead.face.person.name}
              id={lead.face.person.id}
              picture={lead.face.person.picture}
              size={size}
            />
          )}
        </ZStack>
      );

    case MESSAGE_HIT_LEAD.STATUS:
      return (
        <ZStack modifiers={placed}>
          <Circle modifiers={[foregroundStyle(colors.CHIP_HOVER)]} />
          <TaskStatusMark status={lead.status} />
        </ZStack>
      );

    case MESSAGE_HIT_LEAD.GLYPH: {
      const look = lead.line === undefined ? undefined : INBOX_LINE_LOOK[lead.line];
      const tone = look?.tone ?? STATUS_TONE.NEUTRAL;

      return (
        <ZStack modifiers={placed}>
          <Circle
            modifiers={[
              foregroundStyle(look === undefined ? colors.CHIP_HOVER : toneWash(colors, tone)),
            ]}
          />
          <ToneGlyph
            glyph={look?.symbol ?? lead.glyph}
            tone={tone}
            textStyle={TYPE_ROLE.ROW_LINE}
            hidden
          />
        </ZStack>
      );
    }
  }
}

export function MessageHitRow(props: MessageHitRowProps) {
  const { id, who, place, snippet, marks, wraps, lead, at } = props;
  const colors = useColors();
  const large = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const now = useAgeWhile(at, useVoiceOver());

  const snippetLines = large
    ? LINES.SNIPPET.ACCESSIBILITY
    : wraps
      ? LINES.SNIPPET.WRAPPED
      : LINES.SNIPPET.STANDARD;

  const title = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" }),
        foregroundStyle(colors.TEXT),
        lineLimit(large ? LINES.TITLE.ACCESSIBILITY : LINES.TITLE.STANDARD),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <Text>{who}</Text>
      {place === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.WRITER, weight: "regular" }),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {` · ${place}`}
        </Text>
      )}
    </Text>
  );

  const time = <RowTime at={at} />;

  const row = (
    <HStack alignment="top" spacing={ROW_INSET.GUTTER}>
      <HStack modifiers={[frame({ height: faceSize })]}>
        <UnreadDot unread={false} />
      </HStack>
      <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
        <HitFace lead={lead} />
        <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
          {large ? (
            <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
              {title}
              {time}
            </VStack>
          ) : (
            <HStack alignment="firstTextBaseline" spacing={GLYPH_GAP.MESSAGE}>
              {title}
              {time}
            </HStack>
          )}
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE }),
              foregroundStyle(colors.TEXT_MUTED),
              lineLimit(snippetLines),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            ]}
          >
            {markedParts(snippet, marks).map(({ text, marked }, part) => (
              <Text
                key={part}
                modifiers={
                  marked
                    ? [
                        font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "bold" }),
                        foregroundStyle(colors.TEXT),
                      ]
                    : []
                }
              >
                {text}
              </Text>
            ))}
          </Text>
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
      heard={
        props.heard ?? {
          label: who,
          value: [leadHeard(lead), place, snippet, sinceHeard(at, now)],
        }
      }
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}
