import { CHAT_PIECE, type ChatPiece, chatPieces } from "@repo/features/chat-picture-places";
import type { SettledSaid } from "@repo/features/inbox-list-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { MadeThing } from "@repo/features/message-made-model";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import type { RecordingMark } from "@repo/features/recording-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import type { WriteVia } from "@repo/features/write-via";
import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { agentTitleMark } from "./bar-title-model.js";
import type { ReactionPill } from "./button.js";
import { FileChip } from "./file-chip.js";
import { GLYPH } from "./glyph.js";
import {
  type HeldAct,
  MessageMenu,
  MessageRowBar,
  MessageWords,
  type PictureOrigin,
  PictureOriginProvider,
} from "./held-menu.js";
import {
  MARKDOWN_LOOK,
  Markdown,
  type MarkdownVideo,
  type MarkdownWordPicture,
} from "./markdown.js";
import { markdownMedia } from "./markdown-media-model.js";
import type { Face } from "./marks.js";
import { MediaCaption } from "./media-caption.js";
import type { MediaSize } from "./media-frame.js";
import { mediaRuns } from "./media-run-model.js";
import { MessageMadeChips, type WorkspaceStepOf } from "./message-made-chips.js";
import { AgentFace, MessageRow, NativeAvatar, SenderPress } from "./message-row.js";
import { useAgeWhile } from "./minute.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeWorkingFace } from "./native-marks.js";
import { NativePendingTag, NativeRowTime } from "./native-row-marks.js";
import { NativeText } from "./native-text.js";
import { Picture } from "./picture.js";
import { MESSAGE_BLEED, PictureSet, type SetPicture, type StripBleed } from "./picture-set.js";
import type { PictureRef } from "./picture-source.js";
import { OwnPresses, Press } from "./press.js";
import { ReactionPillChips } from "./reaction-chips.js";
import { useRecycledRowState } from "./recycled-row.js";
import type { MessageReminded } from "./reminder-mark.js";
import { ReplayPrivate } from "./replay-private.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { messageHeadHeard } from "./thread-items-model.js";
import { type RowMedia, VIEWED_KIND } from "./thread-media-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { NativeUndeliveredMark } from "./undelivered-mark.js";
import type { UndeliveredLine } from "./undelivered-menu-model.js";
import { standsAlone, Video } from "./video.js";

const EDITED_WORDS = "edited";

const WRITER_HINT = "Opens their page";

const WRITER_ID = "thread-writer";

const styles = StyleSheet.create({
  body: { gap: SPACE_OFF_GRID.S2_5 },
  placedBody: { gap: SPACE.S1 },
  captioned: { maxWidth: LAYOUT_SIZE.MEDIA.WIDTH, alignItems: "flex-start", gap: SPACE.S1 },
  answer: { gap: SPACE.S1 },
  stamp: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  stampRoom: { flexShrink: 1 },
  stampWords: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
  values: { gap: SPACE.S1 },
  value: { flexDirection: "row", alignItems: "baseline", gap: SPACE.S2 },
  stackedValue: { gap: SPACE_OFF_GRID.S0_5 },
  valueWords: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
  said: { gap: SPACE.S1 },
  edited: { fontSize: ROLE_SIZE.TIME },
  undelivered: { alignSelf: "flex-start" },
  event: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.MESSAGE },
  eventBody: { flex: 1, minWidth: 0, gap: SPACE.S1 },
  eventLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: GLYPH_GAP.ROW,
  },
  eventWords: { flexShrink: 1, fontSize: ROLE_SIZE.WRITER },
  eventName: { fontWeight: "700" },
});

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
  readonly answeredMedia?: readonly RowMedia[] | undefined;
  readonly held?: ReactNode | undefined;
  readonly foot?: ReactNode | undefined;
  readonly heldMedia?: readonly RowMedia[] | undefined;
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

export type ThreadEvent = {
  readonly key: string;
  readonly who: ThreadOpenWriter;
  readonly did: string;
  readonly at: number | undefined;
  readonly reason?: string | undefined;
  readonly ask?: ReactNode | undefined;
};

export type ThreadDrawing = {
  readonly repository?: string | null | undefined;
  readonly githubWords?: boolean | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly pictureSize?: ((written: string) => MediaSize | undefined) | undefined;
  readonly onRetryPicture?: ((written: string) => void) | undefined;
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  readonly workspaceStepOf?: WorkspaceStepOf | undefined;
};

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
  | "answeredMedia"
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

export function MessageBody({
  message,
  drawing,
  width,
  bleed,
  style,
  placed = false,
}: {
  readonly message: Pick<
    MessageParts,
    "words" | "typed" | "media" | "wordPictures" | "wordPicture" | "pictureScope" | "quoteHolder"
  >;
  readonly drawing: ThreadDrawing;
  readonly width?: number | undefined;
  readonly bleed: StripBleed;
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

    if (run.length > 1)
      return <PictureSet key={first.key} bleed={bleed} pictures={run.flatMap(setPicture)} />;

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
          stripBleed={bleed}
        />
      </MessageWords>
    );

  return scoped(
    <ReplayPrivate style={[styles.body, placed && styles.placedBody, style]}>
      {pieces.map((piece, index) =>
        piece.kind === CHAT_PIECE.WORDS
          ? drawWords(piece.text, index)
          : mediaRuns(piece.pictures, joinsStrip).map(drawRun),
      )}
    </ReplayPrivate>,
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

export function WriterFace({ writer }: { readonly writer: ThreadWriter }) {
  const size = MARK_SIZE.CHAT_FACE;

  if (writer.manager !== undefined)
    return (
      <NativeWorkingFace face={writer.manager.face} working={writer.manager.working} size={size} />
    );

  return writer.agent ? (
    <AgentFace harness={writer.harness} size={size} />
  ) : (
    <NativeAvatar name={writer.name} id={writer.id} picture={writer.picture} size={size} />
  );
}

export function messageOrigin({ writer, at }: Pick<ThreadMessage, "writer" | "at">): PictureOrigin {
  return {
    by: writer.name,
    at,
    mark: writer.agent
      ? agentTitleMark({
          face: writer.manager?.face,
          harness: writer.harness,
          working: writer.manager?.working ?? false,
          fallbackAgent: true,
        })
      : undefined,
  };
}

function carriedMedia(media: ThreadMedia): readonly RowMedia[] {
  switch (media.kind) {
    case THREAD_MEDIA.PICTURE: {
      const { source, alt, caption } = media;

      return [{ kind: VIEWED_KIND.PICTURE, source, name: alt, caption }];
    }

    case THREAD_MEDIA.VIDEO:
      return [{ kind: VIEWED_KIND.VIDEO, source: media.source, name: media.label }];
    case THREAD_MEDIA.AUDIO:
    case THREAD_MEDIA.FILE:
      return [];
  }
}

export function messageMedia(
  message: Pick<
    ThreadMessage,
    "answeredMedia" | "heldMedia" | "media" | "words" | "typed" | "wordPictures" | "wordPicture"
  >,
  drawing: Pick<ThreadDrawing, "repository" | "githubWords" | "pictureSource" | "videoAt">,
): readonly RowMedia[] {
  return [
    ...(message.answeredMedia ?? []),
    ...message.media.flatMap(carriedMedia),
    ...markdownMedia(
      message.words,
      {
        repository: drawing.repository ?? null,
        typed: message.typed,
        quoteLines: true,
        githubWords: drawing.githubWords,
        pictures: message.wordPictures,
      },
      {
        pictureSource: drawing.pictureSource,
        videoAt: drawing.videoAt,
        wordPicture: message.wordPicture,
      },
    ),
    ...(message.heldMedia ?? []),
  ];
}

export function ThreadMessageRow({
  message,
  opens,
  width,
  drawing,
}: {
  readonly message: ThreadMessage;
  readonly opens: boolean;
  readonly width: number;
  readonly drawing: ThreadDrawing;
}) {
  const colors = useColors();
  useAgeWhile(message.at, true);
  const { writer, undelivered, made = [], reactions = [] } = message;
  const { workspaceStepOf } = drawing;
  const [selecting, setSelecting] = useRecycledRowState(false);

  return (
    <MessageRowBar
      words={message.words}
      at={message.at}
      link={message.link}
      more={message.more ?? []}
      groups={message.menu ?? []}
      undelivered={undelivered}
      selecting={selecting}
      onSelectText={() => setSelecting(true)}
    >
      <MessageRow
        name={writer.name}
        heard={messageHeadHeard(message, Date.now())}
        face={<WriterFace writer={writer} />}
        opens={opens}
        gap={0}
        stamp={sinceText(message.at, Date.now())}
        mark={message.pending === true ? <NativePendingTag /> : undefined}
        via={writer.agent ? undefined : writer.via}
        settled={message.settles}
        waiting={undelivered === undefined ? message.waiting : undefined}
        reminded={message.reminded}
        onOpenSender={writer.onOpen}
        senderTestId={WRITER_ID}
      >
        <MessageMenu
          words={message.words}
          at={message.at}
          link={message.link}
          more={message.more}
          groups={message.menu}
          width={width}
          undelivered={undelivered}
          piece={{ on: selecting, set: setSelecting }}
          foot={
            undelivered === undefined ? undefined : (
              <View style={styles.undelivered}>
                <NativeUndeliveredMark line={undelivered} />
              </View>
            )
          }
        >
          <View style={styles.said}>
            <MessageAnswer message={message} />
            <PictureOriginProvider origin={messageOrigin(message)}>
              <MessageBody
                message={message}
                drawing={drawing}
                width={width}
                bleed={MESSAGE_BLEED}
              />
            </PictureOriginProvider>
            {message.held === undefined ? null : <OwnPresses>{message.held}</OwnPresses>}
            {message.settled === undefined ? null : (
              <AnswerStamp stamp={{ words: message.settled, ahead: true }} />
            )}
            {message.edited === true ? (
              <NativeText style={[styles.edited, { color: colors.TEXT_MUTED }]}>
                {EDITED_WORDS}
              </NativeText>
            ) : null}
            {message.foot === undefined ? null : <OwnPresses>{message.foot}</OwnPresses>}
          </View>
        </MessageMenu>
        <ReactionPillChips pills={reactions} />
        {made.length === 0 || workspaceStepOf === undefined ? null : (
          <OwnPresses>
            <ReplayPrivate>
              <MessageMadeChips
                made={made}
                stepOf={workspaceStepOf}
                onOpenLink={drawing.onOpenLink}
              />
            </ReplayPrivate>
          </OwnPresses>
        )}
      </MessageRow>
    </MessageRowBar>
  );
}

export function ThreadEventRow({ event }: { readonly event: ThreadEvent }) {
  const colors = useColors();
  const { who, did, at, reason } = event;
  const when = at === undefined ? "" : `, ${sinceHeard(at, Date.now())}`;
  const heard = `${who.name} ${did}${when}${reason === undefined ? "" : `. ${reason}`}`;
  const face = <WriterFace writer={who} />;

  const line = (
    <ReplayPrivate style={styles.eventLine}>
      <NativeText style={[styles.eventWords, { color: colors.TEXT_MUTED }]}>
        <NativeText style={[styles.eventName, { color: colors.TEXT }]}>{who.name}</NativeText>
        {` ${did}`}
      </NativeText>
      {at === undefined ? null : <NativeRowTime at={at} />}
    </ReplayPrivate>
  );

  return (
    <View style={styles.event}>
      <SenderPress name={who.name} onOpen={who.onOpen} heard={false}>
        {face}
      </SenderPress>
      <View style={styles.eventBody}>
        {who.onOpen === undefined ? (
          <View accessible accessibilityLabel={heard}>
            {line}
          </View>
        ) : (
          <Press
            onPress={who.onOpen}
            accessibilityRole="button"
            accessibilityLabel={heard}
            accessibilityHint={WRITER_HINT}
          >
            {line}
          </Press>
        )}
        {reason === undefined ? null : (
          <ReplayPrivate>
            <NativeText style={[styles.eventWords, { color: colors.TEXT }]}>{reason}</NativeText>
          </ReplayPrivate>
        )}
        {event.ask}
      </View>
    </View>
  );
}
