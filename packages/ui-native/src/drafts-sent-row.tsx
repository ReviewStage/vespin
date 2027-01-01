import { DRAFTS_SENT_WORDS } from "@repo/features/drafts-sent-model";
import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { plainWords } from "@repo/features/plain-words";
import { sinceHeard } from "@repo/features/time-format";
import { UNSENT_SEND_STATE, type UnsentSendState } from "@repo/features/unsent-sends";
import { countWords, VERB } from "@repo/features/words";
import type { ReactElement } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { FacedRow } from "./faced-row.js";
import { GLYPH } from "./glyph.js";
import { useMinute } from "./minute.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowTime } from "./native-row-marks.js";
import { NativeAgentTile, RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import { ROW_TEST_ID, type RowHeard } from "./row-look.js";
import { type LongPressGroup, ROW_ACTION_TONE, type RowAction } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { NativeUndeliveredStatus } from "./undelivered-mark.js";

const PREVIEW_LINES = { COMPACT: 1, STANDARD: 2, ACCESSIBILITY: 5 } as const;

const PLACE_PART = " · ";

const UNSENT_PLACE_PART = " — ";

const FILE_NOUN = { one: "file", many: "files" } as const;

export interface DraftsSentAgentLook {
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

export type DraftRowProps = {
  readonly id: string;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly picks?: readonly string[] | undefined;
  readonly attachmentCount?: number | undefined;
  readonly agent?: DraftsSentAgentLook | undefined;
  readonly onEdit: () => void;
  readonly onOpenAgent: () => void;
  readonly onDelete: () => void;
};

export type SentMessageRowProps = {
  readonly id: string;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly sentAt: number;
  readonly agent?: DraftsSentAgentLook | undefined;
  readonly onOpen: () => void;
  readonly onCopy: () => void;
  readonly onOpenAgent: () => void;
};

export type UnsentMessageRowProps = {
  readonly id: string;
  readonly state: UnsentSendState;
  readonly place: string;
  readonly context?: string | undefined;
  readonly body: string;
  readonly status?: string | undefined;
  readonly newThread?: boolean | undefined;
  readonly at: number;
  readonly attachmentCount?: number | undefined;
  readonly agent?: DraftsSentAgentLook | undefined;
  readonly retrying?: boolean | undefined;
  readonly onOpen: () => void;
  readonly onRetry?: (() => void) | undefined;
  readonly onDiscard?: (() => void) | undefined;
  readonly onOpenAgent?: (() => void) | undefined;
};

const styles = StyleSheet.create({
  writer: { fontSize: ROLE_SIZE.WRITER, fontWeight: "700" },
  files: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
});

function MessageListRowBody({
  place,
  context,
  contextSeparator = PLACE_PART,
  body,
  picks,
  attachmentCount = 0,
  agent,
  end,
  dimmed = false,
  compact = false,
  foot,
}: {
  readonly place: string;
  readonly context: string | undefined;
  readonly contextSeparator?: string | undefined;
  readonly body: string;
  readonly picks?: readonly string[] | undefined;
  readonly attachmentCount?: number | undefined;
  readonly agent: DraftsSentAgentLook | undefined;
  readonly end: ReactElement;
  readonly dimmed?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly foot?: ReactElement | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const faceSize = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const fileGlyph = useScaledSize(ROLE_SIZE.TIME);
  const plain = plainWords(body).trim();
  const pickLine = picks !== undefined && picks.length > 0 ? picks.join(PLACE_PART) : undefined;
  const fileWords = attachmentCount > 0 ? countWords(attachmentCount, FILE_NOUN) : undefined;
  const titleInk = dimmed ? colors.TEXT_MUTED : colors.TEXT;
  const bodyInk = dimmed ? colors.TEXT_MUTED : colors.TEXT_BODY;

  const previewLimit = large
    ? PREVIEW_LINES.ACCESSIBILITY
    : compact
      ? PREVIEW_LINES.COMPACT
      : PREVIEW_LINES.STANDARD;

  return (
    <FacedRow
      face={<NativeAgentTile harness={agent?.harness} face={agent?.face} size={faceSize} />}
      title={
        <RowWords size={ROLE_SIZE.ROW_TITLE} ink={titleInk} lines={large ? undefined : 1}>
          <NativeText style={styles.writer}>{place}</NativeText>
          {context === undefined ? null : (
            <NativeText
              style={{ color: colors.TEXT_MUTED }}
            >{`${contextSeparator}${context}`}</NativeText>
          )}
        </RowWords>
      }
      end={end}
    >
      {pickLine === undefined ? null : (
        <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={large ? undefined : 1}>
          {pickLine}
        </RowWords>
      )}
      {plain === "" ? null : (
        <RowWords ink={bodyInk} lines={previewLimit}>
          {plain}
        </RowWords>
      )}
      {fileWords === undefined ? null : (
        <View style={styles.files}>
          <NativeGlyph glyph={GLYPH.ATTACH} size={fileGlyph} color={colors.TEXT_MUTED} />
          <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED}>
            {fileWords}
          </RowWords>
        </View>
      )}
      {foot}
    </FacedRow>
  );
}

function DraftEnd() {
  const colors = useColors();

  return (
    <RowWords size={ROLE_SIZE.TIME} weight="600" ink={colors.ATTENTION}>
      {DRAFTS_SENT_WORDS.DRAFT}
    </RowWords>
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

export function DraftRow(props: DraftRowProps) {
  const primary: LongPressGroup = [
    {
      label: DRAFTS_SENT_WORDS.EDIT,
      symbol: GLYPH.EDIT,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: props.onEdit,
    },
    {
      label: DRAFTS_SENT_WORDS.OPEN_AGENT,
      symbol: GLYPH.OPEN,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: props.onOpenAgent,
    },
  ];

  const remove: RowAction = {
    label: DRAFTS_SENT_WORDS.DELETE,
    symbol: GLYPH.DELETE,
    tone: ROW_ACTION_TONE.DESTRUCTIVE,
    onPress: props.onDelete,
  };

  return (
    <NativeRowFrame
      id={props.id}
      testId={ROW_TEST_ID.DRAFT}
      menu={[primary, [remove]]}
      trailingActions={[remove]}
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
      heard={draftHeard(props)}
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

function sentMenu(props: SentMessageRowProps): readonly LongPressGroup[] {
  return [
    [
      {
        label: DRAFTS_SENT_WORDS.OPEN,
        symbol: GLYPH.OPEN,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: props.onOpen,
      },
      ...(props.body.trim() === ""
        ? []
        : [
            {
              label: DRAFTS_SENT_WORDS.COPY,
              symbol: GLYPH.COPY,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: props.onCopy,
            },
          ]),
      {
        label: DRAFTS_SENT_WORDS.OPEN_AGENT,
        symbol: GLYPH.AGENT,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: props.onOpenAgent,
      },
    ],
  ];
}

export function SentMessageRow(props: SentMessageRowProps) {
  const now = useMinute();

  return (
    <NativeRowFrame
      id={props.id}
      testId={ROW_TEST_ID.SENT}
      menu={sentMenu(props)}
      row={
        <MessageListRowBody
          place={props.place}
          context={props.context}
          body={props.body}
          agent={props.agent}
          end={<NativeRowTime at={props.sentAt} />}
        />
      }
      heard={sentHeard(props, now)}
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

function unsentPrimary(props: UnsentMessageRowProps): LongPressGroup {
  return [
    ...(props.onRetry === undefined || props.retrying === true
      ? []
      : [
          {
            label: VERB.TRY_AGAIN,
            symbol: GLYPH.RETRY,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: props.onRetry,
          },
        ]),
    {
      label: DRAFTS_SENT_WORDS.OPEN,
      symbol: GLYPH.OPEN,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: props.onOpen,
    },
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
}

export function UnsentMessageRow(props: UnsentMessageRowProps) {
  const now = useMinute();
  const failed = props.state === UNSENT_SEND_STATE.FAILED;

  const removes: readonly RowAction[] =
    props.onDiscard === undefined || props.retrying === true
      ? []
      : [
          {
            label: UNDELIVERED_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: props.onDiscard,
          },
        ];

  return (
    <NativeRowFrame
      id={props.id}
      testId={ROW_TEST_ID.UNSENT}
      menu={removes.length === 0 ? [unsentPrimary(props)] : [unsentPrimary(props), removes]}
      trailingActions={removes}
      row={
        <MessageListRowBody
          place={props.place}
          context={props.context}
          contextSeparator={UNSENT_PLACE_PART}
          body={props.body}
          attachmentCount={props.attachmentCount}
          agent={props.agent}
          dimmed={!failed}
          compact
          end={<NativeRowTime at={props.at} />}
          foot={
            failed ? (
              <NativeUndeliveredStatus newThread={props.newThread === true} status={props.status} />
            ) : undefined
          }
        />
      }
      heard={unsentHeard(props, now)}
      vertical={ROW_INSET.ACTIVITY_VERTICAL}
      rule={false}
    />
  );
}
