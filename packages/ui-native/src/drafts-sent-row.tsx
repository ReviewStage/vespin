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
import { UNSENT_SEND_STATE, type UnsentSendState } from "@repo/features/unsent-sends";
import { countWords } from "@repo/features/words";
import type { ReactElement } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import {
  type LongPressGroup,
  ROW_ACTION_TONE,
  ROW_TEST_ID,
  type RowActs,
  RowFrame,
  type RowHeard,
  RowTime,
} from "./list-row.js";
import { AgentTile } from "./marks.js";
import { useMinute } from "./minute.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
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
  readonly onEdit?: (() => void) | undefined;
  readonly onOpenAgent?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
};

export type SentMessageRowProps = RowActs & {
  readonly id: string;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly sentAt: number;
  readonly agent?: DraftsSentAgentLook | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly onCopy?: (() => void) | undefined;
  readonly onOpenAgent?: (() => void) | undefined;
};

export type UnsentMessageRowProps = RowActs & {
  readonly id: string;
  readonly state: UnsentSendState;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly status: string;
  readonly at: number;
  readonly attachmentCount?: number | undefined;
  readonly agent?: DraftsSentAgentLook | undefined;
  readonly retrying?: boolean | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly onDiscard?: (() => void) | undefined;
  readonly onOpenAgent?: (() => void) | undefined;
};

function MessageListRowBody({
  place,
  context,
  body,
  picks,
  attachmentCount = 0,
  agent,
  end,
  dimmed = false,
  foot,
}: {
  readonly place: string;
  readonly context: string | undefined;
  readonly body: string;
  readonly picks?: readonly string[] | undefined;
  readonly attachmentCount?: number | undefined;
  readonly agent: DraftsSentAgentLook | undefined;
  readonly end: ReactElement;
  readonly dimmed?: boolean | undefined;
  readonly foot?: ReactElement | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const plain = plainWords(body).trim();
  const pickLine = picks !== undefined && picks.length > 0 ? picks.join(PLACE_PART) : undefined;
  const fileWords = attachmentCount > 0 ? countWords(attachmentCount, FILE_NOUN) : undefined;
  const bodyInk = dimmed ? colors.TEXT_MUTED : colors.TEXT_BODY;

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
              foregroundStyle(bodyInk),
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
        {foot ?? null}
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

  const picks =
    props.picks !== undefined && props.picks.length > 0 ? props.picks.join(PLACE_PART) : undefined;

  const files =
    props.attachmentCount !== undefined && props.attachmentCount > 0
      ? countWords(props.attachmentCount, FILE_NOUN)
      : undefined;

  const label = plain !== "" ? plain : (picks ?? files ?? props.place);

  return {
    label,
    value: [props.place, props.context, files, DRAFTS_SENT_WORDS.DRAFT],
  };
}

function draftMenu(props: DraftRowProps): readonly LongPressGroup[] | undefined {
  if (props.menu !== undefined) return props.menu;

  const primary = [
    ...(props.onEdit === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.EDIT,
            symbol: GLYPH.EDIT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onEdit,
          },
        ]),
    ...(props.onOpenAgent === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.OPEN_AGENT,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onOpenAgent,
          },
        ]),
  ];

  const destructive =
    props.onDelete === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: props.onDelete,
          },
        ];

  const groups: LongPressGroup[] = [
    ...(primary.length > 0 ? [primary] : []),
    ...(destructive.length > 0 ? [destructive] : []),
  ];

  return groups.length > 0 ? groups : undefined;
}

export function DraftRow(props: DraftRowProps) {
  const trailingActions =
    props.trailingActions ??
    (props.onDelete === undefined
      ? undefined
      : [
          {
            label: DRAFTS_SENT_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: props.onDelete,
          },
        ]);

  return (
    <RowFrame
      {...props}
      id={props.id}
      testId={ROW_TEST_ID.DRAFT}
      menu={draftMenu(props)}
      trailingActions={trailingActions}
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

function sentMenu(props: SentMessageRowProps): readonly LongPressGroup[] | undefined {
  if (props.menu !== undefined) return props.menu;

  const actions = [
    ...(props.onOpen === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.OPEN,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onOpen,
          },
        ]),
    ...(props.onCopy === undefined || props.body.trim() === ""
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.COPY,
            symbol: GLYPH.COPY,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onCopy,
          },
        ]),
    ...(props.onOpenAgent === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.OPEN_AGENT,
            symbol: GLYPH.AGENT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onOpenAgent,
          },
        ]),
  ];

  return actions.length > 0 ? [actions] : undefined;
}

export function SentMessageRow(props: SentMessageRowProps) {
  const now = useMinute();

  return (
    <RowFrame
      {...props}
      id={props.id}
      testId={ROW_TEST_ID.SENT}
      menu={sentMenu(props)}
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

function unsentHeard(props: UnsentMessageRowProps, now: number): RowHeard {
  const plain = plainWords(props.body).trim();

  return {
    label: plain !== "" ? plain : props.place,
    value: [props.place, props.context, props.status, sinceHeard(props.at, now)],
  };
}

function unsentMenu(props: UnsentMessageRowProps): readonly LongPressGroup[] | undefined {
  if (props.menu !== undefined) return props.menu;

  const primary = [
    ...(props.onRetry === undefined || props.retrying === true
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.RETRY,
            symbol: GLYPH.RETRY,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onRetry,
          },
        ]),
    ...(props.onOpen === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.OPEN,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onOpen,
          },
        ]),
    ...(props.onOpenAgent === undefined
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.OPEN_AGENT,
            symbol: GLYPH.AGENT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onOpenAgent,
          },
        ]),
  ];

  const destructive =
    props.onDiscard === undefined || props.retrying === true
      ? []
      : [
          {
            label: DRAFTS_SENT_WORDS.DISCARD,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: props.onDiscard,
          },
        ];

  const groups: LongPressGroup[] = [
    ...(primary.length > 0 ? [primary] : []),
    ...(destructive.length > 0 ? [destructive] : []),
  ];

  return groups.length > 0 ? groups : undefined;
}

function UnsentFoot({
  state,
  status,
  retrying,
  onRetry,
  onDiscard,
}: Pick<UnsentMessageRowProps, "state" | "status" | "retrying" | "onRetry" | "onDiscard">) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const failed = state === UNSENT_SEND_STATE.FAILED;
  const statusInk = failed ? colors.DANGER_TEXT : colors.TEXT_MUTED;
  const statusGlyph = failed ? GLYPH.FAILED : GLYPH.TIME;
  const hasActions = failed && (onRetry !== undefined || onDiscard !== undefined);

  const actions = !hasActions ? null : large ? (
    <VStack alignment="leading" spacing={SPACE.S1}>
      {onRetry === undefined ? null : (
        <Button
          label={DRAFTS_SENT_WORDS.RETRY}
          symbol={GLYPH.RETRY}
          look={BUTTON_LOOK.BORDERED}
          size={BUTTON_SIZE.SMALL}
          disabled={retrying}
          onPress={onRetry}
        />
      )}
      {onDiscard === undefined ? null : (
        <Button
          label={DRAFTS_SENT_WORDS.DISCARD}
          symbol={GLYPH.DELETE}
          look={BUTTON_LOOK.PLAIN}
          size={BUTTON_SIZE.SMALL}
          destructive
          disabled={retrying}
          onPress={onDiscard}
        />
      )}
    </VStack>
  ) : (
    <HStack spacing={SPACE.S2}>
      {onRetry === undefined ? null : (
        <Button
          label={DRAFTS_SENT_WORDS.RETRY}
          symbol={GLYPH.RETRY}
          look={BUTTON_LOOK.BORDERED}
          size={BUTTON_SIZE.SMALL}
          disabled={retrying}
          onPress={onRetry}
        />
      )}
      {onDiscard === undefined ? null : (
        <Button
          label={DRAFTS_SENT_WORDS.DISCARD}
          symbol={GLYPH.DELETE}
          look={BUTTON_LOOK.PLAIN}
          size={BUTTON_SIZE.SMALL}
          destructive
          disabled={retrying}
          onPress={onDiscard}
        />
      )}
    </HStack>
  );

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      <HStack alignment="firstTextBaseline" spacing={GLYPH_GAP.COMPACT}>
        <GlyphImage glyph={statusGlyph} textStyle={TYPE_ROLE.TIME} color={statusInk} />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME }),
            foregroundStyle(statusInk),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ]}
        >
          {status}
        </Text>
      </HStack>
      {actions}
    </VStack>
  );
}

export function UnsentMessageRow(props: UnsentMessageRowProps) {
  const now = useMinute();
  const failed = props.state === UNSENT_SEND_STATE.FAILED;
  const hasInlineActions = failed && (props.onRetry !== undefined || props.onDiscard !== undefined);

  const trailingActions =
    props.trailingActions ??
    (props.onDiscard === undefined || props.retrying === true
      ? undefined
      : [
          {
            label: DRAFTS_SENT_WORDS.DISCARD,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: props.onDiscard,
          },
        ]);

  return (
    <RowFrame
      {...props}
      id={props.id}
      testId={ROW_TEST_ID.UNSENT}
      menu={unsentMenu(props)}
      trailingActions={trailingActions}
      row={
        <MessageListRowBody
          place={props.place}
          context={props.context}
          body={props.body}
          attachmentCount={props.attachmentCount}
          agent={props.agent}
          dimmed={!failed}
          end={<RowTime at={props.at} />}
          foot={
            <UnsentFoot
              state={props.state}
              status={props.status}
              retrying={props.retrying}
              onRetry={props.onRetry}
              onDiscard={props.onDiscard}
            />
          }
        />
      }
      heard={hasInlineActions ? undefined : (props.heard ?? unsentHeard(props, now))}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}
