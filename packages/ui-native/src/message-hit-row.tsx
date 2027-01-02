import { STATUS_TONE } from "@repo/brand/status-tone";
import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import type { MatchRange } from "@repo/features/search-tokens";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard } from "@repo/features/time-format";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import type { ActivityFace } from "./activity-row.js";
import { FacedRow } from "./faced-row.js";
import type { Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import { NativeAvatar } from "./message-row.js";
import { useAgeWhile } from "./minute.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeMarkedWords } from "./native-row-head.js";
import { NativeRowTime, NativeTaskStatusMark } from "./native-row-marks.js";
import { NativeAgentTile, NativeToneGlyph, RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import { ROW_TEST_ID, type RowActs } from "./row-look.js";
import { toneWash, useColors } from "./tokens/colors.js";
import { MARK_SIZE, ROW_INSET } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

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

const styles = StyleSheet.create({
  face: { alignItems: "center", justifyContent: "center" },
  place: { fontSize: ROLE_SIZE.WRITER, fontWeight: "400" },
});

function HitFace({ lead }: { readonly lead: MessageHitLead }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.MESSAGE_FACE);

  if (lead.kind === MESSAGE_HIT_LEAD.FACE) {
    const { face } = lead;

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

  const look =
    lead.kind === MESSAGE_HIT_LEAD.GLYPH && lead.line !== undefined
      ? INBOX_LINE_LOOK[lead.line]
      : undefined;

  return (
    <View
      style={[
        styles.face,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: look === undefined ? colors.CHIP_HOVER : toneWash(colors, look.tone),
        },
      ]}
    >
      {lead.kind === MESSAGE_HIT_LEAD.STATUS ? (
        <NativeTaskStatusMark status={lead.status} />
      ) : (
        <NativeToneGlyph
          glyph={look?.symbol ?? lead.glyph}
          tone={look?.tone ?? STATUS_TONE.NEUTRAL}
          size={ROLE_SIZE.ROW_LINE}
        />
      )}
    </View>
  );
}

export function MessageHitRow(props: MessageHitRowProps) {
  const { who, place, snippet, marks, wraps, lead, at } = props;
  const colors = useColors();
  const large = useAccessibilitySize();
  const now = useAgeWhile(at, useVoiceOver());

  const snippetLines = large
    ? LINES.SNIPPET.ACCESSIBILITY
    : wraps
      ? LINES.SNIPPET.WRAPPED
      : LINES.SNIPPET.STANDARD;

  return (
    <NativeRowFrame
      {...props}
      testId={ROW_TEST_ID.THREAD}
      heard={
        props.heard ?? {
          label: who,
          value: [leadHeard(lead), place, snippet, sinceHeard(at, now)],
        }
      }
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
      row={
        <FacedRow
          dot={{ unread: false, faded: false }}
          face={<HitFace lead={lead} />}
          title={
            <RowWords
              size={ROLE_SIZE.WRITER}
              weight="700"
              ink={colors.TEXT}
              lines={large ? LINES.TITLE.ACCESSIBILITY : LINES.TITLE.STANDARD}
            >
              {who}
              {place === undefined ? null : (
                <NativeText style={[styles.place, { color: colors.TEXT_MUTED }]}>
                  {` · ${place}`}
                </NativeText>
              )}
            </RowWords>
          }
          end={<NativeRowTime at={at} />}
        >
          <RowWords size={ROLE_SIZE.ROW_TITLE} ink={colors.TEXT_MUTED} lines={snippetLines}>
            <NativeMarkedWords words={snippet} marks={marks} ink={colors.TEXT} />
          </RowWords>
        </FacedRow>
      }
    />
  );
}
