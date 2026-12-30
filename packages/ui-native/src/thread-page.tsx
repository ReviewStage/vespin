import {
  Button,
  Divider,
  Group,
  HStack,
  Image,
  Spacer,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  animation,
  background,
  buttonStyle,
  defaultScrollAnchorForRole,
  foregroundStyle,
  frame,
  id,
  lineLimit,
  monospacedDigit,
  onDisappear,
  onGeometryChange,
  onScrollPhaseChange,
  opacity,
  overlay,
  padding,
  scrollDismissesKeyboard,
  scrollPosition,
  scrollTargetLayout,
  strikethrough,
  useScrollGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { CHAT_PIECE, type ChatPiece, chatPieces } from "@repo/features/chat-picture-places";
import { SETTLED_DID, type SettledSaid } from "@repo/features/inbox-list-model";
import { CHAT_NEW_WORDS, repliesWords } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { MadeThing } from "@repo/features/message-made-model";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import { PENDING_WORD } from "@repo/features/pending-review";
import type { RecordingMark } from "@repo/features/recording-wire";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import { type WriteVia, writeViaWords } from "@repo/features/write-via";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useAccessibilitySize, useReduceMotion } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { BarContent } from "./bar-content.js";
import { agentTitleMark } from "./bar-title-model.js";
import { type ReactionPill, ReactionPills } from "./button.js";
import { Card } from "./card.js";
import { NewRule } from "./channel-row.js";
import {
  ASK_SEEN_REACH,
  DockLatestProvider,
  LATEST_REACH,
  useDockSent,
  useLandedBelow,
  useOfferAsk,
  useOfferLatest,
} from "./dock-latest.js";
import {
  EarlierRepliesRow,
  type FeedCardEarlier,
  hasEarlierReplies,
} from "./earlier-replies-row.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { FileChip } from "./file-chip.js";
import { font } from "./font.js";
import { useDockRoom } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import {
  type HeldAct,
  MessageSwiftMenu,
  MessageWashProvider,
  MessageWords,
  PictureOriginProvider,
  PictureSetProvider,
} from "./held-menu.js";
import { HostedCard, HostedRoom, HostedViews } from "./hosted-views.js";
import {
  MARKDOWN_LOOK,
  Markdown,
  type MarkdownVideo,
  type MarkdownWordPicture,
} from "./markdown.js";
import { AgentTile, Avatar, type Face } from "./marks.js";
import { MediaCaption } from "./media-caption.js";
import type { MediaSize } from "./media-frame.js";
import { mediaRuns } from "./media-run-model.js";
import { MessageMadeChips, type WorkspaceStepOf } from "./message-made-chips.js";
import { MESSAGE_SEAT } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { Picture } from "./picture.js";
import { PictureSet, type SetPicture } from "./picture-set.js";
import type { PictureRef } from "./picture-source.js";
import { ProblemLine } from "./problem-line.js";
import { PendingTag } from "./pull-request-page.js";
import { type MessageReminded, messageMarkDue, ReminderMark } from "./reminder-mark.js";
import { ReplayPrivate } from "./replay-private.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import {
  type BarFootItem,
  type BarMenu,
  BarMenuItem,
  barActItems,
  PathTitle,
} from "./split-view.js";
import { Text } from "./text.js";
import { newestRuns, newLineFrom, threadRuns } from "./thread-group-model.js";
import {
  fromEndOf,
  openedPin,
  pinnedToEnd,
  pinOnPhase,
  readerScrolls,
  sizeChangeAnchor,
  type ThreadPin,
  threadOpening,
} from "./thread-scroll-model.js";
import { useColors } from "./tokens/colors.js";
import {
  BAR_RADIUS,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS_OFF_GRID,
  READING_WIDTH,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";
import { UndeliveredMark } from "./undelivered-mark.js";
import type { UndeliveredLine } from "./undelivered-menu-model.js";
import { ViaMark } from "./via-mark.js";
import { standsAlone, Video } from "./video.js";
import { WaitingContent, waitingDim } from "./waiting-content.js";

const EDITED_WORDS = "edited";

const WRITER_HINT = "Opens their page";

const WRITER_ID = "thread-writer";

const WRITER_GAP = GLYPH_GAP.ROW;

const EVENT_TIME_GAP = "  ";

const FIRST_DRAWN = 10;

const RUN_GAP = SPACE.S2;

const WORDS_INSET = SPACE.S4 + MESSAGE_SEAT;

const DUE_WASH = {
  PAGE: { inset: 0, cornerRadius: RADIUS_OFF_GRID.BLOCK },
  CARD: { inset: SPACE.S2, cornerRadius: SPACE.S4 },
} as const;

type DueWash = (typeof DUE_WASH)[keyof typeof DUE_WASH];

const PAGE_GAP = SPACE_OFF_GRID.S7;

const THREAD_END = "thread-end";

const THREAD_REPLIES = "thread-replies";

const THREAD_MORE = "thread-more";

const THREAD_OLDER = "thread-older";

const THREAD_NEW = "thread-new";

const styles = StyleSheet.create({
  body: { gap: SPACE_OFF_GRID.S2_5 },
  placedBody: { gap: SPACE.S1 },
  captioned: { maxWidth: LAYOUT_SIZE.MEDIA.WIDTH, alignItems: "flex-start", gap: SPACE.S1 },
  excerpt: { paddingHorizontal: SPACE.S4 },
  answer: { gap: SPACE.S1 },
  stamp: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  stampRoom: { flexShrink: 1 },
  stampWords: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
  values: { gap: SPACE.S1 },
  value: { flexDirection: "row", alignItems: "baseline", gap: SPACE.S2 },
  stackedValue: { gap: SPACE_OFF_GRID.S0_5 },
  valueWords: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
});

function useFirstMeasureBound(inset = 0) {
  return { maxWidth: Math.min(useWindowDimensions().width, READING_WIDTH) - inset };
}

export const THREAD_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
} as const;

export type ThreadMedia =
  | {
      readonly kind: typeof THREAD_MEDIA.PICTURE;
      readonly key: string;
      readonly source: PictureRef | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly alt: string;
      readonly caption?: string | undefined;
      readonly at?: number | undefined;
      readonly size?: MediaSize | undefined;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.VIDEO;
      readonly key: string;
      readonly source: PictureRef | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly label: string;
      readonly marks?: readonly RecordingMark[] | undefined;
      readonly onOpenElsewhere?: (() => void) | undefined;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.AUDIO;
      readonly key: string;
      readonly source: string | null | undefined;
      readonly label: string;
      readonly onRetry: () => void;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.FILE;
      readonly key: string;
      readonly source: string | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly name: string;
      readonly mediaType: string;
      readonly size: string | undefined;
    };

type ThreadWriter = Face & {
  readonly agent: boolean;
  readonly via?: WriteVia | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly manager?: { readonly face: ManagerFaceValue; readonly working: boolean } | undefined;
};

type ThreadOpenWriter = ThreadWriter & {
  readonly onOpen?: (() => void) | undefined;
};

export type ThreadMessage = {
  readonly id: string;
  readonly writer: ThreadOpenWriter;
  readonly at: number;
  readonly words: string;
  readonly typed: boolean;
  readonly media: readonly ThreadMedia[];
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  readonly wordPicture?: ((name: string) => MarkdownWordPicture | undefined) | undefined;
  readonly pictureScope?: ((drawn: ReactNode) => ReactNode) | undefined;
  readonly quoteHolder?: LinkedMessageKey | undefined;
  readonly stamp?: { readonly words: string; readonly ahead: boolean } | undefined;
  readonly after?: readonly ThreadEvent[] | undefined;
  readonly answered?: ReactNode | undefined;
  readonly held?: ReactNode | undefined;
  readonly settled?: string | undefined;
  readonly settles?: SettledSaid | undefined;
  readonly values?: readonly { readonly label: string; readonly words: string }[] | undefined;
  readonly undelivered?: UndeliveredLine | undefined;
  readonly waiting?: boolean | undefined;
  readonly pending?: boolean | undefined;
  readonly reactions?: readonly ReactionPill[] | undefined;
  readonly edited?: boolean | undefined;
  readonly link?: string | undefined;
  readonly more?: readonly HeldAct[] | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly reminded?: MessageReminded | undefined;
  readonly made?: readonly MadeThing[] | undefined;
};

type ThreadOlderLine = {
  readonly words?: string | undefined;
  readonly failed: boolean;
  readonly from?: string | undefined;
  readonly onShown: () => void;
  readonly onRetry: () => void;
};

export type ThreadEvent = {
  readonly key: string;
  readonly who: ThreadOpenWriter;
  readonly did: string;
  readonly at: number | undefined;
  readonly reason?: string | undefined;
  readonly ask?: ReactNode | undefined;
};

type ThreadReplies = {
  readonly root: string;
  readonly count: number;
  readonly onPress?: (() => void) | undefined;
};

type ThreadPageProps = {
  readonly path: readonly string[];
  readonly status?: TaskStatus | undefined;
  readonly manager?: ManagerFaceValue | undefined;
  readonly pathActions?: BarMenu["actions"] | undefined;
  readonly pathInHead?: boolean | undefined;
  readonly title: string;
  readonly quoted?: boolean | undefined;
  readonly messages: readonly ThreadMessage[];
  readonly replies?: ThreadReplies | undefined;
  readonly opening?: readonly ThreadEvent[] | undefined;
  readonly repository?: string | null | undefined;
  readonly githubWords?: boolean | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly pictureSize?: ((written: string) => MediaSize | undefined) | undefined;
  readonly onRetryPicture?: ((written: string) => void) | undefined;
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  readonly workspaceStepOf?: WorkspaceStepOf | undefined;
  readonly standing?: string | undefined;
  readonly excerpt?: ReactNode | undefined;
  readonly older?: ThreadOlderLine | undefined;
  readonly more?: { readonly words: string; readonly onPress: () => void } | undefined;
  readonly gone?: string | undefined;
  readonly acts?: readonly BarFootItem[] | undefined;
  readonly menu?: BarMenu | undefined;
  readonly foot?: ReactNode | undefined;
  readonly asking?: ThreadAsking | undefined;
  readonly focusMessage?: string | undefined;
};

export type ThreadAsking = {
  readonly messageId: string;
  readonly head: { readonly glyph: Glyph; readonly words: string };
  readonly card: ReactNode;
};

const SCROLL_ANCHOR = { TOP: "top", CENTER: "center", BOTTOM: "bottom" } as const;

type ScrollAnchor = (typeof SCROLL_ANCHOR)[keyof typeof SCROLL_ANCHOR];

type ScrollAim = {
  readonly anchor: ScrollAnchor;
  readonly to: string | undefined;
  readonly serial: number;
};

const ASK_IN_THREAD_ID = "thread-ask";

type AskFrame = { readonly y: number; readonly height: number };

function ThreadRun({
  runId,
  onFrame,
  children,
}: {
  readonly runId: string;
  readonly onFrame: ((frame: AskFrame) => void) | undefined;
  readonly children: ReactNode;
}) {
  const modifiers = useMemo(
    () => (onFrame === undefined ? [id(runId)] : [id(runId), onGeometryChange(onFrame)]),
    [runId, onFrame],
  );

  return (
    <VStack alignment="leading" spacing={RUN_GAP} modifiers={modifiers}>
      {children}
    </VStack>
  );
}

function AskInThread({
  card,
  onFrame,
}: {
  readonly card: ReactNode;
  readonly onFrame: ((frame: AskFrame) => void) | undefined;
}) {
  const modifiers = useMemo(
    () => [
      padding({ leading: WORDS_INSET, trailing: SPACE.S4 }),
      id(ASK_IN_THREAD_ID),
      ...(onFrame === undefined ? [] : [onGeometryChange(onFrame)]),
    ],
    [onFrame],
  );

  return (
    <VStack alignment="leading" modifiers={modifiers}>
      <Card>{card}</Card>
    </VStack>
  );
}

function OlderLine({
  words,
  failed,
  onRetry,
  onStanding,
}: Pick<ThreadOlderLine, "failed" | "onRetry"> & {
  readonly words: string;
  readonly onStanding: (shown: boolean) => void;
}) {
  const colors = useColors();
  const { height: viewport } = useWindowDimensions();

  const modifiers = useMemo(
    () => [
      padding({ leading: WORDS_INSET, trailing: SPACE.S4 }),
      id(THREAD_OLDER),
      onGeometryChange(({ y, height }) => onStanding(y + height > 0 && y < viewport)),
      onDisappear(() => onStanding(false)),
    ],
    [onStanding, viewport],
  );

  return (
    <Group modifiers={modifiers}>
      {failed ? (
        <HStack spacing={SPACE_OFF_GRID.S2_5}>
          <ProblemLine text={words} />
          <Button onPress={onRetry} modifiers={[buttonStyle("plain")]}>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
                foregroundStyle(colors.TEXT),
              ]}
            >
              {TRY_AGAIN_WORDS}
            </Text>
          </Button>
          <Spacer />
        </HStack>
      ) : (
        <HStack>
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {words}
          </Text>
          <Spacer />
        </HStack>
      )}
    </Group>
  );
}

function ThreadHead({
  title,
  quoted = false,
  standing,
  gone,
  path,
}: Pick<ThreadPageProps, "title" | "quoted" | "standing" | "gone"> & {
  readonly path?: ReactNode | undefined;
}) {
  const colors = useColors();

  const look = quoted
    ? [font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT_MUTED), lineLimit(2)]
    : [
        font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
        foregroundStyle(colors.TEXT),
      ];

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[padding({ horizontal: SPACE.S4, top: SPACE.S1 })]}
    >
      {path}
      {gone === undefined ? null : (
        <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[accessibilityElement("combine")]}>
          <Image
            {...glyphImage(GLYPH.DELETE)}
            size={MARK_SIZE.INLINE_GLYPH}
            color={colors.TEXT_MUTED}
            modifiers={[accessibilityHidden()]}
          />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {gone}
          </Text>
          <Spacer />
        </HStack>
      )}
      <Text
        modifiers={[
          ...look,
          ...(gone === undefined ? [] : [strikethrough({ isActive: true, pattern: "solid" })]),
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        {title}
      </Text>
      {standing === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {standing}
        </Text>
      )}
    </VStack>
  );
}

function joinsStrip(media: ThreadMedia): boolean {
  return (
    media.kind === THREAD_MEDIA.PICTURE ||
    (media.kind === THREAD_MEDIA.VIDEO && !standsAlone(media.marks))
  );
}

function captionOf(media: ThreadMedia): string | undefined {
  return media.kind === THREAD_MEDIA.PICTURE && media.caption !== "" ? media.caption : undefined;
}

function placeOf(media: ThreadMedia): number | undefined {
  return media.kind === THREAD_MEDIA.PICTURE ? media.at : undefined;
}

function CaptionedMedia({ media }: { readonly media: ThreadMedia }) {
  return (
    <View style={styles.captioned}>
      <MediaView media={media} />
      <MediaCaption caption={captionOf(media)} />
    </View>
  );
}

function setPicture(media: ThreadMedia): readonly SetPicture[] {
  const { key, onRetry } = media;

  switch (media.kind) {
    case THREAD_MEDIA.PICTURE:
      return [{ key, source: media.source, alt: media.alt, caption: media.caption, onRetry }];
    case THREAD_MEDIA.VIDEO:
      return [
        {
          key,
          source: media.source,
          alt: media.label,
          video: { onOpenElsewhere: media.onOpenElsewhere },
          onRetry,
        },
      ];
    case THREAD_MEDIA.AUDIO:
    case THREAD_MEDIA.FILE:
      return [];
  }
}

function MediaView({ media }: { readonly media: ThreadMedia }) {
  switch (media.kind) {
    case THREAD_MEDIA.PICTURE:
      return (
        <Picture source={media.source} alt={media.alt} size={media.size} onRetry={media.onRetry} />
      );
    case THREAD_MEDIA.VIDEO:
      return (
        <Video
          source={media.source}
          label={media.label}
          caption={undefined}
          marks={media.marks}
          onOpenElsewhere={media.onOpenElsewhere}
          onRetry={media.onRetry}
        />
      );
    case THREAD_MEDIA.AUDIO:
      return <AudioClip source={media.source} label={media.label} onRetry={media.onRetry} />;
    case THREAD_MEDIA.FILE:
      return (
        <FileChip
          name={media.name}
          mediaType={media.mediaType}
          source={media.source}
          size={media.size}
          onRetry={media.onRetry}
        />
      );
  }
}

const STAMP_HEARD = { AHEAD: "Went ahead", HELD: "Held back" } as const;

function stampLook(stamp: NonNullable<ThreadMessage["stamp"]>) {
  return stamp.ahead
    ? { glyph: GLYPH.CHECK, heard: STAMP_HEARD.AHEAD }
    : { glyph: GLYPH.UNDO, heard: STAMP_HEARD.HELD };
}

function ReminderLine({ reminded }: { readonly reminded: MessageReminded }) {
  return (
    <HStack modifiers={[padding({ leading: WORDS_INSET, trailing: SPACE.S4 })]}>
      <ReminderMark at={reminded.at} look={reminded.look} onRemove={reminded.onRemove} />
      <Spacer />
    </HStack>
  );
}

function AnswerStamp({ stamp }: { readonly stamp: NonNullable<ThreadMessage["stamp"]> }) {
  const colors = useColors();
  const look = stampLook(stamp);

  return (
    <View style={styles.stamp}>
      <View accessible accessibilityLabel={look.heard}>
        <NativeGlyph
          glyph={look.glyph}
          size={MARK_SIZE.INLINE_GLYPH}
          color={stamp.ahead ? colors.COMPLETE : colors.TEXT_MUTED}
        />
      </View>
      <ReplayPrivate style={styles.stampRoom}>
        <NativeText style={[styles.stampWords, { color: colors.TEXT }]}>{stamp.words}</NativeText>
      </ReplayPrivate>
    </View>
  );
}

function WriterFace({ writer }: { readonly writer: ThreadWriter }) {
  return writer.agent ? (
    <AgentTile
      harness={writer.harness}
      face={writer.manager?.face}
      working={writer.manager?.working}
      size={MARK_SIZE.CHAT_FACE}
    />
  ) : (
    <Avatar name={writer.name} id={writer.id} picture={writer.picture} size={MARK_SIZE.CHAT_FACE} />
  );
}

export function WriterSeat({ writer }: { readonly writer: ThreadOpenWriter }) {
  const face = <WriterFace writer={writer} />;

  return writer.onOpen === undefined ? (
    <HStack modifiers={[accessibilityHidden()]}>{face}</HStack>
  ) : (
    <Button
      onPress={writer.onOpen}
      modifiers={[
        buttonStyle("plain"),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        accessibilityHidden(),
      ]}
    >
      {face}
    </Button>
  );
}

export function WriterHead({
  writer,
  settles,
  pending,
  time,
  timeHeard,
  identifier,
}: {
  readonly writer: ThreadOpenWriter;
  readonly settles?: SettledSaid | undefined;
  readonly pending?: boolean | undefined;
  readonly time: ReactNode;
  readonly timeHeard?: string | undefined;
  readonly identifier?: string | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();

  const named = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" }),
        foregroundStyle(colors.TEXT),
        lineLimit(large ? 3 : 1),
      ]}
    >
      {writer.name}
    </Text>
  );

  const via = writer.agent ? undefined : writer.via;

  const name =
    settles === undefined && via === undefined ? (
      named
    ) : (
      <HStack spacing={WRITER_GAP} alignment="firstTextBaseline">
        {named}
        {via === undefined ? null : <ViaMark via={via} />}
        {settles === undefined ? null : <SettledDid settles={settles} />}
      </HStack>
    );

  const pendingTag = pending === true ? <PendingTag /> : null;

  const nameLine = large ? (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
      {name}
      {pendingTag}
      {time}
    </VStack>
  ) : (
    <HStack spacing={WRITER_GAP} alignment="firstTextBaseline">
      {name}
      {pendingTag}
      {time}
    </HStack>
  );

  const writerWords = `${writer.name}${writeViaWords(via)}`;
  const heard = settles === undefined ? writerWords : `${writerWords} ${SETTLED_DID[settles]}`;
  const who = pending === true ? `${heard}, ${PENDING_WORD}` : heard;

  const writerHeard =
    timeHeard === undefined
      ? [accessibilityElement("combine"), accessibilityAddTraits(["isHeader"])]
      : [
          accessibilityElement("ignore"),
          accessibilityLabel(`${who}, ${timeHeard}`),
          accessibilityAddTraits(["isHeader"]),
        ];

  return (
    <HStack>
      {writer.onOpen === undefined ? (
        <HStack modifiers={writerHeard}>{nameLine}</HStack>
      ) : (
        <Button
          onPress={writer.onOpen}
          modifiers={[
            buttonStyle("plain"),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
            ...writerHeard,
            accessibilityHint(WRITER_HINT),
            ...(identifier === undefined ? [] : [accessibilityIdentifier(identifier)]),
          ]}
        >
          {nameLine}
        </Button>
      )}
      <Spacer />
    </HStack>
  );
}

function SettledDid({ settles }: { readonly settles: SettledSaid }) {
  const colors = useColors();

  return (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.WRITER }), foregroundStyle(colors.TEXT_MUTED)]}>
      {SETTLED_DID[settles]}
    </Text>
  );
}

function EventLine({ event }: { readonly event: ThreadEvent }) {
  const colors = useColors();
  const moment = Date.now();
  const when = event.at === undefined ? undefined : sinceText(event.at, moment);
  const heard = `${event.who.name} ${event.did}${event.at === undefined ? "" : `, ${sinceHeard(event.at, moment)}`}${event.reason === undefined ? "" : `. ${event.reason}`}`;

  const headline = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.WRITER }),
        foregroundStyle(colors.TEXT_MUTED),
        ...(event.ask === undefined && event.who.onOpen === undefined
          ? []
          : [accessibilityElement("ignore"), accessibilityLabel(heard)]),
      ]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {event.who.name}
      </Text>
      {` ${event.did}`}
      {when === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME }),
            monospacedDigit(),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {`${EVENT_TIME_GAP}${when}`}
        </Text>
      )}
    </Text>
  );

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[
        padding({ horizontal: SPACE.S4 }),
        ...(event.ask === undefined && event.who.onOpen === undefined
          ? [accessibilityElement("ignore"), accessibilityLabel(heard)]
          : []),
      ]}
    >
      <HStack spacing={GLYPH_GAP.MESSAGE} alignment="top">
        <WriterSeat writer={event.who} />
        <VStack
          alignment="leading"
          spacing={SPACE.S1}
          modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
        >
          {event.who.onOpen === undefined ? (
            headline
          ) : (
            <Button
              onPress={event.who.onOpen}
              modifiers={[
                buttonStyle("plain"),
                SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
                accessibilityHint(WRITER_HINT),
              ]}
            >
              {headline}
            </Button>
          )}
          {event.reason === undefined ? null : (
            <Text modifiers={[font({ textStyle: TYPE_ROLE.WRITER }), foregroundStyle(colors.TEXT)]}>
              {event.reason}
            </Text>
          )}
          <HostedCard>{event.ask}</HostedCard>
        </VStack>
      </HStack>
    </VStack>
  );
}

function RepliesRule({
  count,
  onPress,
}: {
  readonly count: number;
  readonly onPress?: (() => void) | undefined;
}) {
  const colors = useColors();
  const words = repliesWords(count);

  const hairline = (
    <VStack>
      <Divider modifiers={[overlay({ color: colors.CHIP_EDGE })]} />
    </VStack>
  );

  const label = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
        foregroundStyle(onPress === undefined ? colors.TEXT_MUTED : colors.TEXT),
      ]}
    >
      {words}
    </Text>
  );

  if (onPress !== undefined) {
    return (
      <HStack spacing={SPACE_OFF_GRID.S2_5} modifiers={[padding({ horizontal: SPACE.S4 })]}>
        {hairline}
        <Button
          onPress={onPress}
          modifiers={[
            buttonStyle("plain"),
            accessibilityAddTraits(["isLink"]),
            accessibilityLabel(words),
            id(THREAD_REPLIES),
          ]}
        >
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {label}
            <Image
              {...glyphImage(GLYPH.DISCLOSURE)}
              size={MARK_SIZE.SMALL_GLYPH}
              color={colors.TEXT_MUTED}
              modifiers={[accessibilityHidden(true)]}
            />
          </HStack>
        </Button>
        {hairline}
      </HStack>
    );
  }

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        padding({ horizontal: SPACE.S4 }),
        accessibilityElement("ignore"),
        accessibilityLabel(words),
        id(THREAD_REPLIES),
      ]}
    >
      {hairline}
      {label}
      {hairline}
    </HStack>
  );
}

function AnswerValues({ values }: { readonly values: NonNullable<ThreadMessage["values"]> }) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <ReplayPrivate style={styles.values}>
      {values.map(({ label, words }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${words}`}
          style={stacked ? styles.stackedValue : styles.value}
        >
          <NativeText style={[styles.valueWords, { color: colors.TEXT_MUTED }]}>{label}</NativeText>
          <NativeText style={[styles.valueWords, { color: colors.TEXT_BODY }]}>{words}</NativeText>
        </View>
      ))}
    </ReplayPrivate>
  );
}

function ownScope(drawn: ReactNode): ReactNode {
  return drawn;
}

export type MessageParts = Pick<
  ThreadMessage,
  | "stamp"
  | "answered"
  | "values"
  | "words"
  | "typed"
  | "media"
  | "wordPictures"
  | "wordPicture"
  | "pictureScope"
  | "quoteHolder"
>;

type AnswerParts = Pick<MessageParts, "stamp" | "answered" | "values">;

export function MessageAnswer({ message }: { readonly message: AnswerParts }) {
  const { stamp, answered, values } = message;

  if (stamp === undefined && answered === undefined && values === undefined) return null;

  return (
    <View style={styles.answer}>
      {stamp === undefined ? null : <AnswerStamp stamp={stamp} />}
      {answered}
      {values === undefined ? null : <AnswerValues values={values} />}
    </View>
  );
}

export function HostedMessageAnswer({
  message,
  waiting,
}: {
  readonly message: AnswerParts;
  readonly waiting?: boolean | undefined;
}) {
  const { stamp, answered, values } = message;

  if (stamp === undefined && answered === undefined && values === undefined) return null;

  return (
    <HostedCard>
      <View style={waitingDim(waiting)}>
        <MessageAnswer message={message} />
      </View>
    </HostedCard>
  );
}

export function MessageBody({
  message,
  drawing,
  width,
  style,
  placed = false,
}: {
  readonly message: Pick<
    MessageParts,
    "words" | "typed" | "media" | "wordPictures" | "wordPicture" | "pictureScope" | "quoteHolder"
  >;
  readonly drawing: ThreadDrawing;
  readonly width?: number | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly placed?: boolean | undefined;
}) {
  const scoped = message.pictureScope ?? ownScope;

  const pieces: readonly ChatPiece<ThreadMedia>[] = placed
    ? chatPieces(message.words, message.media, placeOf)
    : [
        { kind: CHAT_PIECE.PICTURES, pictures: message.media },
        { kind: CHAT_PIECE.WORDS, text: message.words },
      ];

  const drawRun = (run: readonly ThreadMedia[]) => {
    const [first] = run;

    if (first === undefined) return null;

    if (run.length > 1) return <PictureSet key={first.key} pictures={run.flatMap(setPicture)} />;

    return placed && captionOf(first) !== undefined ? (
      <CaptionedMedia key={first.key} media={first} />
    ) : (
      <MediaView key={first.key} media={first} />
    );
  };

  const drawWords = (text: string, index: number) =>
    text.trim() === "" ? null : (
      <MessageWords key={index} look={MARKDOWN_LOOK.CONVERSATION}>
        <Markdown
          look={MARKDOWN_LOOK.CONVERSATION}
          words={text}
          quoteLines
          linkCards
          quoteHolder={message.quoteHolder}
          repository={drawing.repository}
          githubWords={drawing.githubWords}
          onOpenLink={drawing.onOpenLink}
          typed={message.typed}
          pictureSource={drawing.pictureSource}
          pictureSize={drawing.pictureSize}
          onRetryPicture={drawing.onRetryPicture}
          videoAt={drawing.videoAt}
          wordPictures={message.wordPictures}
          wordPicture={message.wordPicture}
          width={width}
        />
      </MessageWords>
    );

  return scoped(
    <View style={[styles.body, placed && styles.placedBody, style]}>
      {pieces.map((piece, index) =>
        piece.kind === CHAT_PIECE.WORDS
          ? drawWords(piece.text, index)
          : mediaRuns(piece.pictures, joinsStrip).map(drawRun),
      )}
    </View>,
  );
}

export function HeldAsk({ card, waiting }: { readonly card: ReactNode; readonly waiting: string }) {
  const colors = useColors();

  return (
    <View style={styles.answer}>
      {card}
      <ReplayPrivate>
        <NativeText style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
          {waiting}
        </NativeText>
      </ReplayPrivate>
    </View>
  );
}

export type ThreadDrawing = Pick<
  ThreadPageProps,
  | "repository"
  | "githubWords"
  | "onOpenLink"
  | "pictureSource"
  | "pictureSize"
  | "onRetryPicture"
  | "videoAt"
  | "workspaceStepOf"
>;

function MessageView({
  message,
  head,
  dueWash,
  repository,
  githubWords,
  onOpenLink,
  pictureSource,
  pictureSize,
  onRetryPicture,
  videoAt,
  workspaceStepOf,
}: ThreadDrawing & {
  readonly message: ThreadMessage;
  readonly head: boolean;
  readonly dueWash: DueWash;
}) {
  const colors = useColors();
  const room = useFirstMeasureBound(WORDS_INSET + SPACE.S4).maxWidth;
  const { writer } = message;
  const moment = Date.now();
  const waiting = message.undelivered === undefined && message.waiting;

  const time = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME }),
        monospacedDigit(),
        foregroundStyle(colors.TEXT_MUTED),
      ]}
    >
      {sinceText(message.at, moment)}
    </Text>
  );

  const seat = <WriterSeat writer={writer} />;

  const writerHead = (
    <WriterHead
      writer={writer}
      settles={message.settles}
      pending={message.pending}
      time={time}
      timeHeard={sinceHeard(message.at, moment)}
      identifier={WRITER_ID}
    />
  );

  const due = messageMarkDue(message.reminded);

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[
        ...(head
          ? []
          : [
              accessibilityElement("contain"),
              accessibilityLabel(`${writer.name}, ${sinceHeard(message.at, moment)}`),
            ]),
        ...(due
          ? [
              padding({ vertical: SPACE.S1, horizontal: -dueWash.inset }),
              background(
                colors.ATTENTION_TINT,
                SwiftModifiers.shapes.roundedRectangle({ cornerRadius: dueWash.cornerRadius }),
              ),
              padding({ horizontal: dueWash.inset }),
            ]
          : []),
      ]}
    >
      {message.reminded === undefined ? null : <ReminderLine reminded={message.reminded} />}
      <HStack
        alignment="top"
        spacing={GLYPH_GAP.MESSAGE}
        modifiers={[padding({ leading: head ? SPACE.S4 : WORDS_INSET, trailing: SPACE.S4 })]}
      >
        {head ? seat : null}
        <HostedRoom width={room}>
          <MessageWashProvider color={due ? colors.ATTENTION_TINT : undefined}>
            <MessageSwiftMenu
              words={message.words}
              at={message.at}
              link={message.link}
              more={message.more}
              groups={message.menu}
              undelivered={message.undelivered}
            >
              <VStack
                alignment="leading"
                spacing={SPACE.S1}
                modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
              >
                {head ? writerHead : null}
                <HostedMessageAnswer message={message} waiting={waiting} />
                <HostedViews matchContents={{ vertical: true }}>
                  <PictureOriginProvider
                    origin={{
                      by: writer.name,
                      at: message.at,
                      mark: writer.agent
                        ? agentTitleMark({
                            face: writer.manager?.face,
                            harness: writer.harness,
                            working: writer.manager?.working ?? false,
                            fallbackAgent: true,
                          })
                        : undefined,
                    }}
                  >
                    <WaitingContent waiting={waiting}>
                      <MessageBody
                        message={message}
                        drawing={{
                          repository,
                          githubWords,
                          onOpenLink,
                          pictureSource,
                          pictureSize,
                          onRetryPicture,
                          videoAt,
                        }}
                      />
                    </WaitingContent>
                  </PictureOriginProvider>
                </HostedViews>
                <HostedCard>{message.held}</HostedCard>
                {message.settled === undefined ? null : (
                  <HostedCard>
                    <AnswerStamp stamp={{ words: message.settled, ahead: true }} />
                  </HostedCard>
                )}
                {message.undelivered === undefined ? null : (
                  <HStack>
                    <UndeliveredMark line={message.undelivered} />
                    <Spacer />
                  </HStack>
                )}
                {message.reactions === undefined || message.reactions.length === 0 ? null : (
                  <HStack>
                    <ReactionPills pills={message.reactions} />
                    <Spacer />
                  </HStack>
                )}
                {message.edited === true ? (
                  <Text
                    modifiers={[
                      font({ textStyle: TYPE_ROLE.TIME }),
                      foregroundStyle(colors.TEXT_MUTED),
                    ]}
                  >
                    {EDITED_WORDS}
                  </Text>
                ) : null}
                {message.made === undefined ||
                message.made.length === 0 ||
                workspaceStepOf === undefined ? null : (
                  <HostedViews matchContents={{ vertical: true }}>
                    <MessageMadeChips
                      made={message.made}
                      stepOf={workspaceStepOf}
                      onOpenLink={onOpenLink}
                    />
                  </HostedViews>
                )}
              </VStack>
            </MessageSwiftMenu>
          </MessageWashProvider>
        </HostedRoom>
      </HStack>
    </VStack>
  );
}

function NewLine() {
  const bound = useFirstMeasureBound(SPACE.S8);

  return (
    <HStack modifiers={[padding({ horizontal: SPACE.S4 }), id(THREAD_NEW)]}>
      <HostedViews matchContents={{ vertical: true }}>
        <View style={bound}>
          <NewRule words={CHAT_NEW_WORDS} />
        </View>
      </HostedViews>
    </HStack>
  );
}

function ThreadRunViews({
  runs,
  drawing,
  dueWash,
  asking,
  replies,
  older,
  root,
  newFrom,
  onAskRun,
  onAskFrame,
  onOlderStanding,
}: {
  readonly runs: readonly (readonly ThreadMessage[])[];
  readonly drawing: ThreadDrawing;
  readonly dueWash: DueWash;
  readonly asking: ThreadAsking | undefined;
  readonly replies: ThreadPageProps["replies"];
  readonly older: ThreadOlderLine | undefined;
  readonly root: string | undefined;
  readonly newFrom: string | undefined;
  readonly onAskRun: ((frame: AskFrame) => void) | undefined;
  readonly onAskFrame: ((frame: AskFrame) => void) | undefined;
  readonly onOlderStanding: (shown: boolean) => void;
}) {
  return runs.map((run) => {
    const first = run[0];

    if (first === undefined) return null;
    const asks = asking !== undefined && asking.messageId === first.id;

    return (
      <Fragment key={first.id}>
        {first.id === newFrom ? <NewLine /> : null}
        <ThreadRun runId={first.id} onFrame={asks ? onAskRun : undefined}>
          {run.map((message, index) => (
            <VStack key={message.id} alignment="leading" spacing={SPACE.S4}>
              <MessageView message={message} head={index === 0} dueWash={dueWash} {...drawing} />
              {(message.after ?? []).map((event) => (
                <EventLine key={event.key} event={event} />
              ))}
            </VStack>
          ))}
        </ThreadRun>
        {asks ? <AskInThread card={asking.card} onFrame={onAskFrame} /> : null}
        {replies !== undefined && replies.count > 0 && first.id === replies.root ? (
          <RepliesRule count={replies.count} onPress={replies.onPress} />
        ) : null}
        {older?.words !== undefined && first.id === root ? (
          <OlderLine
            words={older.words}
            failed={older.failed}
            onRetry={older.onRetry}
            onStanding={onOlderStanding}
          />
        ) : null}
      </Fragment>
    );
  });
}

function ThreadPageBody(props: ThreadPageProps) {
  const {
    path,
    status,
    manager,
    pathActions,
    pathInHead = false,
    title,
    quoted,
    messages,
    replies,
    opening,
    excerpt,
    older,
    more,
    acts = [],
    menu,
    foot,
    standing,
    gone,
    asking,
    focusMessage,
    ...drawing
  } = props;

  const colors = useColors();

  const footRoom = useDockRoom();
  const endRoom = Math.max(0, SPACE.S5 + footRoom - PAGE_GAP);
  const reduceMotion = useReduceMotion();
  const bound = useFirstMeasureBound();

  const root = replies?.root ?? (older === undefined ? undefined : messages[0]?.id);
  const leads = older?.from;
  const askingId = asking?.messageId;

  const runLeads = useMemo(
    () => [
      ...(leads === undefined ? [] : [leads]),
      ...(focusMessage === undefined ? [] : [focusMessage]),
    ],
    [leads, focusMessage],
  );

  const runs = useMemo(
    () => threadRuns(messages, root, runLeads, askingId),
    [messages, root, runLeads, askingId],
  );

  const [olderSeen, showOlder] = useState(false);
  const olderShown = olderSeen && older?.words !== undefined;
  const onOlderShown = older?.onShown;

  useEffect(() => {
    if (olderShown) onOlderShown?.();
  });

  const [restedAway, setRestedAway] = useState(false);
  const [openedAway, setOpenedAway] = useState(false);
  const [readerScrolled, setReaderScrolled] = useState(false);
  const [opened] = useState(() => threadOpening(messages, focusMessage));
  const opensOn = opened.at;
  const away = opensOn === undefined || readerScrolled ? restedAway : openedAway;
  const position = useNativeState<string | null>(null);
  const keys = useMemo(() => messages.map((message) => message.id), [messages]);
  const landed = useLandedBelow(keys, away);

  const [followsSent, setFollowsSent] = useState(false);
  const [pin, setPin] = useState<ThreadPin>(opened.pin);

  const [placed, setPlaced] = useState(opensOn === undefined);

  const measureOpening = useScrollGeometryChange(
    opensOn === undefined
      ? undefined
      : (at) => {
          if (!placed && at.containerHeight > 0 && at.contentHeight > 0) position.value = opensOn;

          if (readerScrolled) return;
          setOpenedAway(fromEndOf(at) > LATEST_REACH);
          setRestedAway(fromEndOf(at) > LATEST_REACH);
        },
  );

  const onPosition = useCallback(
    (id: string | null) => {
      if (id !== null && (id === opensOn || id === focusMessage)) setPlaced(true);
    },
    [opensOn, focusMessage],
  );

  const settled = useMemo(
    () =>
      onScrollPhaseChange((phase, at) => {
        const fromEnd = fromEndOf(at);

        if (readerScrolls(phase)) {
          setReaderScrolled(true);
          setFollowsSent(false);
        }

        setPin((was) => pinOnPhase(was, phase, fromEnd));

        if (phase !== "idle") return;
        setRestedAway(fromEnd > LATEST_REACH);
      }),
    [],
  );

  const [aim, setAim] = useState<ScrollAim>({
    anchor: opened.anchor,
    to: undefined,
    serial: 0,
  });

  useEffect(() => {
    const to = aim.to;

    if (to === undefined) return;

    const frame = requestAnimationFrame(() => {
      position.value = to;
    });

    return () => cancelAnimationFrame(frame);
  }, [aim, position]);

  const aimedAway = aim.anchor !== SCROLL_ANCHOR.BOTTOM;

  const jumpToLatest = useCallback(() => {
    setRestedAway(false);
    setOpenedAway(false);
    setPin(pinnedToEnd());

    if (!aimedAway) {
      position.value = THREAD_END;

      return;
    }

    setAim((was) => ({ anchor: SCROLL_ANCHOR.BOTTOM, to: THREAD_END, serial: was.serial + 1 }));
  }, [position, aimedAway]);

  const [askShown, setAskShown] = useState(true);
  const { height: windowHeight } = useWindowDimensions();
  const askRunHeight = useRef(0);
  const askHeight = useRef(0);

  const measureAskRun = useCallback((frame: AskFrame) => {
    askRunHeight.current = frame.height;
  }, []);

  const askFramed = useCallback(
    (frame: AskFrame) => {
      askHeight.current = frame.height;
      setAskShown(
        frame.y + frame.height > ASK_SEEN_REACH &&
          frame.y < windowHeight - footRoom - ASK_SEEN_REACH,
      );
    },
    [windowHeight, footRoom],
  );

  const offerAsk = useOfferAsk();
  const askGlyph = asking?.head.glyph;
  const askWords = asking?.head.words;

  useEffect(() => {
    const unseen = askingId !== undefined && !askShown;

    if (offerAsk === undefined || !unseen || askGlyph === undefined || askWords === undefined)
      return;

    offerAsk({
      glyph: askGlyph,
      words: askWords,
      onPress: () => {
        const fits =
          askRunHeight.current + PAGE_GAP + askHeight.current <
          windowHeight - footRoom - ASK_SEEN_REACH;

        setFollowsSent(false);
        setPin(openedPin(false));
        setAim((was) =>
          fits
            ? { anchor: SCROLL_ANCHOR.TOP, to: askingId, serial: was.serial + 1 }
            : { anchor: SCROLL_ANCHOR.CENTER, to: ASK_IN_THREAD_ID, serial: was.serial + 1 },
        );
      },
    });

    return () => offerAsk(undefined);
  }, [offerAsk, askingId, askGlyph, askWords, askShown, windowHeight, footRoom]);

  useEffect(() => {
    if (askingId === undefined) setAskShown(true);
  }, [askingId]);

  const sent = useDockSent();
  const sentBefore = useRef(sent);

  useEffect(() => {
    if (sentBefore.current === sent) return;
    sentBefore.current = sent;
    setFollowsSent(true);
    jumpToLatest();
  }, [sent, jumpToLatest]);

  const newest = messages.at(-1);
  const newestId = newest?.id;
  const newestUndelivered = newest?.undelivered !== undefined;

  useEffect(() => {
    if (!followsSent) return;
    position.value = null;

    const frame = requestAnimationFrame(() => {
      position.value = THREAD_END;
    });

    return () => cancelAnimationFrame(frame);
  }, [followsSent, messages.length, newestId, newestUndelivered, position]);

  const offerLatest = useOfferLatest();

  useEffect(() => {
    if (offerLatest === undefined || !away) return;
    offerLatest({ onPress: jumpToLatest, count: landed });

    return () => offerLatest(undefined);
  }, [offerLatest, away, jumpToLatest, landed]);

  const shown = useDeferredValue(
    runs,
    opensOn === undefined ? newestRuns(runs, FIRST_DRAWN) : runs,
  );

  const focusedRef = useRef(opensOn);

  useEffect(() => {
    if (focusMessage === undefined || focusedRef.current === focusMessage) return;

    if (!shown.some((run) => run[0]?.id === focusMessage)) return;
    focusedRef.current = focusMessage;
    setReaderScrolled(false);
    setFollowsSent(false);
    setPin(openedPin(false));
    setAim((was) => ({
      anchor: SCROLL_ANCHOR.TOP,
      to: focusMessage,
      serial: was.serial + 1,
    }));
  }, [focusMessage, shown]);

  const pathTitle = (
    <PathTitle
      path={path}
      status={status}
      manager={manager}
      actions={pathActions}
      wrap={pathInHead}
    />
  );

  return (
    <PictureSetProvider>
      <Toolbar>
        <VStack spacing={0}>
          <Scroll
            bar={SCROLL_BAR.FOLLOWS}
            modifiers={[
              scrollDismissesKeyboard("interactively"),
              defaultScrollAnchorForRole(opened.anchor, "initialOffset"),
              defaultScrollAnchorForRole(sizeChangeAnchor(pin, olderShown), "sizeChanges"),
              defaultScrollAnchorForRole("top", "alignment"),
              scrollPosition(position, { anchor: aim.anchor, onChange: onPosition }),
              settled,
              ...(measureOpening === null ? [] : [measureOpening]),
            ]}
          >
            <VStack
              alignment="leading"
              spacing={PAGE_GAP}
              modifiers={[
                scrollTargetLayout(),
                frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
                frame({ maxWidth: Number.POSITIVE_INFINITY }),
                ...(opensOn === undefined ? [] : [opacity(placed ? 1 : 0)]),
                ...(reduceMotion ? [] : [animation(Animation.default, messages.length)]),
              ]}
            >
              <ThreadHead
                title={title}
                quoted={quoted}
                standing={standing}
                gone={gone}
                path={pathInHead ? pathTitle : undefined}
              />
              {excerpt === undefined ? null : (
                <HostedViews matchContents={{ vertical: true }}>
                  <View style={[styles.excerpt, bound]}>{excerpt}</View>
                </HostedViews>
              )}
              {(opening ?? []).map((event) => (
                <EventLine key={event.key} event={event} />
              ))}
              <ThreadRunViews
                runs={shown}
                drawing={drawing}
                dueWash={DUE_WASH.PAGE}
                asking={asking}
                replies={replies}
                older={older}
                root={root}
                newFrom={undefined}
                onAskRun={measureAskRun}
                onAskFrame={askFramed}
                onOlderStanding={showOlder}
              />
              {more === undefined ? null : (
                <HStack
                  modifiers={[
                    padding({ leading: WORDS_INSET, trailing: SPACE.S4 }),
                    id(THREAD_MORE),
                  ]}
                >
                  <Button
                    onPress={more.onPress}
                    modifiers={[buttonStyle("plain"), accessibilityAddTraits(["isLink"])]}
                  >
                    <Text
                      modifiers={[
                        font({ textStyle: TYPE_ROLE.TIME }),
                        foregroundStyle(colors.TEXT_MUTED),
                      ]}
                    >
                      {more.words}
                    </Text>
                  </Button>
                  <Spacer />
                </HStack>
              )}
              <Spacer modifiers={[frame({ height: endRoom }), id(THREAD_END)]} />
            </VStack>
          </Scroll>
          {foot}
        </VStack>
        <BarContent>
          {pathInHead ? null : <ToolbarItem placement="principal">{pathTitle}</ToolbarItem>}
          {barActItems(acts)}
          {menu === undefined ? null : (
            <ToolbarItem placement="topBarTrailing">
              <BarMenuItem menu={menu} />
            </ToolbarItem>
          )}
        </BarContent>
      </Toolbar>
    </PictureSetProvider>
  );
}

export function ThreadPage(props: ThreadPageProps) {
  if (props.foot === undefined) return <ThreadPageBody {...props} />;

  return (
    <DockLatestProvider>
      <ThreadPageBody {...props} />
    </DockLatestProvider>
  );
}

type CatchUpCardProps = ThreadDrawing & {
  readonly title?: string | undefined;
  readonly opening?: readonly ThreadEvent[] | undefined;
  readonly messages: readonly ThreadMessage[];
  readonly replies?: Pick<ThreadReplies, "root"> | undefined;
  readonly earlier?: FeedCardEarlier | undefined;
  readonly newFrom?: string | undefined;
  readonly older?: ThreadOlderLine | undefined;
  readonly asking?: ThreadAsking | undefined;
  readonly at?: string | undefined;
  readonly onAt?: ((at: string | undefined) => void) | undefined;
  readonly foot?: ReactNode | undefined;
};

function openingHeld(
  opening: string | undefined,
  { newFrom, root }: { readonly newFrom: string | undefined; readonly root: string | undefined },
) {
  if (opening === undefined || opening === THREAD_NEW) return newFrom;

  return opening === THREAD_OLDER ? root : opening;
}

export function CatchUpCard(props: CatchUpCardProps) {
  const {
    title,
    opening: openingEvents,
    messages,
    replies,
    earlier,
    newFrom,
    older,
    asking,
    at,
    onAt,
    foot,
    ...drawing
  } = props;

  const reduceMotion = useReduceMotion();
  const behindFoot = foot === undefined ? 0 : BAR_RADIUS;

  const root = replies?.root ?? (older === undefined ? undefined : messages[0]?.id);
  const olderFrom = older?.from;
  const askingId = asking?.messageId;
  const dividedFrom = newLineFrom(messages, newFrom, older?.words !== undefined);
  const [opensAtNew, setOpensAtNew] = useState(newFrom !== undefined);

  const [opening, setOpening] = useState(
    () => at ?? (dividedFrom === undefined ? undefined : THREAD_NEW),
  );

  const [openedFrom, setOpenedFrom] = useState<string | undefined>(undefined);

  if (!opensAtNew && newFrom !== undefined) {
    setOpensAtNew(true);

    if (opening === undefined && openedFrom === undefined) setOpening(newFrom);
  }

  const showsEarlier = useRef(false);
  const lastEarlier = messages[messages.findIndex(({ id }) => id === openedFrom) - 1]?.id;
  const position = useNativeState<string | null>(null);

  const runs = useMemo(
    () =>
      threadRuns(
        messages,
        root,
        [olderFrom, newFrom, opening, lastEarlier, openedFrom].filter((lead) => lead !== undefined),
        askingId,
      ),
    [messages, root, olderFrom, newFrom, opening, lastEarlier, openedFrom, askingId],
  );

  const shown = useDeferredValue(
    runs,
    newestRuns(runs, FIRST_DRAWN, openingHeld(opening, { newFrom, root })),
  );

  const [olderSeen, showOlder] = useState(false);
  const olderShown = olderSeen && older?.words !== undefined;
  const onOlderShown = older?.onShown;

  useEffect(() => {
    if (olderShown) onOlderShown?.();
  }, [olderShown, onOlderShown]);

  useEffect(() => {
    if (opening === undefined) return;

    const frame = requestAnimationFrame(() => {
      position.value = opening;
    });

    return () => cancelAnimationFrame(frame);
  }, [opening, position]);

  useLayoutEffect(() => {
    if (!showsEarlier.current || lastEarlier === undefined) return;

    if (!shown.some((run) => run[0]?.id === lastEarlier)) return;
    showsEarlier.current = false;
    position.value = lastEarlier;
  }, [shown, lastEarlier, position]);

  const reported = useMemo(
    () =>
      scrollPosition(position, {
        anchor: SCROLL_ANCHOR.TOP,
        onChange: (leading) => onAt?.(leading ?? undefined),
      }),
    [position, onAt],
  );

  return (
    <PictureSetProvider>
      <VStack spacing={0}>
        <Scroll
          bar={SCROLL_BAR.APART}
          modifiers={[
            scrollDismissesKeyboard("interactively"),
            defaultScrollAnchorForRole(
              opening === undefined && !opensAtNew ? "bottom" : "top",
              "initialOffset",
            ),
            defaultScrollAnchorForRole("bottom", "sizeChanges"),
            defaultScrollAnchorForRole("top", "alignment"),
            reported,
            padding({ bottom: -behindFoot }),
          ]}
        >
          <VStack
            alignment="leading"
            spacing={PAGE_GAP}
            modifiers={[
              padding({ top: SPACE.S2 }),
              scrollTargetLayout(),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
              ...(reduceMotion ? [] : [animation(Animation.default, messages.length)]),
            ]}
          >
            {title === undefined ? null : <ThreadHead title={title} />}
            {(openingEvents ?? []).map((event) => (
              <EventLine key={event.key} event={event} />
            ))}
            {hasEarlierReplies(earlier) ? (
              <HStack modifiers={[padding({ horizontal: SPACE.S4 })]}>
                <EarlierRepliesRow
                  earlier={{
                    ...earlier,
                    onOpen: () => {
                      showsEarlier.current = true;
                      setOpenedFrom(messages[0]?.id);
                      earlier.onOpen();
                    },
                  }}
                />
              </HStack>
            ) : null}
            <ThreadRunViews
              runs={shown}
              drawing={drawing}
              dueWash={DUE_WASH.CARD}
              asking={undefined}
              replies={undefined}
              older={older}
              root={root}
              newFrom={dividedFrom}
              onAskRun={undefined}
              onAskFrame={undefined}
              onOlderStanding={showOlder}
            />
            {asking === undefined ? null : <AskInThread card={asking.card} onFrame={undefined} />}
            <Spacer modifiers={[frame({ height: SPACE.S4 + behindFoot }), id(THREAD_END)]} />
          </VStack>
        </Scroll>
        {foot}
      </VStack>
    </PictureSetProvider>
  );
}
