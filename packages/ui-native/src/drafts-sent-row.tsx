import { HStack, Spacer, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  foregroundStyle,
  frame,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { DRAFTS_SENT_WORDS } from "@repo/features/drafts-sent-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { plainWords } from "@repo/features/plain-words";
import { sinceHeard } from "@repo/features/time-format";
import { countWords } from "@repo/features/words";
import type { ReactElement } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { ROW_TEST_ID, type RowActs, RowFrame, type RowHeard, RowTime } from "./list-row.js";
import { AgentTile } from "./marks.js";
import { useMinute } from "./minute.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PREVIEW_LINES = { STANDARD: 2, ACCESSIBILITY: 5 } as const;

const PLACE_PART = " · ";

const FILE_NOUN = { one: "file", many: "files" } as const;

export interface DraftsSentAgentLook {
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

export type DraftRowProps = RowActs & {
  readonly id: string;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly picks?: readonly string[] | undefined;
  readonly attachmentCount?: number | undefined;
  readonly agent?: DraftsSentAgentLook | undefined;
};

export type SentMessageRowProps = RowActs & {
  readonly id: string;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly sentAt: number;
  readonly agent?: DraftsSentAgentLook | undefined;
};

function MessageListRowBody({
  place,
  context,
  body,
  picks,
  attachmentCount = 0,
  agent,
  end,
}: {
  readonly place: string;
  readonly context: string | undefined;
  readonly body: string;
  readonly picks?: readonly string[] | undefined;
  readonly attachmentCount?: number | undefined;
  readonly agent: DraftsSentAgentLook | undefined;
  readonly end: ReactElement;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const plain = plainWords(body).trim();
  const pickLine = picks !== undefined && picks.length > 0 ? picks.join(PLACE_PART) : undefined;
  const fileWords = attachmentCount > 0 ? countWords(attachmentCount, FILE_NOUN) : undefined;

  const heading = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        foregroundStyle(colors.TEXT),
        ...(large ? [] : [lineLimit(1)]),
      ]}
    >
      <Text modifiers={[font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" })]}>{place}</Text>
      {context === undefined ? null : (
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{`${PLACE_PART}${context}`}</Text>
      )}
    </Text>
  );

  return (
    <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
      <HStack modifiers={[frame({ width: faceSize, height: faceSize }), accessibilityHidden()]}>
        <AgentTile harness={agent?.harness} face={agent?.face} size={faceSize} />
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
        {pickLine === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.TAG }),
              foregroundStyle(colors.TEXT_MUTED),
              ...(large ? [] : [lineLimit(1)]),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            ]}
          >
            {pickLine}
          </Text>
        )}
        {plain === "" ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_BODY),
              lineLimit(large ? PREVIEW_LINES.ACCESSIBILITY : PREVIEW_LINES.STANDARD),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            ]}
          >
            {plain}
          </Text>
        )}
        {fileWords === undefined ? null : (
          <HStack spacing={GLYPH_GAP.COMPACT}>
            <GlyphImage glyph={GLYPH.ATTACH} textStyle={TYPE_ROLE.TIME} color={colors.TEXT_MUTED} />
            <Text
              modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
            >
              {fileWords}
            </Text>
          </HStack>
        )}
      </VStack>
    </HStack>
  );
}

function DraftEnd() {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
        foregroundStyle(colors.ATTENTION),
      ]}
    >
      {DRAFTS_SENT_WORDS.DRAFT}
    </Text>
  );
}

function draftHeard(props: DraftRowProps): RowHeard {
  const plain = plainWords(props.body).trim();
  const picks = props.picks?.join(PLACE_PART);
  const label = plain !== "" ? plain : (picks ?? props.place);

  return {
    label,
    value: [props.place, props.context, DRAFTS_SENT_WORDS.DRAFT],
  };
}

export function DraftRow(props: DraftRowProps) {
  return (
    <RowFrame
      {...props}
      id={props.id}
      testId={ROW_TEST_ID.DRAFT}
      row={
        <MessageListRowBody
          place={props.place}
          context={props.context}
          body={props.body}
          picks={props.picks}
          attachmentCount={props.attachmentCount}
          agent={props.agent}
          end={<DraftEnd />}
        />
      }
      heard={props.heard ?? draftHeard(props)}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}

function sentHeard(props: SentMessageRowProps, now: number): RowHeard {
  const plain = plainWords(props.body).trim();

  return {
    label: plain !== "" ? plain : props.place,
    value: [props.place, props.context, sinceHeard(props.sentAt, now)],
  };
}

export function SentMessageRow(props: SentMessageRowProps) {
  const now = useMinute();

  return (
    <RowFrame
      {...props}
      id={props.id}
      testId={ROW_TEST_ID.SENT}
      row={
        <MessageListRowBody
          place={props.place}
          context={props.context}
          body={props.body}
          agent={props.agent}
          end={<RowTime at={props.sentAt} />}
        />
      }
      heard={props.heard ?? sentHeard(props, now)}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}
