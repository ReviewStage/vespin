import { CUT_PART_WORDS, THOUGHT_LINE } from "@repo/features/agent-parts";
import { AGENT_TODO_STATUS, type AgentTodoStatus } from "@repo/features/agent-wire";
import { PRODUCT_SCROLL_LIST } from "@repo/features/analytics";
import { CHAT_PIECE } from "@repo/features/chat-picture-places";
import { CHAT_SIDE } from "@repo/features/chat-place";
import type { EmojiToneOf } from "@repo/features/emoji-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import {
  CHAT_EDIT_WORDS,
  chatReactionCard,
  chatReactionEmoji,
  chatReactionWords,
} from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { MadeThing } from "@repo/features/message-made-model";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { type MessageReactionShown, reactionCountOf } from "@repo/features/message-reactions";
import { persistentStatusWords } from "@repo/features/model-effort";
import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { workingTime } from "@repo/features/time-format";
import type { SentWords, SetupResult } from "@repo/features/tool-call-model";
import { BRIEF_LABEL } from "@repo/features/transcript-copy";
import { CALL_KIND, CALL_WORDS, type CallKind } from "@repo/features/turn-rows";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { Predicate, Struct } from "effect";
import { SymbolView } from "expo-symbols";
import {
  createContext,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityActionEvent,
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  type HostInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Text as RawText,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilitySize, useReduceMotion, useScaledSize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { agentTitleMark } from "./bar-title-model.js";
import { BUTTON_LOOK } from "./button.js";
import { CallMarkRule } from "./call-mark.js";
import { useCardStyle } from "./card.js";
import { DayRule, NewRule, SlackThreadMark, ThreadReplies, ThreadRule } from "./channel-row.js";
import { RedWordsBacking, useOverChatBackground } from "./chat-background.js";
import { BUBBLE_PADDING, BUBBLE_SHARE, Bubble, BubbleHead, chatRunOf } from "./chat-bubble.js";
import { chatMessageMenu } from "./chat-message-menu-model.js";
import { ChatReactionPickSheet } from "./chat-reaction-offers.js";
import { chatReactionGroups } from "./chat-reaction-offers-model.js";
import { ChipMarkView, MarkImage } from "./chip-mark.js";
import { CHIP_MARK } from "./chip-mark-model.js";
import { useChipMark } from "./chip-marks-held.js";
import {
  ASK_SEEN_REACH,
  LATEST_REACH,
  useLandedBelow,
  useOfferAsk,
  useOfferLatest,
} from "./dock-latest.js";
import { useEmojiTones } from "./emoji-tones.js";
import { EmptyState, type EmptyStateProps, TRY_AGAIN_WORDS } from "./empty-state.js";
import { FileChip } from "./file-chip.js";
import { GitHubLineCard } from "./github-line-card.js";
import { useDockKeyboard, useDockRoom, useDockRoomKnown } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { type HeldCall, HeldCallBody } from "./held-call.js";
import {
  CardMenu,
  CardMessageActs,
  CopyWordsBar,
  type HeldAct,
  HeldLeadProvider,
  HeldMenu,
  MessageMenu,
  MessageRowBar,
  type PictureOrigin,
  PictureOriginProvider,
  ThreadPicturesProvider,
  TurnActs,
  useCopyWords,
  useMessageGround,
  usePictureOrigin,
} from "./held-menu.js";
import { InlineHost } from "./inline-host.js";
import { INTEGRATION_MARK_ASSET, INTEGRATION_MARK_TEMPLATE } from "./integration-marks.js";
import { useKept } from "./kept.js";
import { KeyboardDockScroll } from "./keyboard-dock.js";
import { ROW_ACTION_TONE } from "./list-row.js";
import { ManagerChatIntro } from "./manager-chat-intro.js";
import {
  MARKDOWN_LOOK,
  Markdown,
  type MarkdownWordPicture,
  QUOTE_INSET,
  Quote,
} from "./markdown.js";
import { markdownMedia } from "./markdown-media-model.js";
import { MediaCaption } from "./media-caption.js";
import { MEDIA_BOUNDS } from "./media-frame.js";
import { mediaRuns } from "./media-run-model.js";
import { MessageMadeChips, type WorkspaceStepOf } from "./message-made-chips.js";
import {
  AgentFace,
  AppFace,
  MESSAGE_SEAT,
  type MessageFaces,
  MessageRow,
  messageGap,
  SenderFace,
  SenderPress,
} from "./message-row.js";
import { MessageWords } from "./message-words.js";
import { NativeButton } from "./native-button.js";
import { NativeWorkingFace, NativeWorkingMark } from "./native-marks.js";
import { NativeText as Text, useTextRamp } from "./native-text.js";
import { Picture } from "./picture.js";
import { MESSAGE_BLEED, PictureSet, type StripBleed } from "./picture-set.js";
import { LoaderImage, PICTURE_FIT, type PictureRef, usePictureRef } from "./picture-source.js";
import { usePlaceholderDrawn } from "./placeholder-scope.js";
import { OwnPresses, Press } from "./press.js";
import { type PullRequestAct, PullRequestCard } from "./pull-request-card.js";
import { ReactionChips } from "./reaction-chips.js";
import { ReactionSheet, type ReactionSheetLook } from "./reaction-sheet.js";
import { readingSides } from "./reading-width.js";
import { RecycledRow, useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import type { MessageReminded } from "./reminder-mark.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { scrollBegan } from "./scroll-watch.js";
import { chatAnswerParts, type OptionMediaDoors, optionMedia } from "./settled-ask.js";
import { useStackSideInset } from "./stack-side-inset.js";
import {
  type ListedPicture,
  listedPictures,
  type RowMedia,
  VIEWED_KIND,
} from "./thread-media-model.js";
import { MessageAnswer, MessageBody, type MessageParts, messageMedia } from "./thread-message.js";
import { useTickingNow } from "./ticking-now.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { MONOSPACE_FONT, ROLE_SIZE } from "./tokens/type.js";
import { Lifted, type Lifts, useArrivals } from "./transcript-arrivals.js";
import { transcriptItemType } from "./transcript-item-type-model.js";
import { CALL_SYMBOL } from "./transcript-look.js";
import {
  CALL_STANDING,
  CARD_LEAD,
  type SaidAgent as CalledAgent,
  type CallStanding,
  type CardLead,
  type ChatInboxReply,
  type ChatSender,
  type EndPress,
  type GapCursor,
  itemKey,
  type OriginPart,
  type PersistentWorking,
  RULE_LOOK,
  type SaidCard,
  type SaidFile,
  type SaidHead,
  type SaidPicture,
  SHOWN_MEDIA,
  type ShownMedia,
  type SlackMark,
  saidByManager,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
} from "./transcript-model.js";
import { NoticeRow, type UsageLimitReset } from "./transcript-notice.js";
import { scrolledFromEnd, useTranscriptScroll } from "./transcript-scroll.js";
import { ANCHOR_REACH, rowInView, SCROLL_EVENT } from "./transcript-scroll-model.js";
import { TurnEndLine } from "./turn-end-line.js";
import { NativeUndeliveredMark } from "./undelivered-mark.js";
import type { UndeliveredLine } from "./undelivered-menu-model.js";
import { standsAlone, Video } from "./video.js";
import { WaitingContent } from "./waiting-content.js";

const SENT_BY_YOU = "You";

const DEPTH_INSET = SPACE_OFF_GRID.S4_5;

const DOCK_HOLDS_END = { disabled: true } as const;

const HOLDING_PLACE = { disabled: false } as const;

const OPEN_PAST_NEWEST = Number.MAX_SAFE_INTEGER;

const SIDE_EDGES = ["left", "right"] as const;
const NO_EDGES = [] as const;

const LIST_HOLDS = { ROWS: "rows", EMPTY: "empty" } as const;

const CALL_STANDING_HEARD = {
  [CALL_STANDING.RUNNING]: "Working",
  [CALL_STANDING.FAILED]: "Failed",
  [CALL_STANDING.DONE]: "Done",
} as const satisfies Record<CallStanding, string>;

const ENDED_HEARD = "Ended";

const HELD_HEARD = "Waiting for your answer";

const COLLAPSED_HEARD = "Collapsed";

const CALL_HINT = "Shows or hides the call's input and output";
const SENT_HINT = "Shows or hides what it sent";
const OPENS_AGENT_HINT = "Opens the agent";
const FOLD_HINT = "Shows or hides the steps it holds";
const THOUGHT_HINT = "Shows or hides the whole thought";

const CARRY_ON_HINT = "Shows or hides what the agent was sent";

const WORKER_HINT = {
  OPENS: "Opens the subagent",
  FOLDS: "Shows or hides the subagent's task and answer",
} as const;

const LINE_REACH = { top: SPACE.S2, bottom: SPACE.S2 } as const;

const PAGE_WORD = "Page";

const REVIEW_WORD = "Review";

const PULL_REQUEST_MENU_WORDS = {
  COPY_GITHUB_LINK: "Copy GitHub link",
  OPEN_ON_GITHUB: "Open on GitHub",
} as const;

const OLDER_REACH = 400;

const OLDER_WORDS = {
  FAILED: "Couldn't load earlier messages.",
  RETRY: TRY_AGAIN_WORDS,
} as const;

const GAP_WORDS = {
  WAITING: "Earlier messages",
  READING: "Loading earlier messages",
  HINT: "Reads the messages between these",
} as const;

const BODY_STEP = SPACE.S6;

const CONTENT_EDGE = SPACE.S3;

const CARD_GAP = SPACE_OFF_GRID.S7;

const styles = StyleSheet.create({
  chatWorking: { flexDirection: "row", alignItems: "center", paddingVertical: SPACE_OFF_GRID.S2_5 },
  chatWorkingSeat: {
    width: MESSAGE_SEAT,
    paddingRight: GLYPH_GAP.MESSAGE,
    alignItems: "center",
  },
  chatWorkingHead: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.S2 },
  list: { flex: 1 },
  unplaced: { opacity: 0 },
  content: { paddingVertical: CONTENT_EDGE },
  emptyContent: { flexGrow: 1 },
  emptyHost: { flex: 1 },
  landed: {
    position: "absolute",
    left: SPACE.S4,
    right: SPACE.S4,
    margin: -SPACE.S2,
    borderRadius: RADIUS.L,
  },
  row: { paddingHorizontal: SPACE.S4, paddingVertical: SPACE.S1 },
  message: { paddingHorizontal: SPACE.S4 },
  cardRow: { gap: SPACE_OFF_GRID.S1_5, paddingTop: CARD_GAP },
  cardContent: { gap: SPACE_OFF_GRID.S1_5 },
  undelivered: { alignSelf: "flex-start", paddingTop: SPACE.S1 },
  atEnd: { alignSelf: "flex-end" },
  bubbleRow: { gap: SPACE.S1 },
  bubbleCarried: { alignSelf: "stretch", gap: SPACE.S1 },
  turnActs: { alignSelf: "flex-start", marginStart: -SPACE_OFF_GRID.S3_5 },
  footLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  originBody: { alignSelf: "stretch", gap: SPACE.S1 },
  openingHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S2,
    padding: CARD_SIZE.PADDING,
  },
  openingWords: {
    gap: CARD_SIZE.GAP,
    paddingHorizontal: CARD_SIZE.PADDING,
    paddingBottom: CARD_SIZE.PADDING,
  },
  callLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S2,
    minHeight: LAYOUT_SIZE.CARD_LINE,
  },
  callWords: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.S1, minWidth: 0 },
  wrapped: { flexWrap: "wrap" },
  failure: { flexDirection: "row", alignItems: "flex-start", gap: SPACE_OFF_GRID.S1_5 },
  todos: { gap: SPACE.S1 },
  todo: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.S2 },
  todoMark: { alignItems: "center", justifyContent: "center" },
  lineHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.S1 },
  headChip: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  carryOnWords: { marginLeft: BODY_STEP, paddingTop: SPACE.S1 },
  chip: {
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.S,
    paddingHorizontal: SPACE.S1,
  },
  given: { marginLeft: BODY_STEP },
  body: {
    marginLeft: BODY_STEP,
    gap: SPACE_OFF_GRID.S1_5,
    paddingTop: SPACE.S1,
  },
  block: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    overflow: "hidden",
  },
  blockTitle: { paddingHorizontal: SPACE_OFF_GRID.S2_5, paddingTop: SPACE_OFF_GRID.S1_5 },
  blockText: { padding: SPACE_OFF_GRID.S2_5, paddingTop: SPACE.S1 },
  media: { gap: SPACE_OFF_GRID.S2_5 },
  shown: { maxWidth: MEDIA_BOUNDS.WIDTH, alignItems: "flex-start", gap: SPACE.S1 },
  page: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S3,
  },
  headLine: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S1_5 },
  older: { alignItems: "center", gap: SPACE.S2, paddingVertical: SPACE_OFF_GRID.S2_5 },
});

function newestOwnLine(items: readonly TranscriptItem[]): string | undefined {
  return items.findLast((item) => item.kind === TRANSCRIPT_ITEM.SAID && !item.received)?.place.row;
}

function useOwnSend(
  items: readonly TranscriptItem[],
  sending: ReadonlySet<string> | undefined,
  onSent: () => void,
): void {
  const newest = newestOwnLine(items);
  const going = newest !== undefined && (sending === undefined || sending.has(newest));
  const seen = useRef(new Set(newest === undefined ? [] : [newest]));
  const told = useRef(onSent);
  useEffect(() => {
    told.current = onSent;
  }, [onSent]);

  useEffect(() => {
    const sent = going && newest !== undefined && !seen.current.has(newest);

    if (newest !== undefined) seen.current.add(newest);

    if (sent) told.current();
  }, [newest, going]);
}

type InsetResult = { readonly paddingLeft: number; readonly paddingRight?: number };

function inset(depth: number): InsetResult {
  return { paddingLeft: SPACE.S4 + depth * DEPTH_INSET };
}

function rowWidth(column: number, depth = 0): number {
  return column - SPACE.S8 - depth * DEPTH_INSET;
}

function chatWorkShift(item: TranscriptItem, drawing: RowDrawing): number {
  return item.place.work !== undefined && drawing.channel !== undefined
    ? MESSAGE_SEAT - DEPTH_INSET
    : 0;
}

function cardInset(item: TranscriptItem, drawing: RowDrawing): number {
  if (drawing.channel !== undefined && item.depth === 0) return SPACE.S4 + MESSAGE_SEAT;

  return inset(item.depth).paddingLeft + chatWorkShift(item, drawing);
}

function rowInset(item: TranscriptItem, drawing: RowDrawing): InsetResult {
  return { paddingLeft: inset(item.depth).paddingLeft + chatWorkShift(item, drawing) };
}

function rowWidthOf(item: TranscriptItem, drawing: RowDrawing): number {
  return rowWidth(drawing.column, item.depth) - chatWorkShift(item, drawing);
}

function rowBleed({ paddingLeft }: InsetResult): StripBleed {
  return { start: paddingLeft, end: SPACE.S4 };
}

function reactionGroups(
  item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>,
  drawing: RowDrawing,
  tones: EmojiToneOf,
): readonly LongPressGroup[] {
  const { reactions } = item;
  const react = drawing.onReact;
  const pick = drawing.onPickReaction;

  if (reactions === undefined || react === undefined || pick === undefined) return [];

  return chatReactionGroups({ messageId: item.place.row, reactions }, react, tones, pick);
}

function ChatReactionChips({
  item,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;
  readonly drawing: RowDrawing;
}) {
  const reactions = item.reactions ?? [];
  const react = drawing.onReact;

  if (react === undefined || reactions.length === 0) return null;

  return (
    <ReactionChips
      reactions={reactions.map((reaction) => ({
        key: reaction.kind,
        emoji: chatReactionEmoji(reaction),
        count: reaction.count,
        label: chatReactionWords(reaction),
        reacted: reaction.reacted,
      }))}
      onHold={(kind) => {
        const reaction = reactions.find((each) => each.kind === kind);

        if (reaction === undefined) return;
        drawing.onHoldReaction?.(chatReactionCard(reaction));
      }}
      onPress={(kind) => {
        const reaction = reactions.find((each) => each.kind === kind);

        if (reaction === undefined) return;
        react({
          messageId: item.place.row,
          kind,
          reacted: !reaction.reacted,
          emoji: reaction.emoji,
        });
      }}
    />
  );
}

function GivenReactions({
  given,
  drawing,
}: {
  readonly given: readonly MessageReactionShown[] | undefined;
  readonly drawing: RowDrawing;
}) {
  if (given === undefined) return null;

  const show = (kind: string) => {
    const reaction = given.find((each) => each.kind === kind);

    if (reaction === undefined) return;
    drawing.onHoldReaction?.({
      ...chatReactionCard(reactionCountOf(reaction)),
      reactors: reaction.reactors,
    });
  };

  return (
    <ReactionChips
      reactions={given.map((reaction) => {
        const counted = reactionCountOf(reaction);

        return {
          key: reaction.kind,
          emoji: chatReactionEmoji(counted),
          count: counted.count,
          label: chatReactionWords(counted),
          reacted: false,
        };
      })}
      onHold={show}
      onPress={show}
    />
  );
}

function InboxReplyBody({
  reply,
  at,
  width,
  more,
  groups,
  drawing,
}: {
  readonly reply: MessageParts;
  readonly at: number | undefined;
  readonly width: number;
  readonly more: readonly HeldAct[];
  readonly groups: readonly LongPressGroup[];
  readonly drawing: RowDrawing;
}) {
  return (
    <>
      <MessageAnswer message={reply} />
      <MessageMenu words={reply.words} at={at} link={undefined} more={more} groups={groups} rowBar>
        <MessageBody
          message={reply}
          drawing={{
            repository: drawing.repository,
            onOpenLink: drawing.onOpenLink,
          }}
          width={width}
          bleed={MESSAGE_BLEED}
        />
      </MessageMenu>
    </>
  );
}

function joinsStrip(shown: ShownMedia): boolean {
  return (
    shown.kind === SHOWN_MEDIA.PICTURE ||
    (shown.kind === SHOWN_MEDIA.VIDEO && !standsAlone(shown.marks))
  );
}

function ShownRun({
  media,
  bleed,
  drawing,
}: {
  readonly bleed: StripBleed;
  readonly media: readonly ShownMedia[];
  readonly drawing: RowDrawing;
}) {
  return mediaRuns(media, joinsStrip).map((run, index) => {
    const [first] = run;

    if (first === undefined) return null;
    const key = first.id ?? index;

    if (run.length > 1) {
      return (
        <PictureSet
          key={key}
          bleed={bleed}
          pictures={run.map((shown, at) => ({
            key: shown.id ?? String(at),
            source: shownSource(drawing, shown),
            alt: shown.label,
            caption: shown.caption,
            video:
              shown.kind === SHOWN_MEDIA.VIDEO
                ? { onOpenElsewhere: drawing.onOpenElsewhere }
                : undefined,
            onRetry: shownRetry(drawing, shown),
          }))}
        />
      );
    }

    return (
      <View key={key} style={styles.shown}>
        <ShownMediaView
          shown={first}
          source={shownSource(drawing, first)}
          onOpenElsewhere={drawing.onOpenElsewhere}
          onRetry={shownRetry(drawing, first)}
        />
        <MediaCaption caption={first.caption} />
      </View>
    );
  });
}

function slackMarkOf(slack: SlackMark | undefined, drawing: RowDrawing) {
  if (slack === undefined) return undefined;

  const { address } = slack;

  return (
    <SlackThreadMark
      onOpen={address === undefined ? undefined : () => drawing.onOpenLink(address)}
    />
  );
}

function channelOrigin(
  item: Pick<Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>, "at">,
  sender: ChatSender,
  faces: MessageFaces,
): PictureOrigin {
  return {
    by: sender.name,
    at: item.at,
    mark:
      sender.manager && faces.manager !== undefined
        ? agentTitleMark({ face: faces.manager, working: false })
        : undefined,
  };
}

function ChannelSaid({
  item,
  sender,
  faces,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;
  readonly sender: ChatSender;
  readonly faces: MessageFaces;
  readonly drawing: RowDrawing;
}) {
  const width = rowWidth(drawing.column) - MESSAGE_SEAT;
  const open = drawing.onOpenChatThread;
  const thread = open === undefined ? undefined : item.thread;
  const words = item.drawn ?? item.words;
  const wordless = words.trim() === "";
  const inboxReply = item.inbox === undefined ? undefined : drawing.inboxReply?.(item.inbox);
  const chatAsk = item.inbox === undefined ? drawing.chatAsk?.(item.place.row) : undefined;
  const asked = item.inbox === undefined ? drawing.chatAskWaiting?.(item.place.row) : undefined;
  const ground = useMessageGround();
  const undelivered = drawing.undelivered?.(item.place.row);
  const waiting = undelivered === undefined && drawing.waiting?.(item.place.row);
  const undeliveredUnder = <UndeliveredUnder line={undelivered} />;
  const wordsShown = !wordless && inboxReply === undefined;
  const { tones } = useEmojiTones();
  const link = item.quiet === true ? undefined : drawing.messageLink?.(item.place.row);
  const placed = item.placed ?? [{ kind: CHAT_PIECE.WORDS, text: words }];

  const menu = chatMessageMenu({
    reply: thread === undefined || open === undefined ? undefined : () => open(thread.root),
    work: workDoor(item, drawing),
    acts: drawing.messageMore?.(item),
    reactions: reactionGroups(item, drawing, tones),
    later: drawing.messageGroups?.(item),
  });

  const reacting = menu.groups;
  const threadAct = menu.lead;

  const origin = channelOrigin(item, sender, faces);
  const opens = !item.joinsAbove;

  const message = (
    <MessageRow
      name={sender.name}
      face={<SenderFace sender={sender} faces={faces} size={MARK_SIZE.CHAT_FACE} />}
      settled={item.settled}
      waiting={waiting}
      address={sender.address}
      opens={opens}
      gap={0}
      stamp={item.stamp}
      mark={slackMarkOf(item.slack, drawing)}
      via={item.via}
      onOpenLink={drawing.onOpenLink}
      reminded={drawing.messageReminded?.(item)}
    >
      {item.answer === undefined ||
      (item.answer.stamp === undefined && item.answer.ask === undefined)
        ? null
        : (() => {
            const itemId = item.answer.ask?.itemId;
            const media = itemId === undefined ? undefined : drawing.chatAskMedia?.(itemId);

            const answered = (
              <MessageAnswer
                message={chatAnswerParts(
                  item.answer,
                  { repository: drawing.repository, openLink: drawing.onOpenLink },
                  media?.doors,
                )}
              />
            );

            return media?.scope === undefined ? answered : media.scope(answered);
          })()}
      <HeldLeadProvider acts={threadAct} groups={reacting}>
        <PictureOriginProvider origin={origin}>
          {item.shown === undefined ? null : (
            <ShownRun media={item.shown} bleed={MESSAGE_BLEED} drawing={drawing} />
          )}
          <PictureSet
            atEnd={false}
            bleed={MESSAGE_BLEED}
            pictures={(item.pictures ?? []).map((picture) => ({
              key: picture.key,
              source: picture.url ?? saidSource(drawing, picture.pictureId),
              alt: picture.name,
              size: picture.size,
              onRetry:
                picture.pictureId === undefined ? undefined : retryOf(drawing, picture.pictureId),
            }))}
          />
        </PictureOriginProvider>
        {(item.files ?? []).map((file) => (
          <FileChip
            key={file.key}
            atEnd={false}
            held={file.base64 !== undefined}
            name={file.name}
            mediaType={file.mediaType}
            source={sentFileSource(drawing, item.place.row, file)}
            size={file.size}
            onRetry={sentFileRetry(drawing, item.place.row, file)}
          />
        ))}
      </HeldLeadProvider>
      {inboxReply === undefined ? null : (
        <InboxReplyBody
          reply={inboxReply}
          at={item.at}
          width={width}
          more={drawing.messageMore?.(item) ?? []}
          groups={reacting}
          drawing={drawing}
        />
      )}
      {!wordsShown
        ? null
        : placed.map((piece, index, pieces) => {
            const lastWords = pieces
              .slice(index + 1)
              .every((each) => each.kind !== CHAT_PIECE.WORDS);

            return piece.kind === CHAT_PIECE.PICTURES ? (
              <HeldLeadProvider key={index} acts={threadAct} groups={reacting}>
                <PictureOriginProvider origin={origin}>
                  <ShownRun media={piece.pictures} bleed={MESSAGE_BLEED} drawing={drawing} />
                </PictureOriginProvider>
              </HeldLeadProvider>
            ) : (
              <MessageMenu
                key={index}
                words={item.words}
                at={item.at}
                link={link}
                more={menu.more}
                groups={reacting}
                undelivered={undelivered}
                foot={lastWords ? undeliveredUnder : undefined}
                hugs={width}
                rowBar
              >
                <View>
                  <MessageWords words={piece.text}>
                    <HeldLeadProvider acts={threadAct} groups={reacting}>
                      <PictureOriginProvider origin={origin}>
                        <Markdown
                          words={piece.text}
                          look={MARKDOWN_LOOK.CONVERSATION}
                          typed
                          hugged
                          linkCards
                          quoteHolder={quoteHolderOf(drawing, item.place.row)}
                          repository={drawing.repository}
                          onOpenLink={drawing.onOpenLink}
                          width={width}
                          stripBleed={MESSAGE_BLEED}
                          wordPictures={item.wordPictures}
                          wordPicture={(name) =>
                            wordPictureOf(drawing, item.wordPictures?.get(name))
                          }
                          after={lastWords ? editedAfter(item, sender.name, drawing) : undefined}
                        />
                      </PictureOriginProvider>
                    </HeldLeadProvider>
                  </MessageWords>
                </View>
              </MessageMenu>
            );
          })}
      {chatAsk === undefined || chatAsk === null ? null : <OwnPresses>{chatAsk}</OwnPresses>}
      <ChatReactionChips item={item} drawing={drawing} />
      {drawing.messageMade === undefined || drawing.workspaceStepOf === undefined ? null : (
        <OwnPresses>
          <MessageMadeChips
            made={drawing.messageMade(item.place.row)}
            stepOf={drawing.workspaceStepOf}
            onOpenLink={drawing.onOpenLink}
          />
        </OwnPresses>
      )}
      {thread === undefined || open === undefined ? null : (
        <ThreadReplies
          thread={thread}
          faces={faces}
          said={asked}
          drafted={thread.said.some((id) => drawing.draftedThreads?.has(id) === true)}
          open={drawing.openChatThread === thread.root}
          onOpen={open}
        />
      )}
      {wordsShown ? null : undeliveredUnder}
    </MessageRow>
  );

  const bare =
    wordless &&
    (item.pictures ?? []).length + (item.files ?? []).length + (item.shown ?? []).length === 0;

  return (
    <View style={[styles.message, { paddingTop: messageGap(opens) }]}>
      <MessageRowBar
        words={inboxReply?.words ?? item.words}
        at={item.at}
        link={inboxReply === undefined ? link : undefined}
        more={menu.more}
        groups={reacting}
        undelivered={undelivered}
      >
        {bare ? (
          <HeldMenu
            acts={menu.more}
            groups={reacting}
            width={rowWidth(drawing.column)}
            ground={ground}
          >
            {message}
          </HeldMenu>
        ) : (
          message
        )}
      </MessageRowBar>
    </View>
  );
}

function TranscriptWorkingMark() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <NativeWorkingMark />
    </View>
  );
}

const ENDED_MARK = {
  [CALL_STANDING.FAILED]: { glyph: GLYPH.FAILED, tone: STATUS_TONE.DANGER },
  [CALL_STANDING.DONE]: { glyph: GLYPH.CHECK, tone: STATUS_TONE.COMPLETE },
} as const satisfies Record<
  Exclude<CallStanding, typeof CALL_STANDING.RUNNING>,
  { readonly glyph: Glyph; readonly tone: StatusTone }
>;

function endStanding(item: {
  readonly standing: CallStanding;
  readonly checked: boolean;
}): CallStanding | undefined {
  return item.standing === CALL_STANDING.DONE && !item.checked ? undefined : item.standing;
}

function standingHeard(item: {
  readonly standing: CallStanding;
  readonly checked: boolean;
}): string {
  const standing = endStanding(item);

  return standing === undefined ? ENDED_HEARD : CALL_STANDING_HEARD[standing];
}

function StandingMark({ standing }: { readonly standing: CallStanding | undefined }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (standing === undefined) return null;

  if (standing === CALL_STANDING.RUNNING) return <TranscriptWorkingMark />;

  const ended = ENDED_MARK[standing];

  return (
    <SymbolView
      name={glyphSymbol(ended.glyph)}
      size={size}
      tintColor={toneColor(colors, ended.tone)}
      accessibilityElementsHidden
    />
  );
}

function BodyBlock({
  title,
  text,
  colors,
}: {
  readonly title: string;
  readonly text: string;
  readonly colors: BrandColors;
}) {
  return (
    <View style={[styles.block, { backgroundColor: colors.WELL, borderColor: colors.CHIP_EDGE }]}>
      <Text style={[styles.blockTitle, { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }]}>
        {title}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text
          selectable
          style={[
            styles.blockText,
            { fontFamily: MONOSPACE_FONT, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_BODY },
          ]}
        >
          {text}
        </Text>
      </ScrollView>
    </View>
  );
}

function CallGlyph({
  callKind,
  provider,
  icon,
  emoji,
}: {
  readonly callKind: CallKind;
  readonly provider: IntegrationProvider | undefined;
  readonly icon: PictureRef | undefined;
  readonly emoji?: string | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const ramp = useTextRamp();
  const drawn = usePictureRef(icon) ?? undefined;

  if (drawn !== undefined) {
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <LoaderImage
          source={drawn}
          fit={PICTURE_FIT.CONTAIN}
          style={{ width: size, height: size }}
        />
      </View>
    );
  }

  if (emoji !== undefined) {
    return (
      <RawText
        dynamicTypeRamp={ramp}
        style={{ fontSize: MARK_SIZE.GLYPH }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {emoji}
      </RawText>
    );
  }

  return provider === undefined ? (
    <SymbolView
      name={glyphSymbol(CALL_SYMBOL[callKind])}
      size={size}
      tintColor={colors.TEXT_MUTED}
      accessibilityElementsHidden
    />
  ) : (
    <MarkImage
      asset={INTEGRATION_MARK_ASSET[provider]}
      template={INTEGRATION_MARK_TEMPLATE.has(provider)}
      size={size}
      colors={colors}
    />
  );
}

const OPEN_THREAD_ACTION = { name: "openThread", label: "Open thread" } as const;
const OPEN_AGENT_ACTION = { name: "openAgent", label: "Open agent" } as const;
const OPEN_MESSAGE_ACTION = { name: "openMessage", label: "Open message" } as const;

const SENT_NOTE = "Note";

function SentQuotes({
  sent,
  drawing,
  row,
}: {
  readonly sent: SentWords;
  readonly drawing: RowDrawing;
  readonly row: number;
}) {
  const colors = useColors();
  const width = row - BODY_STEP - QUOTE_INSET;

  return (
    <>
      {sent.words === undefined ? null : (
        <Quote>
          <Markdown
            words={sent.words}
            repository={drawing.repository}
            onOpenLink={drawing.onOpenLink}
            width={width}
          />
        </Quote>
      )}
      {sent.note === undefined ? null : (
        <Quote>
          <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{SENT_NOTE}</Text>
          <Markdown
            words={sent.note}
            repository={drawing.repository}
            onOpenLink={drawing.onOpenLink}
            width={width}
          />
        </Quote>
      )}
    </>
  );
}

function AskInCallPlace({
  item,
  drawing,
  children,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>;
  readonly drawing: RowDrawing;
  readonly children: ReactNode;
}) {
  const { callId } = item;
  const { placeCall } = drawing;

  const place = useCallback(
    (row: HostInstance | null) => placeCall?.(callId, row),
    [callId, placeCall],
  );

  return (
    <View ref={place} style={[styles.row, rowInset(item, drawing)]}>
      {children}
    </View>
  );
}

function CalledMark({ called }: { readonly called: CalledAgent }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const { agentId, harness } = called;

  const agentMark = useChipMark(
    agentId === undefined ? undefined : { kind: ENTITY_KIND.AGENT, agentId },
  );

  const mark =
    agentMark ?? (harness === undefined ? undefined : { kind: CHIP_MARK.HARNESS, harness });

  return mark === undefined ? null : <ChipMarkView mark={mark} size={size} colors={colors} />;
}

function CallRow({
  item,
  held,
  drawing,
  onToggle,
  onOpenThread,
  placeCall,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>;
  readonly held: HeldCall | undefined;
  readonly drawing: RowDrawing;
  readonly onToggle: (item: TranscriptItem) => void;
  readonly onOpenThread: ((threadId: string) => void) | undefined;
  readonly placeCall: ((callId: string, row: HostInstance | null) => void) | undefined;
}) {
  const { callId, thread, agent, message } = item;

  const openThread =
    thread === undefined || onOpenThread === undefined ? undefined : () => onOpenThread(thread);

  const openAgent = agent === undefined ? undefined : () => drawing.onOpenLink(agent);
  const openMessage = message === undefined ? undefined : () => drawing.onOpenLink(message);
  const openChip = openThread ?? openMessage ?? openAgent;

  const chipAction =
    openThread !== undefined
      ? OPEN_THREAD_ACTION
      : openMessage !== undefined
        ? OPEN_MESSAGE_ACTION
        : OPEN_AGENT_ACTION;

  const opensWhole = item.opensAgent ? openAgent : undefined;

  const press = useCallback(
    (row: HostInstance | null) => placeCall?.(callId, row),
    [callId, placeCall],
  );

  const colors = useColors();
  const heldCard = useCardStyle(true);
  const large = useAccessibilitySize();
  const lines = large ? undefined : 1;
  const { line, chip } = item;
  const subject = line.subject === undefined || line.subject === "" ? undefined : line.subject;
  const mark = item.provider === undefined ? undefined : INTEGRATION_NAME[item.provider];
  const standing = held?.waiting === true ? HELD_HEARD : standingHeard(item);

  return (
    <View style={[styles.row, rowInset(item, drawing)]}>
      <Press
        ref={press}
        onPress={opensWhole ?? (() => onToggle(item))}
        accessibilityRole="button"
        accessibilityState={opensWhole === undefined ? { expanded: item.open } : undefined}
        accessibilityLabel={[line.verb, chip, item.emoji, subject, mark, item.runOn]
          .filter(Boolean)
          .join(" ")}
        accessibilityValue={{
          text:
            item.open || opensWhole !== undefined ? standing : `${standing}, ${COLLAPSED_HEARD}`,
        }}
        accessibilityHint={
          opensWhole !== undefined
            ? OPENS_AGENT_HINT
            : item.sent === undefined
              ? CALL_HINT
              : SENT_HINT
        }
        accessibilityActions={
          openChip === undefined || opensWhole !== undefined ? undefined : [chipAction]
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === chipAction.name) openChip?.();
        }}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <CallGlyph
          callKind={item.callKind}
          provider={item.provider}
          emoji={item.emoji}
          icon={
            item.appIcon === undefined
              ? undefined
              : (drawing.mediaSource(item.appIcon) ?? undefined)
          }
        />
        <View style={[styles.callWords, large ? styles.wrapped : null]}>
          <Text
            numberOfLines={lines}
            style={{
              flexShrink: 0,
              maxWidth: "70%",
              fontSize: ROLE_SIZE.ROW_LINE,
              color: colors.TEXT_MUTED,
            }}
          >
            {line.verb}
          </Text>
          {chip === undefined ? null : (
            <Press
              disabled={openChip === undefined || opensWhole !== undefined}
              onPress={openChip}
              style={[
                styles.chip,
                styles.headChip,
                { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
              ]}
            >
              {item.called === undefined ? null : <CalledMark called={item.called} />}
              <Text
                numberOfLines={lines}
                style={{
                  flexShrink: 1,
                  fontSize: ROLE_SIZE.TIME,
                  color: colors.TEXT_BODY,
                  fontWeight: "500",
                }}
              >
                {chip}
              </Text>
            </Press>
          )}
          {subject === undefined || item.open ? null : (
            <Text
              numberOfLines={lines}
              style={{
                flexShrink: 1,
                fontSize: line.code ? ROLE_SIZE.TIME : ROLE_SIZE.ROW_LINE,
                fontFamily: line.code ? MONOSPACE_FONT : undefined,
                color: line.code ? colors.TEXT_BODY : colors.TEXT_MUTED,
              }}
            >
              {subject}
            </Text>
          )}
        </View>
        {item.runOn === undefined ? null : (
          <Text
            numberOfLines={lines}
            style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
          >
            {item.runOn}
          </Text>
        )}
        <StandingMark standing={held?.waiting === true ? undefined : endStanding(item)} />
      </Press>
      {item.given === undefined ? null : (
        <View style={styles.given}>
          <GivenReactions given={item.given} drawing={drawing} />
        </View>
      )}
      {held === undefined ? null : (
        <View style={styles.body}>
          {held.waiting ? (
            <View style={heldCard}>
              <HeldCallBody held={held} />
            </View>
          ) : (
            <HeldCallBody held={held} />
          )}
        </View>
      )}
      {item.open && opensWhole === undefined ? (
        <View style={styles.body}>
          {item.sent === undefined ? null : (
            <SentQuotes sent={item.sent} drawing={drawing} row={rowWidthOf(item, drawing)} />
          )}
          {item.body.map((block) => (
            <BodyBlock key={block.title} title={block.title} text={block.text} colors={colors} />
          ))}
          {item.answered.map((shown, index) => (
            <View key={shown.id ?? index} style={styles.shown}>
              <ShownMediaView
                shown={shown}
                source={shownSource(drawing, shown)}
                onOpenElsewhere={drawing.onOpenElsewhere}
                onRetry={shownRetry(drawing, shown)}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const TODO_LOOK = {
  [AGENT_TODO_STATUS.PENDING]: { glyph: GLYPH.TODO_PENDING, heard: "Pending" },
  [AGENT_TODO_STATUS.IN_PROGRESS]: { glyph: GLYPH.TODO_IN_PROGRESS, heard: "In progress" },
  [AGENT_TODO_STATUS.DONE]: { glyph: GLYPH.TODO_DONE, heard: "Done" },
} as const satisfies Record<AgentTodoStatus, { glyph: Glyph; heard: string }>;

function TodoLine({
  todo,
  live,
}: {
  readonly todo: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.TODOS }>["todos"][number];
  readonly live: boolean;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const look = TODO_LOOK[todo.status];
  const taken = todo.status === AGENT_TODO_STATUS.IN_PROGRESS;
  const done = todo.status === AGENT_TODO_STATUS.DONE;

  return (
    <View
      accessible
      accessibilityLabel={todo.content}
      accessibilityValue={{ text: look.heard }}
      style={styles.todo}
    >
      <View style={[styles.todoMark, { width: size, minHeight: ROLE_SIZE.ROW_LINE * 1.3 }]}>
        {live && taken ? (
          <TranscriptWorkingMark />
        ) : (
          <SymbolView
            name={glyphSymbol(look.glyph)}
            size={size}
            tintColor={taken ? colors.TEXT : colors.TEXT_MUTED}
            accessibilityElementsHidden
          />
        )}
      </View>
      <Text
        selectable
        style={{
          flex: 1,
          fontSize: ROLE_SIZE.ROW_LINE,
          color: done ? colors.TEXT_MUTED : colors.TEXT_BODY,
        }}
      >
        {todo.content}
      </Text>
    </View>
  );
}

function TodosRow({
  item,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.TODOS }>;
  readonly drawing: RowDrawing;
}) {
  const { onToggle } = drawing;
  const colors = useColors();
  const large = useAccessibilitySize();
  const lines = large ? undefined : 1;
  const words = CALL_WORDS[CALL_KIND.TODOS];
  const standing = standingHeard(item);

  return (
    <View style={[styles.row, rowInset(item, drawing)]}>
      <Press
        onPress={() => onToggle(item)}
        accessibilityRole="button"
        accessibilityState={{ expanded: item.open }}
        accessibilityLabel={`${words.verb} ${item.summary}`}
        accessibilityValue={{
          text: item.open ? standing : `${standing}, ${COLLAPSED_HEARD}`,
        }}
        accessibilityHint={TODOS_HINT}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <CallGlyph callKind={CALL_KIND.TODOS} provider={undefined} icon={undefined} />
        <View style={[styles.callWords, large ? styles.wrapped : null]}>
          <Text
            numberOfLines={lines}
            style={{ flexShrink: 0, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
          >
            {words.verb}
          </Text>
          <Text
            numberOfLines={lines}
            style={{ flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_BODY }}
          >
            {item.summary}
          </Text>
        </View>
        <StandingMark standing={endStanding(item)} />
      </Press>
      {item.open ? (
        <View style={[styles.body, styles.todos]}>
          {item.todos.map((todo, at) => (
            <TodoLine key={at} todo={todo} live={item.live} />
          ))}
          {item.body.map((block) => (
            <BodyBlock key={block.title} title={block.title} text={block.text} colors={colors} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const TODOS_HINT = "Shows or hides the to-do list";

const WEBHOOK_BODY = { LABEL: "Webhook body", KIND: "body" } as const;

const CARD_LOOK = {
  [CARD_LEAD.PROMPT]: { label: BRIEF_LABEL.PROMPT, glyph: GLYPH.AUTOMATION },
  [CARD_LEAD.DESCRIPTION]: { label: BRIEF_LABEL.DESCRIPTION, glyph: GLYPH.FILE_TEXT },
  [CARD_LEAD.WORKER]: { label: BRIEF_LABEL.SUBAGENT_TASK, glyph: GLYPH.AGENT },
} as const satisfies Record<CardLead, { readonly label: string; readonly glyph: Glyph }>;

const CARD_JOIN = " · ";

const OPEN_WORD = "Open";
const OPEN_ACTION = "open-";

function OriginFrom({
  parts,
  onOpenLink,
}: {
  readonly parts: readonly OriginPart[];
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();

  const opening = parts.flatMap(({ words, address }, at) =>
    address === undefined ? [] : [{ name: `${OPEN_ACTION}${at}`, words, address }],
  );

  const actions =
    opening.length === 0
      ? {}
      : {
          accessibilityActions: opening.map(({ name, words }) => ({
            name,
            label: `${OPEN_WORD} ${words}`,
          })),
          onAccessibilityAction: (event: AccessibilityActionEvent) => {
            const address = opening.find(
              ({ name }) => name === event.nativeEvent.actionName,
            )?.address;

            if (address !== undefined) onOpenLink(address);
          },
        };

  return (
    <Text {...actions} style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
      {parts.map(({ lead, words, after, address }, at) => (
        <Fragment key={at}>
          {at === 0 ? null : " · "}
          {lead === undefined ? null : `${lead} `}
          <Text
            onPress={address === undefined ? undefined : () => onOpenLink(address)}
            style={{
              color: at === 0 || address !== undefined ? colors.TEXT : undefined,
              fontWeight: at === 0 ? "600" : undefined,
              textDecorationLine: address === undefined ? undefined : "underline",
            }}
          >
            {words}
          </Text>
          {after}
        </Fragment>
      ))}
    </Text>
  );
}

function LineSubject({ head, drawing }: { readonly head: SaidHead; readonly drawing: RowDrawing }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.CHEVRON);
  const { thread, address, subject } = head;
  const onOpenThread = drawing.onOpenThread;

  const open =
    thread !== undefined
      ? onOpenThread === undefined
        ? undefined
        : () => onOpenThread(thread)
      : address === undefined
        ? undefined
        : () => drawing.onOpenLink(address);

  return (
    <>
      <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>{head.lead}</Text>
      {subject === undefined ? null : (
        <Press
          disabled={open === undefined}
          onPress={open}
          accessibilityRole={open === undefined ? undefined : "link"}
          accessibilityLabel={subject}
          style={[
            styles.chip,
            styles.headChip,
            { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
          ]}
        >
          {head.wakeup === true ? (
            <SymbolView
              name={glyphSymbol(GLYPH.WAKE)}
              size={glyph}
              tintColor={colors.TEXT_MUTED}
              accessibilityElementsHidden
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontSize: ROLE_SIZE.TIME,
              color: colors.TEXT_BODY,
              fontWeight: "500",
            }}
          >
            {subject}
          </Text>
        </Press>
      )}
    </>
  );
}

function LineHead({
  head,
  sender,
  senderAddress,
  drawing,
}: {
  readonly head: SaidHead;
  readonly sender: string | undefined;
  readonly senderAddress: string | undefined;
  readonly drawing: RowDrawing;
}) {
  return (
    <View style={styles.lineHead}>
      {sender === undefined ? null : (
        <SenderName name={sender} address={senderAddress} onOpenLink={drawing.onOpenLink} />
      )}
      <LineSubject head={head} drawing={drawing} />
    </View>
  );
}

function CarryOnRow({
  item,
  onToggle,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CARRY_ON }>;
  readonly onToggle: (item: TranscriptItem) => void;
}) {
  const colors = useColors();
  const column = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <View style={[styles.row, inset(item.depth)]}>
      <Press
        onPress={() => onToggle(item)}
        accessibilityRole="button"
        accessibilityState={{ expanded: item.open }}
        accessibilityLabel={item.line}
        accessibilityValue={item.open ? undefined : { text: COLLAPSED_HEARD }}
        accessibilityHint={CARRY_ON_HINT}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <SymbolView
          name={glyphSymbol(GLYPH.CARRY_ON)}
          size={column}
          tintColor={colors.TEXT_MUTED}
          style={{ width: column, height: column }}
          accessibilityElementsHidden
        />
        <Text style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
          {item.line}
        </Text>
      </Press>
      {item.open ? (
        <Text
          selectable
          style={[styles.carryOnWords, { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }]}
        >
          {item.sent}
        </Text>
      ) : null}
    </View>
  );
}

function SenderName({
  name,
  address,
  onOpenLink,
}: {
  readonly name: string;
  readonly address: string | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();

  return (
    <SenderPress name={name} address={address} onOpenLink={onOpenLink}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600", color: colors.TEXT }}
      >
        {name}
      </Text>
    </SenderPress>
  );
}

function OriginBody({ body }: { readonly body: string }) {
  const colors = useColors();
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const column = useScaledSize(MARK_SIZE.GLYPH);
  const [open, setOpen] = useRecycledRowState(false);

  return (
    <View style={styles.originBody}>
      <Press
        onPress={() => setOpen((was) => !was)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={WEBHOOK_BODY.LABEL}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <SymbolView
          name={glyphSymbol(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
          size={chevron}
          tintColor={colors.TEXT_MUTED}
          style={{ width: column, height: column }}
          accessibilityElementsHidden
        />
        <Text style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
          {WEBHOOK_BODY.LABEL}
        </Text>
      </Press>
      {open ? <BodyBlock title={WEBHOOK_BODY.KIND} text={body} colors={colors} /> : null}
    </View>
  );
}

function OpeningCard({
  item,
  card,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;
  readonly card: SaidCard;
  readonly drawing: RowDrawing;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const { open } = card;
  const look = CARD_LOOK[card.lead];
  const cardStyle = useCardStyle();
  const overBackground = useOverChatBackground();

  return (
    <View style={cardStyle}>
      <CardMenu
        words={item.words}
        link={drawing.messageLink?.(item.place.row)}
        width={rowWidth(drawing.column)}
        surface={overBackground ? "transparent" : colors.SURFACE}
        undelivered={drawing.undelivered?.(item.place.row)}
      >
        <Press
          onPress={() => drawing.onToggle(item)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${look.label}, ${card.title}`}
          style={styles.openingHead}
        >
          <SymbolView
            name={glyphSymbol(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
            size={chevron}
            tintColor={colors.TEXT_MUTED}
            style={{ width: glyph, height: glyph }}
            accessibilityElementsHidden
          />
          <SymbolView
            name={glyphSymbol(look.glyph)}
            size={glyph}
            tintColor={colors.TEXT_MUTED}
            accessibilityElementsHidden
          />
          <Text
            numberOfLines={large ? undefined : 1}
            style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
          >
            {look.label}
            {open || card.title === "" ? null : (
              <>
                {CARD_JOIN}
                <Text style={{ color: colors.TEXT, fontWeight: "500" }}>{card.title}</Text>
              </>
            )}
          </Text>
        </Press>
      </CardMenu>
      {open ? (
        <View style={styles.openingWords}>
          <Markdown
            words={item.drawn ?? item.words}
            typed
            repository={drawing.repository}
            onOpenLink={drawing.onOpenLink}
            width={rowWidth(drawing.column) - SPACE.S6}
            wordPictures={item.wordPictures}
            wordPicture={(name) => wordPictureOf(drawing, item.wordPictures?.get(name))}
          />
          {item.body === undefined ? null : <OriginBody body={item.body} />}
        </View>
      ) : null}
    </View>
  );
}

function FoldChevron({ open }: { readonly open: boolean }) {
  const colors = useColors();
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const column = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <SymbolView
      name={glyphSymbol(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
      size={chevron}
      tintColor={colors.TEXT_MUTED}
      style={{ width: column, height: column }}
      accessibilityElementsHidden
    />
  );
}

function FoldRow({
  item,
  onToggle,
  inset: indent,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.FOLD }>;
  readonly onToggle: (item: TranscriptItem) => void;
  readonly inset: InsetResult;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();

  const heard = [
    item.running ? CALL_STANDING_HEARD[CALL_STANDING.RUNNING] : undefined,
    item.open ? undefined : COLLAPSED_HEARD,
  ].filter((part) => part !== undefined);

  return (
    <View style={[styles.row, indent]}>
      <Press
        onPress={() => onToggle(item)}
        accessibilityRole="button"
        accessibilityState={{ expanded: item.open }}
        accessibilityLabel={item.summary}
        accessibilityValue={heard.length === 0 ? undefined : { text: heard.join(", ") }}
        accessibilityHint={FOLD_HINT}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <FoldChevron open={item.open} />
        <Text
          numberOfLines={large ? undefined : 1}
          style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
        >
          {item.summary}
        </Text>
        <StandingMark standing={item.running ? CALL_STANDING.RUNNING : undefined} />
      </Press>
    </View>
  );
}

function ThoughtRow({
  item,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.THOUGHT }>;
  readonly drawing: RowDrawing;
}) {
  const { onToggle } = drawing;
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const large = useAccessibilitySize();
  const reading = item.cut !== undefined;

  return (
    <View style={[styles.row, rowInset(item, drawing)]}>
      <Press
        onPress={() => onToggle(item)}
        accessibilityRole="button"
        accessibilityState={{ expanded: item.open }}
        accessibilityLabel={item.open ? THOUGHT_LINE : `${THOUGHT_LINE} ${item.preview}`}
        accessibilityValue={item.open ? undefined : { text: COLLAPSED_HEARD }}
        accessibilityHint={THOUGHT_HINT}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        <SymbolView
          name={glyphSymbol(GLYPH.THOUGHT)}
          size={size}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <Text
          numberOfLines={large ? undefined : 1}
          style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
        >
          <Text style={{ color: colors.TEXT }}>{THOUGHT_LINE}</Text>
          {item.open || item.preview === "" ? null : ` ${item.preview}`}
        </Text>
      </Press>
      {item.open ? (
        <View style={styles.body}>
          <Text selectable style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
            {reading ? CUT_PART_WORDS.THOUGHT : item.words}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function UndeliveredUnder({
  line,
  atEnd = false,
}: {
  readonly line: UndeliveredLine | undefined;
  readonly atEnd?: boolean | undefined;
}) {
  if (line === undefined) return null;

  return (
    <OwnPresses style={[styles.undelivered, atEnd ? styles.atEnd : null]}>
      <NativeUndeliveredMark line={line} />
    </OwnPresses>
  );
}

export const TRANSCRIPT_LOOK = {
  CHANNEL: "channel",
  BUBBLES: "bubbles",
} as const;

type TranscriptLook = (typeof TRANSCRIPT_LOOK)[keyof typeof TRANSCRIPT_LOOK];

export interface TranscriptWriters {
  readonly faces: MessageFaces;
  readonly agentFace?: ((agentId: string) => ManagerFaceValue | undefined) | undefined;
  readonly managerName?: ((agentId: string) => string | undefined) | undefined;
}

interface RowDrawing {
  readonly agentId?: string | undefined;
  readonly repository: string | null | undefined;
  readonly column: number;
  readonly onOpenLink: (address: string) => void;
  readonly onToggle: (item: TranscriptItem) => void;
  readonly onOpenWorker?: ((item: WorkerItem) => void) | undefined;
  readonly onOpenPage: (
    item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PAGE }>,
  ) => void;
  readonly mediaSource: (id: string) => PictureRef | null | undefined;
  readonly onRetryMedia?: ((id: string) => void) | undefined;
  readonly fileSource?: ((message: string, key: string) => string | null | undefined) | undefined;
  readonly onRetryFile?: ((message: string, key: string) => void) | undefined;
  readonly onOpenElsewhere?: (() => void) | undefined;
  readonly onOpenAddress: (address: string) => void;
  readonly messageLink?: ((messageId: string) => string | undefined) | undefined;
  readonly messageMore?: ((item: MessageItem) => readonly HeldAct[]) | undefined;
  readonly messageGroups?: ((item: MessageItem) => readonly LongPressGroup[]) | undefined;
  readonly messageReminded?: ((item: MessageItem) => MessageReminded | undefined) | undefined;
  readonly messageMade?: ((messageId: string) => readonly MadeThing[] | undefined) | undefined;
  readonly workspaceStepOf?: WorkspaceStepOf | undefined;
  readonly onOpenThread?: ((threadId: string) => void) | undefined;
  readonly onEndPress?: ((press: EndPress) => void) | undefined;
  readonly onEditInstructions?: (() => void) | undefined;
  readonly onOpenPullRequest?: ((item: PullRequestItem) => void) | undefined;
  readonly pullRequestActs?: ((item: PullRequestItem) => readonly PullRequestAct[]) | undefined;
  readonly heldCall?: ((callId: string) => HeldCall | undefined) | undefined;
  readonly placeCall?: ((callId: string, row: HostInstance | null) => void) | undefined;
  readonly undelivered?: ((lineId: string) => UndeliveredLine | undefined) | undefined;
  readonly waiting?: ((lineId: string) => boolean) | undefined;
  readonly channel?: MessageFaces | undefined;
  readonly look: TranscriptLook;
  readonly writers?: TranscriptWriters | undefined;
  readonly onOpenChatThread?: ((root: string) => void) | undefined;
  readonly openChatThread?: string | undefined;
  readonly draftedThreads?: ReadonlySet<string> | undefined;
  readonly usageLimitReset?: UsageLimitReset | undefined;
  readonly onReact?: ((press: ManagerChatReactionPress) => void) | undefined;
  readonly onPickReaction?: ((messageId: string) => void) | undefined;
  readonly onHoldReaction?: ((look: ReactionSheetLook) => void) | undefined;
  readonly onOpenEditHistory?: ((edited: EditedMessage) => void) | undefined;
  readonly inboxReply?: ((reply: ChatInboxReply) => MessageParts | undefined) | undefined;
  readonly chatAsk?: ((messageId: string) => ReactNode) | undefined;
  readonly chatAskMedia?: ((itemId: string) => ChatAskMedia | undefined) | undefined;
  readonly chatAskWaiting?: ((messageId: string) => string | undefined) | undefined;
  readonly chatAskOptions?: ((messageId: string) => readonly RowMedia[]) | undefined;
  readonly threadAskOptions?: ((threadId: string) => readonly RowMedia[]) | undefined;
  readonly setupResult?: ((result: SetupResult) => ReactNode) | undefined;
  readonly threadAsk?:
    | ((threadId: string, row: ReactNode, frame: (card: ReactNode) => ReactNode) => ReactNode)
    | undefined;
}

export interface ChatAskMedia {
  readonly doors: OptionMediaDoors;
  readonly scope?: ((drawn: ReactNode) => ReactNode) | undefined;
}

export interface EditedMessage {
  readonly messageId: string;
  readonly by: string;
  readonly text: string;
  readonly editedAt: number;
}

function quoteHolderOf(
  { agentId }: RowDrawing,
  messageId: string | undefined,
): LinkedMessageKey | undefined {
  return agentId === undefined || messageId === undefined ? undefined : { agentId, messageId };
}

function editedAfter(item: MessageItem, by: string, drawing: RowDrawing) {
  const open = drawing.onOpenEditHistory;
  const editedAt = item.kind === TRANSCRIPT_ITEM.SAID ? item.editedAt : undefined;

  if (editedAt === undefined) return undefined;

  const edited = { messageId: item.place.row, by, text: item.words, editedAt };

  return {
    words: CHAT_EDIT_WORDS.EDITED,
    heard: CHAT_EDIT_WORDS.HISTORY_SHOW,
    onPress: open === undefined ? undefined : () => open(edited),
  };
}

export type MessageItem = Extract<
  TranscriptItem,
  { kind: typeof TRANSCRIPT_ITEM.SAID | typeof TRANSCRIPT_ITEM.FOOT }
>;

type PullRequestItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PULL_REQUEST }>;

type WorkerItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.WORKER }>;

function saidSource(
  drawing: RowDrawing,
  pictureId: string | undefined,
): PictureRef | null | undefined {
  return pictureId === undefined ? null : drawing.mediaSource(pictureId);
}

function sentFileSource(
  drawing: RowDrawing,
  message: string,
  file: SaidFile,
): string | null | undefined {
  return drawing.fileSource === undefined ? null : drawing.fileSource(message, file.key);
}

function sentFileRetry(
  drawing: RowDrawing,
  message: string,
  file: SaidFile,
): (() => void) | undefined {
  const retry = drawing.onRetryFile;

  return retry === undefined ? undefined : () => retry(message, file.key);
}

function wordPictureOf(
  drawing: RowDrawing,
  picture: SaidPicture | undefined,
): MarkdownWordPicture | undefined {
  if (picture === undefined) return undefined;

  return {
    source: picture.url ?? saidSource(drawing, picture.pictureId),
    onRetry: picture.pictureId === undefined ? undefined : retryOf(drawing, picture.pictureId),
  };
}

function retryOf(drawing: RowDrawing, id: string): (() => void) | undefined {
  const retry = drawing.onRetryMedia;

  return retry === undefined ? undefined : () => retry(id);
}

function shownSource(drawing: RowDrawing, shown: ShownMedia): PictureRef | null | undefined {
  return shown.id === undefined ? undefined : drawing.mediaSource(shown.id);
}

function shownRetry(drawing: RowDrawing, shown: ShownMedia): (() => void) | undefined {
  return shown.id === undefined ? undefined : retryOf(drawing, shown.id);
}

function ShownMediaView({
  shown,
  source,
  onOpenElsewhere,
  onRetry,
}: {
  readonly shown: ShownMedia;
  readonly source: PictureRef | null | undefined;
  readonly onOpenElsewhere: (() => void) | undefined;
  readonly onRetry: (() => void) | undefined;
}) {
  const played = source == null || Predicate.isString(source) ? source : null;
  const row = useRecycledRow();

  switch (shown.kind) {
    case SHOWN_MEDIA.VIDEO:
      return (
        <Video
          key={row}
          source={source}
          label={shown.label}
          caption={shown.caption}
          marks={shown.marks}
          onOpenElsewhere={onOpenElsewhere}
          onRetry={onRetry}
        />
      );
    case SHOWN_MEDIA.AUDIO:
      return <AudioClip key={row} source={played} label={shown.label} onRetry={onRetry} />;
    case SHOWN_MEDIA.PICTURE:
      return (
        <Picture
          key={row}
          source={source}
          alt={shown.label}
          caption={shown.caption}
          size={shown.size}
          onRetry={onRetry}
        />
      );
  }
}

function workDoor(
  item: Extract<
    TranscriptItem,
    { kind: typeof TRANSCRIPT_ITEM.SAID | typeof TRANSCRIPT_ITEM.MEDIA }
  >,
  drawing: RowDrawing,
) {
  const shown = item.workShown;

  return shown === undefined ? undefined : { shown, onToggle: () => drawing.onToggle(item) };
}

function ChatWorkingRow({
  item,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.WORKING }>;
  readonly drawing: RowDrawing;
}) {
  const colors = useColors();
  const face = useScaledSize(MARK_SIZE.WRITER);
  const large = useAccessibilitySize();
  const manager = drawing.channel?.manager;
  const waiting = item.waiting === true;
  const open = item.workShown;

  const head = (
    <>
      {open === undefined ? null : <FoldChevron open={open} />}
      <Text
        numberOfLines={large ? undefined : 1}
        style={{
          flexShrink: 1,
          fontSize: ROLE_SIZE.ROW_LINE,
          color: waiting ? colors.ATTENTION : colors.TEXT_MUTED,
        }}
      >
        {item.words}
      </Text>
    </>
  );

  const headStyle = [styles.chatWorkingHead, large ? styles.wrapped : undefined];

  return (
    <View style={[styles.row, styles.chatWorking]}>
      <View
        style={styles.chatWorkingSeat}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {manager === undefined ? null : (
          <NativeWorkingFace face={manager} size={face} working={!waiting} />
        )}
      </View>
      {open === undefined ? (
        <View style={headStyle}>{head}</View>
      ) : (
        <Press
          onPress={() => drawing.onToggle(item)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={item.words}
          accessibilityValue={open ? undefined : { text: COLLAPSED_HEARD }}
          accessibilityHint={FOLD_HINT}
          hitSlop={LINE_REACH}
          style={headStyle}
        >
          {head}
        </Press>
      )}
    </View>
  );
}

function PersistentWords({ persistent }: { readonly persistent: PersistentWorking }) {
  const now = useTickingNow(persistent.startedAt !== undefined && !persistent.sleeping);

  return persistentStatusWords(persistent.sleeping, persistent.startedAt, now);
}

function WorkerTime({ startedAt }: { readonly startedAt: number }) {
  const colors = useColors();
  const now = useTickingNow(true);

  return (
    <Text
      style={{
        fontSize: ROLE_SIZE.ROW_LINE,
        color: colors.TEXT_MUTED,
        fontVariant: ["tabular-nums"],
      }}
    >
      {workingTime(now - startedAt)}
    </Text>
  );
}

function WorkerRow({ item, drawing }: { readonly item: WorkerItem; readonly drawing: RowDrawing }) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const lines = large ? undefined : 1;
  const running = item.standing === CALL_STANDING.RUNNING;
  const { onOpenWorker, onToggle } = drawing;
  const opens = onOpenWorker !== undefined && !item.native;
  const standing = standingHeard(item);

  return (
    <View style={[styles.row, rowInset(item, drawing)]}>
      <Press
        onPress={() => (opens ? onOpenWorker(item) : onToggle(item))}
        accessibilityRole="button"
        accessibilityState={opens ? undefined : { expanded: item.open }}
        accessibilityLabel={[item.job, item.pair].filter(Boolean).join(", ")}
        accessibilityValue={{
          text: opens || item.open ? standing : `${standing}, ${COLLAPSED_HEARD}`,
        }}
        accessibilityHint={opens ? WORKER_HINT.OPENS : WORKER_HINT.FOLDS}
        hitSlop={LINE_REACH}
        style={styles.callLine}
      >
        {item.harness === undefined ? (
          <SymbolView
            name={glyphSymbol(GLYPH.AGENT)}
            size={size}
            tintColor={colors.TEXT_MUTED}
            accessibilityElementsHidden
          />
        ) : (
          <ChipMarkView
            mark={{ kind: CHIP_MARK.HARNESS, harness: item.harness }}
            size={size}
            colors={colors}
          />
        )}
        <View style={[styles.callWords, large ? styles.wrapped : null]}>
          <Text
            numberOfLines={lines}
            style={{ flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_BODY }}
          >
            {item.job}
          </Text>
        </View>
        {item.pair === undefined ? null : (
          <Text
            numberOfLines={lines}
            style={{ flexShrink: 0, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
          >
            {item.pair}
          </Text>
        )}
        {running && item.startedAt !== undefined ? <WorkerTime startedAt={item.startedAt} /> : null}
        <StandingMark standing={endStanding(item)} />
      </Press>
      {item.failure === undefined ? null : (
        <View style={styles.body}>
          <RedWordsBacking>
            <View style={styles.failure}>
              <SymbolView
                name={glyphSymbol(GLYPH.FAILED)}
                size={size}
                tintColor={colors.DANGER}
                accessibilityElementsHidden
              />
              <Text
                selectable
                style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.DANGER_TEXT }}
              >
                {item.failure}
              </Text>
            </View>
          </RedWordsBacking>
        </View>
      )}
      {item.open && !opens ? (
        <View style={styles.body}>
          {item.body.map((block) => (
            <BodyBlock key={block.title} title={block.title} text={block.text} colors={colors} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function saidAt(
  items: readonly TranscriptItem[],
  messageId: string,
): Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> | undefined {
  for (const item of items)
    if (item.kind === TRANSCRIPT_ITEM.SAID && item.place.row === messageId) return item;

  return undefined;
}

function SaidTime({ stamp }: { readonly stamp: string }) {
  const colors = useColors();

  return <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{stamp}</Text>;
}

const NO_FACES: MessageFaces = { manager: undefined, picture: undefined };

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

function saidOrigin(item: SaidItem, writers: TranscriptWriters | undefined): PictureOrigin {
  const agent = item.received ? item.agent : undefined;
  const face = agent?.agentId === undefined ? undefined : writers?.agentFace?.(agent.agentId);

  return {
    by: item.sender ?? SENT_BY_YOU,
    at: item.at,
    mark:
      agent === undefined
        ? undefined
        : agentTitleMark({ face, harness: agent.harness, working: false, fallbackAgent: true }),
  };
}

function SaidCarried({
  item,
  atEnd,
  bleed,
  drawing,
}: {
  readonly item: SaidItem;
  readonly atEnd: boolean;
  readonly bleed: StripBleed;
  readonly drawing: RowDrawing;
}) {
  return (
    <>
      <PictureOriginProvider origin={saidOrigin(item, drawing.writers)}>
        <PictureSet
          atEnd={atEnd}
          bleed={bleed}
          pictures={(item.pictures ?? []).map((picture) => ({
            key: picture.key,
            source: picture.url ?? saidSource(drawing, picture.pictureId),
            alt: picture.name,
            size: picture.size,
            onRetry:
              picture.pictureId === undefined ? undefined : retryOf(drawing, picture.pictureId),
          }))}
        />
      </PictureOriginProvider>
      {(item.files ?? []).map((file) => (
        <FileChip
          key={file.key}
          atEnd={atEnd}
          held={file.base64 !== undefined}
          name={file.name}
          mediaType={file.mediaType}
          source={sentFileSource(drawing, item.place.row, file)}
          size={file.size}
          onRetry={sentFileRetry(drawing, item.place.row, file)}
        />
      ))}
    </>
  );
}

function bubbleWidth(column: number): number {
  return Math.floor(rowWidth(column) * BUBBLE_SHARE);
}

function bubbleWordsWidth(column: number): number {
  return bubbleWidth(column) - BUBBLE_PADDING.HORIZONTAL * 2;
}

function BubbleSaid({ item, drawing }: { readonly item: SaidItem; readonly drawing: RowDrawing }) {
  const opens = !item.joinsAbove;
  const named = opens && item.received ? item.sender : undefined;
  const subject = item.app === true && named !== undefined ? item.head : undefined;
  const words = item.drawn ?? item.words;
  const undelivered = drawing.undelivered?.(item.place.row);
  const waiting = undelivered === undefined && drawing.waiting?.(item.place.row);

  const undeliveredUnder = <UndeliveredUnder line={undelivered} atEnd={!item.received} />;

  const side = { alignItems: item.received ? "flex-start" : "flex-end" } as const;

  return (
    <View
      style={[
        styles.message,
        styles.bubbleRow,
        side,
        {
          paddingTop: messageGap(opens),
        },
      ]}
    >
      {opens ? (
        <BubbleHead
          face={
            <SaidFace
              item={item}
              name={named ?? ""}
              userId={item.by}
              writers={drawing.writers}
              size={MARK_SIZE.WRITER}
            />
          }
          name={named}
          address={item.senderAddress}
          stamp={item.stamp}
          via={item.via}
          subject={
            subject === undefined ? undefined : <LineSubject head={subject} drawing={drawing} />
          }
          onOpenLink={drawing.onOpenLink}
        />
      ) : null}
      {item.from === undefined ? null : (
        <OriginFrom parts={item.from} onOpenLink={drawing.onOpenLink} />
      )}
      {item.head === undefined || subject !== undefined ? null : (
        <LineHead
          head={item.head}
          sender={named === undefined ? item.sender : undefined}
          senderAddress={item.senderAddress}
          drawing={drawing}
        />
      )}
      {(item.pictures ?? []).length + (item.files ?? []).length === 0 ? null : (
        <WaitingContent waiting={waiting} style={[styles.bubbleCarried, side]}>
          <SaidCarried
            item={item}
            atEnd={!item.received}
            bleed={rowBleed(inset(0))}
            drawing={drawing}
          />
        </WaitingContent>
      )}
      {words.trim() === "" ? (
        undeliveredUnder
      ) : (
        <MessageMenu
          words={item.words}
          at={item.at}
          link={drawing.messageLink?.(item.place.row)}
          more={drawing.messageMore?.(item)}
          groups={drawing.messageGroups?.(item)}
          undelivered={undelivered}
          foot={undeliveredUnder}
        >
          <Bubble
            side={item.received ? CHAT_SIDE.RECEIVED : CHAT_SIDE.SENT}
            run={chatRunOf(item.joinsAbove, item.joinsBelow)}
            maxWidth={bubbleWidth(drawing.column)}
          >
            <WaitingContent waiting={waiting}>
              <MessageWords words={words}>
                <PictureOriginProvider origin={saidOrigin(item, drawing.writers)}>
                  <Markdown
                    words={words}
                    typed
                    quoteHolder={quoteHolderOf(drawing, item.agentLine)}
                    repository={drawing.repository}
                    onOpenLink={drawing.onOpenLink}
                    width={bubbleWordsWidth(drawing.column)}
                    wordPictures={item.wordPictures}
                    wordPicture={(picture) =>
                      wordPictureOf(drawing, item.wordPictures?.get(picture))
                    }
                  />
                </PictureOriginProvider>
              </MessageWords>
            </WaitingContent>
          </Bubble>
        </MessageMenu>
      )}
      {item.body === undefined ? null : <OriginBody body={item.body} />}
      <GivenReactions given={item.given} drawing={drawing} />
    </View>
  );
}

function lineName(item: SaidItem): string | undefined {
  return item.received ? item.sender : SENT_BY_YOU;
}

function lineOpens(item: SaidItem): boolean {
  return lineName(item) !== undefined && !item.joinsAbove;
}

function LineSaid({ item, drawing }: { readonly item: SaidItem; readonly drawing: RowDrawing }) {
  const { writers } = drawing;
  const bleed = item.card === undefined ? MESSAGE_BLEED : rowBleed(inset(0));
  const carried = <SaidCarried item={item} atEnd={false} bleed={bleed} drawing={drawing} />;
  const undelivered = drawing.undelivered?.(item.place.row);
  const waiting = undelivered === undefined && drawing.waiting?.(item.place.row);
  const undeliveredUnder = <UndeliveredUnder line={undelivered} />;

  if (item.card !== undefined) {
    return (
      <View style={[styles.row, styles.cardRow]}>
        {item.from === undefined ? null : (
          <OriginFrom parts={item.from} onOpenLink={drawing.onOpenLink} />
        )}
        {item.stamp === undefined ? null : <SaidTime stamp={item.stamp} />}
        <WaitingContent waiting={waiting} style={styles.cardContent}>
          {carried}
          <OpeningCard item={item} card={item.card} drawing={drawing} />
        </WaitingContent>
        <CardMessageActs words={item.words} link={drawing.messageLink?.(item.place.row)}>
          {undeliveredUnder}
        </CardMessageActs>
      </View>
    );
  }

  if (drawing.look === TRANSCRIPT_LOOK.BUBBLES) return <BubbleSaid item={item} drawing={drawing} />;

  const name = lineName(item);
  const opens = lineOpens(item);
  const subject = item.app === true && opens ? item.head : undefined;
  const userId = item.received ? item.by : undefined;
  const width = rowWidth(drawing.column) - MESSAGE_SEAT;

  const wordless = (item.drawn ?? item.words).trim() === "";
  const link = drawing.messageLink?.(item.place.row);
  const more = drawing.messageMore?.(item) ?? [];
  const groups = drawing.messageGroups?.(item) ?? [];

  const message = (
    <MessageRow
      name={name ?? ""}
      face={
        <SaidFace
          item={item}
          name={name ?? ""}
          userId={userId}
          writers={writers}
          size={MARK_SIZE.CHAT_FACE}
        />
      }
      address={item.senderAddress}
      opens={opens}
      gap={0}
      waiting={waiting}
      stamp={item.stamp}
      via={item.via}
      subject={subject === undefined ? undefined : <LineSubject head={subject} drawing={drawing} />}
      onOpenLink={drawing.onOpenLink}
    >
      {item.from === undefined ? null : (
        <OriginFrom parts={item.from} onOpenLink={drawing.onOpenLink} />
      )}
      {item.head === undefined || subject !== undefined ? null : (
        <LineHead
          head={item.head}
          sender={opens ? undefined : item.sender}
          senderAddress={item.senderAddress}
          drawing={drawing}
        />
      )}
      {carried}
      {wordless ? (
        undeliveredUnder
      ) : (
        <MessageMenu
          words={item.words}
          at={item.at}
          link={link}
          more={more}
          groups={groups}
          rowBar
          undelivered={undelivered}
          foot={undeliveredUnder}
          hugs={width}
        >
          <View>
            <MessageWords words={item.drawn ?? item.words}>
              <PictureOriginProvider origin={saidOrigin(item, drawing.writers)}>
                <Markdown
                  words={item.drawn ?? item.words}
                  look={MARKDOWN_LOOK.CONVERSATION}
                  typed
                  quoteHolder={quoteHolderOf(drawing, item.agentLine)}
                  hugged
                  repository={drawing.repository}
                  onOpenLink={drawing.onOpenLink}
                  width={width}
                  stripBleed={MESSAGE_BLEED}
                  wordPictures={item.wordPictures}
                  wordPicture={(picture) => wordPictureOf(drawing, item.wordPictures?.get(picture))}
                />
              </PictureOriginProvider>
            </MessageWords>
          </View>
        </MessageMenu>
      )}
      {item.body === undefined ? null : <OriginBody body={item.body} />}
      <GivenReactions given={item.given} drawing={drawing} />
    </MessageRow>
  );

  return (
    <View style={[styles.message, { paddingTop: messageGap(opens) }]}>
      {wordless ? (
        message
      ) : (
        <MessageRowBar
          words={item.words}
          at={item.at}
          link={link}
          more={more}
          groups={groups}
          undelivered={undelivered}
        >
          {message}
        </MessageRowBar>
      )}
    </View>
  );
}

function SaidFace({
  item,
  name,
  userId,
  writers,
  size,
}: {
  readonly item: SaidItem;
  readonly name: string;
  readonly userId: string | undefined;
  readonly writers: TranscriptWriters | undefined;
  readonly size: number;
}) {
  const agent = item.received ? item.agent : undefined;

  if (item.app === true) return <AppFace size={size} />;

  if (agent === undefined) {
    return (
      <SenderFace
        sender={{ name, manager: false, userId }}
        faces={writers?.faces ?? NO_FACES}
        size={size}
      />
    );
  }

  const face = agent.agentId === undefined ? undefined : writers?.agentFace?.(agent.agentId);

  return <AgentFace harness={agent.harness} face={face} size={size} />;
}

function RowBody({
  item,
  held,
  drawing,
  topmost,
}: {
  readonly item: TranscriptItem;
  readonly held: HeldCall | undefined;
  readonly drawing: RowDrawing;
  readonly topmost: boolean;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const pageMark = useScaledSize(MARK_SIZE.WRITER);
  const pageChevron = useScaledSize(MARK_SIZE.CHEVRON);
  const pageCard = useCardStyle(true);
  const copyWords = useCopyWords();

  switch (item.kind) {
    case TRANSCRIPT_ITEM.SAID: {
      if (item.channel !== undefined && drawing.channel !== undefined) {
        return (
          <ChannelSaid
            item={item}
            sender={item.channel}
            faces={drawing.channel}
            drawing={drawing}
          />
        );
      }

      return (
        <LineSaid item={saidByManager(item, drawing.writers?.managerName)} drawing={drawing} />
      );
    }

    case TRANSCRIPT_ITEM.FOOT:
      return (
        <View style={[styles.row, { paddingBottom: SPACE_OFF_GRID.S2_5 }]}>
          <View style={styles.footLine}>
            <Text selectable style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
              {item.words}
            </Text>
          </View>
          <View style={styles.turnActs}>
            <TurnActs
              words={item.copy}
              link={item.spoken === true ? undefined : drawing.messageLink?.(item.place.message)}
              more={item.spoken === true ? undefined : drawing.messageMore?.(item)}
            />
          </View>
        </View>
      );
    case TRANSCRIPT_ITEM.WORKING:
      if (item.chat === true) return <ChatWorkingRow item={item} drawing={drawing} />;

      return (
        <View style={[styles.row, styles.headLine, { paddingVertical: SPACE_OFF_GRID.S2_5 }]}>
          <Text
            style={{
              fontSize: ROLE_SIZE.ROW_LINE,
              color: item.waiting === true ? colors.ATTENTION : colors.TEXT_MUTED,
              fontVariant: item.persistent === undefined ? undefined : ["tabular-nums"],
            }}
          >
            {item.persistent === undefined ? (
              item.words
            ) : (
              <PersistentWords persistent={item.persistent} />
            )}
          </Text>
        </View>
      );
    case TRANSCRIPT_ITEM.END:
      return (
        <TurnEndLine
          words={item.words}
          failed={item.failed}
          press={item.press}
          onPress={drawing.onEndPress}
        />
      );
    case TRANSCRIPT_ITEM.RULE:
      if (item.look === RULE_LOOK.DAY)
        return (
          <View style={[styles.row, { paddingTop: topmost ? SPACE.S3 : SPACE.S6 }]}>
            <DayRule words={item.words} />
          </View>
        );

      return (
        <View style={[styles.row, { paddingVertical: SPACE_OFF_GRID.S2_5 }]}>
          {item.look === RULE_LOOK.NEW ? (
            <NewRule words={item.words} />
          ) : (
            <ThreadRule words={item.words} reason={item.reason} />
          )}
        </View>
      );
    case TRANSCRIPT_ITEM.WORDS:
      return (
        <View
          style={[styles.row, rowInset(item, drawing), { paddingVertical: SPACE_OFF_GRID.S1_5 }]}
        >
          <CopyWordsBar words={item.words} hugs={rowWidthOf(item, drawing)}>
            <View>
              <MessageWords words={item.words}>
                <Markdown
                  words={item.words}
                  quoteLines
                  hugged
                  repository={drawing.repository}
                  onOpenLink={drawing.onOpenLink}
                  width={rowWidthOf(item, drawing)}
                  stripBleed={rowBleed(rowInset(item, drawing))}
                />
              </MessageWords>
            </View>
          </CopyWordsBar>
        </View>
      );
    case TRANSCRIPT_ITEM.THOUGHT:
      return <ThoughtRow item={item} drawing={drawing} />;
    case TRANSCRIPT_ITEM.CALL: {
      const row = (
        <CallRow
          item={item}
          held={held}
          drawing={drawing}
          onToggle={drawing.onToggle}
          onOpenThread={drawing.onOpenThread}
          placeCall={drawing.placeCall}
        />
      );

      if (item.thread === undefined || !item.postsAsk || drawing.threadAsk === undefined)
        return row;

      return drawing.threadAsk(item.thread, row, (card) => (
        <AskInCallPlace item={item} drawing={drawing}>
          {card}
        </AskInCallPlace>
      ));
    }

    case TRANSCRIPT_ITEM.WORKER:
      return <WorkerRow item={item} drawing={drawing} />;
    case TRANSCRIPT_ITEM.TODOS:
      return <TodosRow item={item} drawing={drawing} />;
    case TRANSCRIPT_ITEM.FOLD:
      return <FoldRow item={item} onToggle={drawing.onToggle} inset={rowInset(item, drawing)} />;
    case TRANSCRIPT_ITEM.MEDIA: {
      const mediaInset =
        drawing.channel === undefined || item.depth > 0
          ? rowInset(item, drawing)
          : { paddingLeft: SPACE.S4 + MESSAGE_SEAT };

      const workActs = chatMessageMenu({ work: workDoor(item, drawing) }).lead;

      return (
        <View style={[styles.row, mediaInset, styles.media]}>
          <HeldLeadProvider acts={workActs}>
            <ShownRun media={item.media} bleed={rowBleed(mediaInset)} drawing={drawing} />
          </HeldLeadProvider>
        </View>
      );
    }

    case TRANSCRIPT_ITEM.PAGE:
      return (
        <View style={[styles.row, rowInset(item, drawing)]}>
          <Press
            onPress={() => drawing.onOpenPage(item)}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}, ${PAGE_WORD}`}
            accessibilityHint="Opens the page"
            style={[...pageCard, styles.page]}
          >
            <SymbolView
              name={glyphSymbol(GLYPH.PAGE)}
              size={pageMark}
              tintColor={colors.TEXT_MUTED}
              accessibilityElementsHidden
            />
            <View style={{ flex: 1, gap: SPACE_OFF_GRID.S0_5 }}>
              <Text
                numberOfLines={large ? undefined : 2}
                style={{ fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "500", color: colors.TEXT }}
              >
                {item.title}
              </Text>
              <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
                {PAGE_WORD}
              </Text>
            </View>
            <SymbolView
              name={glyphSymbol(GLYPH.FOLDED)}
              size={pageChevron}
              tintColor={colors.TEXT_MUTED}
              accessibilityElementsHidden
            />
          </Press>
        </View>
      );
    case TRANSCRIPT_ITEM.CARRY_ON:
      return <CarryOnRow item={item} onToggle={drawing.onToggle} />;
    case TRANSCRIPT_ITEM.GITHUB:
      return (
        <View style={[styles.row, { paddingVertical: SPACE_OFF_GRID.S2_5 }]}>
          <GitHubLineCard
            fold={item.fold}
            open={item.open}
            copy={item.copy}
            width={rowWidth(drawing.column)}
            repository={drawing.repository}
            onToggle={() => drawing.onToggle(item)}
            onOpenLink={drawing.onOpenLink}
          />
        </View>
      );
    case TRANSCRIPT_ITEM.PULL_REQUEST:
      return (
        <View
          style={[styles.row, rowInset(item, drawing), { paddingVertical: SPACE_OFF_GRID.S1_5 }]}
        >
          <PullRequestCard
            state={item.state}
            number={item.number}
            title={item.title}
            additions={item.additions}
            deletions={item.deletions}
            acts={[
              { label: REVIEW_WORD, onPress: () => drawing.onOpenAddress(item.url) },
              ...(drawing.pullRequestActs?.(item) ?? []),
            ]}
            onOpen={
              drawing.onOpenPullRequest === undefined
                ? undefined
                : () => drawing.onOpenPullRequest?.(item)
            }
            menu={[
              copyWords === undefined
                ? []
                : [
                    {
                      label: PULL_REQUEST_MENU_WORDS.COPY_GITHUB_LINK,
                      symbol: GLYPH.LINK,
                      tone: ROW_ACTION_TONE.NEUTRAL,
                      onPress: () => copyWords(item.url),
                    },
                  ],
              drawing.onOpenPullRequest === undefined
                ? []
                : [
                    {
                      label: PULL_REQUEST_MENU_WORDS.OPEN_ON_GITHUB,
                      symbol: GLYPH.OPEN_EXTERNALLY,
                      tone: ROW_ACTION_TONE.NEUTRAL,
                      onPress: () => drawing.onOpenAddress(item.url),
                    },
                  ],
            ]}
          />
        </View>
      );
    case TRANSCRIPT_ITEM.SETUP: {
      const card = drawing.setupResult?.(item.result);

      return card === undefined ? null : (
        <View
          style={[
            styles.row,
            { paddingLeft: cardInset(item, drawing), paddingRight: SPACE.S4 },
            { paddingVertical: SPACE_OFF_GRID.S1_5 },
          ]}
        >
          {card}
        </View>
      );
    }

    case TRANSCRIPT_ITEM.CALL_MARK:
      return (
        <View style={[styles.row, { paddingVertical: SPACE_OFF_GRID.S2_5 }]}>
          <CallMarkRule mark={item} onOpenLink={drawing.onOpenLink} />
        </View>
      );
    case TRANSCRIPT_ITEM.GAP:
      return <GapRow item={item} />;
    case TRANSCRIPT_ITEM.INTRO:
      return (
        <View style={[styles.row, { paddingTop: SPACE.S6 }]}>
          <ManagerChatIntro
            name={item.name}
            face={drawing.channel?.manager}
            chief={item.chief}
            onEdit={drawing.onEditInstructions}
          />
        </View>
      );
    case TRANSCRIPT_ITEM.NOTICE:
      return (
        <View style={[styles.row, inset(item.depth), { paddingVertical: SPACE_OFF_GRID.S1_5 }]}>
          <NoticeRow
            notice={item.notice}
            width={rowWidth(drawing.column, item.depth)}
            repository={drawing.repository}
            reset={drawing.usageLimitReset}
            onToggle={() => drawing.onToggle(item)}
            onOpenLink={drawing.onOpenLink}
          />
        </View>
      );
    default: {
      const unknown: never = item;
      throw new Error(`A transcript item of no kind the list draws: ${JSON.stringify(unknown)}`);
    }
  }
}

const TranscriptRow = memo(function TranscriptRow({
  item,
  drawing,
  topmost = false,
}: {
  readonly item: TranscriptItem;
  readonly drawing: RowDrawing;
  readonly topmost?: boolean | undefined;
}) {
  const held = item.kind === TRANSCRIPT_ITEM.CALL ? drawing.heldCall?.(item.callId) : undefined;

  return <RowBody item={item} held={held} drawing={drawing} topmost={topmost} />;
});

function shownRowMedia(drawing: RowDrawing, media: readonly ShownMedia[]): readonly RowMedia[] {
  return media.flatMap((shown): readonly RowMedia[] => {
    if (shown.kind === SHOWN_MEDIA.AUDIO) return [];

    return [
      {
        kind: shown.kind === SHOWN_MEDIA.VIDEO ? VIEWED_KIND.VIDEO : VIEWED_KIND.PICTURE,
        source: shownSource(drawing, shown),
        name: shown.label,
        caption: shown.caption,
      },
    ];
  });
}

function wordsMedia(item: SaidItem, words: string, drawing: RowDrawing): readonly RowMedia[] {
  return markdownMedia(
    words,
    { repository: drawing.repository ?? null, typed: true, pictures: item.wordPictures },
    { wordPicture: (name) => wordPictureOf(drawing, item.wordPictures?.get(name)) },
  );
}

function sentMedia(item: SaidItem, drawing: RowDrawing): readonly RowMedia[] {
  return (item.pictures ?? []).map((picture) => ({
    kind: VIEWED_KIND.PICTURE,
    source: picture.url ?? saidSource(drawing, picture.pictureId),
    name: picture.name,
  }));
}

function channelMedia(
  item: SaidItem,
  origin: PictureOrigin,
  outer: PictureOrigin | undefined,
  drawing: RowDrawing,
): readonly ListedPicture[] {
  const ask = item.answer?.ask;
  const itemId = ask?.itemId;
  const doors = itemId === undefined ? undefined : drawing.chatAskMedia?.(itemId)?.doors;
  const reply = item.inbox === undefined ? undefined : drawing.inboxReply?.(item.inbox);

  const pieces =
    reply === undefined
      ? (item.placed ?? [{ kind: CHAT_PIECE.WORDS, text: item.drawn ?? item.words }])
      : [];

  return [
    ...(ask === undefined || ask.folded || doors === undefined
      ? []
      : listedPictures(optionMedia(ask.ask, doors), outer)),
    ...listedPictures(
      [...shownRowMedia(drawing, item.shown ?? []), ...sentMedia(item, drawing)],
      origin,
    ),
    ...(reply === undefined
      ? []
      : listedPictures(messageMedia(reply, { repository: drawing.repository }), outer)),
    ...listedPictures(
      pieces.flatMap((piece) =>
        piece.kind === CHAT_PIECE.PICTURES
          ? shownRowMedia(drawing, piece.pictures)
          : wordsMedia(item, piece.text, drawing),
      ),
      origin,
    ),
    ...(item.inbox === undefined
      ? listedPictures(drawing.chatAskOptions?.(item.place.row) ?? [], outer)
      : []),
  ];
}

function transcriptRowMedia(
  item: TranscriptItem,
  outer: PictureOrigin | undefined,
  drawing: RowDrawing,
): readonly ListedPicture[] {
  switch (item.kind) {
    case TRANSCRIPT_ITEM.SAID: {
      if (item.channel !== undefined && drawing.channel !== undefined) {
        const origin = channelOrigin(item, item.channel, drawing.channel);

        return channelMedia(item, origin, outer, drawing);
      }

      const said = saidByManager(item, drawing.writers?.managerName);
      const origin = saidOrigin(said, drawing.writers);
      const sent = listedPictures(sentMedia(said, drawing), origin);

      if (said.card?.open === false) return sent;

      return [
        ...sent,
        ...listedPictures(
          wordsMedia(said, said.drawn ?? said.words, drawing),
          said.card === undefined ? origin : outer,
        ),
      ];
    }

    case TRANSCRIPT_ITEM.WORDS:
      return listedPictures(
        markdownMedia(item.words, { repository: drawing.repository ?? null, quoteLines: true }, {}),
        outer,
      );
    case TRANSCRIPT_ITEM.MEDIA:
      return listedPictures(shownRowMedia(drawing, item.media), outer);
    case TRANSCRIPT_ITEM.CALL:
      return listedPictures(
        [
          ...(item.open ? shownRowMedia(drawing, item.answered) : []),
          ...(item.thread === undefined || !item.postsAsk
            ? []
            : (drawing.threadAskOptions?.(item.thread) ?? [])),
        ],
        outer,
      );
    default:
      return [];
  }
}

export type OlderPages = {
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRead: () => void;
  readonly onRetry: () => void;
};

function OlderRow({ older }: { readonly older: OlderPages }) {
  const colors = useColors();
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SPINNER, older.reading);

  if (older.reading) {
    return (
      <View style={styles.older}>
        <ActivityIndicator
          size="small"
          color={colors.TEXT_MUTED}
          accessibilityLabel={GAP_WORDS.READING}
        />
      </View>
    );
  }

  if (!older.failed) return null;

  return (
    <View style={styles.older}>
      <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
        {OLDER_WORDS.FAILED}
      </Text>
      <NativeButton label={OLDER_WORDS.RETRY} look={BUTTON_LOOK.BORDERED} onPress={older.onRetry} />
    </View>
  );
}

export const GAP_STANDING = {
  WAITING: "waiting",
  READING: "reading",
  FAILED: "failed",
} as const;

export type GapStanding = (typeof GAP_STANDING)[keyof typeof GAP_STANDING];

export interface GapReads {
  readonly standing: (before: GapCursor) => GapStanding;
  readonly onRead: (before: GapCursor) => void;
  readonly onRetry: (before: GapCursor) => void;
}

const GapReach = createContext<{
  readonly reads: GapReads | undefined;
  readonly reached: boolean;
  readonly shown: ReadonlySet<string>;
  readonly hold: (item: TranscriptItem) => void;
}>({ reads: undefined, reached: false, shown: new Set(), hold: () => undefined });

function GapRow({
  item,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.GAP }>;
}) {
  const { before } = item;
  const colors = useColors();
  const { reads, reached, shown, hold } = useContext(GapReach);
  const onScreen = shown.has(itemKey(item));
  const standing = reads?.standing(before) ?? GAP_STANDING.WAITING;
  const readsNow = useRef(reads);
  useEffect(() => {
    readsNow.current = reads;
  }, [reads]);

  useEffect(() => {
    if (reached && onScreen) readsNow.current?.onRead(before);
  }, [reached, onScreen, before]);

  if (standing === GAP_STANDING.FAILED) {
    return (
      <View style={styles.older}>
        <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
          {OLDER_WORDS.FAILED}
        </Text>
        <NativeButton
          label={OLDER_WORDS.RETRY}
          look={BUTTON_LOOK.BORDERED}
          onPress={() => reads?.onRetry(before)}
        />
      </View>
    );
  }

  const words = standing === GAP_STANDING.READING ? GAP_WORDS.READING : GAP_WORDS.WAITING;

  return (
    <Press
      onPress={() => {
        hold(item);
        reads?.onRead(before);
      }}
      disabled={standing === GAP_STANDING.READING}
      accessibilityRole="button"
      accessibilityLabel={words}
      accessibilityHint={GAP_WORDS.HINT}
      accessibilityState={{ busy: standing === GAP_STANDING.READING }}
      hitSlop={LINE_REACH}
      style={styles.older}
    >
      <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>{words}</Text>
    </Press>
  );
}

type AgentTranscriptProps = Omit<RowDrawing, "column" | "onPickReaction" | "onHoldReaction"> & {
  readonly items: readonly TranscriptItem[];
  readonly head: ReactNode;
  readonly empty?: EmptyStateProps | undefined;
  readonly older?: OlderPages | undefined;
  readonly gaps?: GapReads | undefined;
  readonly sending?: ReadonlySet<string> | undefined;
  readonly reveal?: TranscriptReveal | undefined;
  readonly onRowsShown?: ((items: readonly TranscriptItem[]) => void) | undefined;
  readonly onDrawn?: (() => void) | undefined;
  readonly bar?: number | undefined;
  readonly asking?: TranscriptAsking | undefined;
};

export type TranscriptAsking = {
  readonly messageId: string;
  readonly head: { readonly glyph: Glyph; readonly words: string };
};

function asksAt(item: TranscriptItem, messageId: string | undefined): boolean {
  return item.kind === TRANSCRIPT_ITEM.SAID && item.place.row === messageId;
}

type HandedDrawing = Omit<RowDrawing, "column" | "placeCall" | "onPickReaction" | "onHoldReaction">;

const PRESS_NAME = /^on[A-Z]/;

type DrawingField = keyof HandedDrawing;

type RowPress = (...pressed: readonly unknown[]) => void;

function isPress(field: DrawingField): boolean {
  return PRESS_NAME.test(field);
}

function fieldsOf(drawing: HandedDrawing): readonly DrawingField[] {
  return Struct.keys(drawing);
}

function keptDrawing(held: HandedDrawing, next: HandedDrawing): HandedDrawing {
  const fields = new Set([...fieldsOf(held), ...fieldsOf(next)]);

  const same = [...fields].every((field) =>
    isPress(field)
      ? (held[field] === undefined) === (next[field] === undefined)
      : held[field] === next[field],
  );

  return same ? held : next;
}

function useRowDrawing(
  drawing: HandedDrawing,
  column: number,
  placeCall: NonNullable<RowDrawing["placeCall"]>,
  onPickReaction: NonNullable<RowDrawing["onPickReaction"]>,
  onHoldReaction: NonNullable<RowDrawing["onHoldReaction"]>,
  letGo: (item: TranscriptItem) => void,
): RowDrawing {
  const handed = useRef(drawing);
  useLayoutEffect(() => {
    handed.current = drawing;
  });

  const kept = useKept(drawing, keptDrawing);

  return useMemo(() => {
    const fields = fieldsOf(kept).map((field) => {
      const value = kept[field];

      if (!isPress(field) || value === undefined) return [field, value] as const;

      const press: RowPress = (...pressed) => {
        if (field === "onToggle") {
          buzz(BUZZ.SELECTION);
          // SAFETY: a row's toggle is pressed with the row it opens or closes (`RowDrawing["onToggle"]`).
          letGo(pressed[0] as TranscriptItem);
        }

        // SAFETY: a field named as a press holds a press, or nothing where it is not offered.
        const current = handed.current[field] as RowPress | undefined;

        current?.(...pressed);
      };

      return [field, press] as const;
    });

    // SAFETY: every field is the kept drawing's own, each press standing in for the one of its name.
    const row: RowDrawing = {
      ...(Object.fromEntries(fields) as HandedDrawing),
      column,
      placeCall,
      onPickReaction,
      onHoldReaction,
    };

    return row;
  }, [kept, column, placeCall, onPickReaction, onHoldReaction, letGo]);
}

export type TranscriptReveal =
  | { readonly callId: string; readonly serial: number }
  | { readonly messageId: string; readonly serial: number };

type LandedRow = { readonly key: string; readonly serial: number };

const Landed = createContext<LandedRow | undefined>(undefined);

const RowLifts = createContext<Lifts>(new Map());

const TranscriptCell = memo(function TranscriptCell({
  item,
  drawing,
  topmost,
}: {
  readonly item: TranscriptItem;
  readonly drawing: RowDrawing;
  readonly topmost: boolean;
}) {
  const landed = useContext(Landed);
  const lifts = useContext(RowLifts);
  const key = itemKey(item);
  const lift = item.kind === TRANSCRIPT_ITEM.SAID ? lifts.get(item.place.row) : undefined;
  const row = <TranscriptRow item={item} drawing={drawing} topmost={topmost} />;

  return (
    <RecycledRow value={key}>
      {landed !== undefined && key === landed.key ? (
        <LandedWash key={landed.serial} edges={landedEdges(item, drawing)}>
          {row}
        </LandedWash>
      ) : lift !== undefined ? (
        <Lifted key={key} lift={lift}>
          {row}
        </Lifted>
      ) : (
        row
      )}
    </RecycledRow>
  );
});

function revealedIndex(items: readonly TranscriptItem[], reveal: TranscriptReveal): number {
  if ("callId" in reveal) {
    return items.findIndex(
      (item) => item.kind === TRANSCRIPT_ITEM.CALL && item.callId === reveal.callId,
    );
  }

  const said = items.findIndex(
    (item) => item.kind === TRANSCRIPT_ITEM.SAID && item.place.row === reveal.messageId,
  );

  return said >= 0 ? said : items.findIndex((item) => item.place.message === reveal.messageId);
}

const LANDED_MS = { HOLD: 1200, FADE: 460 } as const;

const LANDED_ALPHA = "2e";

type LandedEdges = { readonly top: number; readonly bottom: number };

const ROW_EDGES: LandedEdges = { top: SPACE.S1, bottom: SPACE.S1 };

function landedEdges(item: TranscriptItem, drawing: RowDrawing): LandedEdges {
  if (item.kind !== TRANSCRIPT_ITEM.SAID) return ROW_EDGES;

  const inChannel = item.channel !== undefined && drawing.channel !== undefined;

  if (item.card !== undefined && !inChannel) {
    return { top: CARD_GAP, bottom: SPACE.S1 };
  }

  const opens =
    inChannel || drawing.look === TRANSCRIPT_LOOK.BUBBLES
      ? !item.joinsAbove
      : lineOpens(saidByManager(item, drawing.writers?.managerName));

  return {
    top: opens ? LAYOUT_SIZE.MESSAGE.WRITER_GAP : LAYOUT_SIZE.MESSAGE.RUN_GAP,
    bottom: 0,
  };
}

function LandedWash({
  edges,
  children,
}: {
  readonly edges: LandedEdges;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const [light] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const fade = Animated.timing(light, {
      toValue: 0,
      delay: LANDED_MS.HOLD,
      duration: reduceMotion ? 0 : LANDED_MS.FADE,
      useNativeDriver: true,
    });

    fade.start();

    return () => fade.stop();
  }, [light, reduceMotion]);

  return (
    <View>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.landed,
          edges,
          { backgroundColor: `${colors.ACCENT}${LANDED_ALPHA}`, opacity: light },
        ]}
      />
    </View>
  );
}

const REVEAL_SETTLE_MS = 600;

export function AgentTranscript({
  items,
  head,
  empty,
  older,
  gaps,
  sending,
  reveal,
  onRowsShown,
  onDrawn,
  bar,
  asking,
  ...drawing
}: AgentTranscriptProps) {
  const askingId = asking?.messageId;

  const askIndex = useMemo(
    () => (askingId === undefined ? undefined : items.findIndex((item) => asksAt(item, askingId))),
    [askingId, items],
  );

  const askIndexNow = useRef(askIndex);
  useLayoutEffect(() => {
    askIndexNow.current = askIndex;
  }, [askIndex]);
  const [askShown, setAskShown] = useState(true);
  const colors = useColors();
  const overBackground = useOverChatBackground();
  const sidesInset = useStackSideInset();
  const shownTold = useRef(onRowsShown);
  useEffect(() => {
    shownTold.current = onRowsShown;
  }, [onRowsShown]);

  const drawnTold = useRef(onDrawn);
  useEffect(() => {
    drawnTold.current = onDrawn;
  }, [onDrawn]);

  const tellDrawn = useCallback(() => drawnTold.current?.(), []);

  const [shownGaps, setShownGaps] = useState<ReadonlySet<string>>(() => new Set());

  const onShown = useCallback(
    ({
      viewableItems,
    }: {
      readonly viewableItems: readonly { readonly item: TranscriptItem }[];
    }) => {
      const items = viewableItems.map(({ item }) => item);

      const gaps = new Set(
        items.flatMap((item) => (item.kind === TRANSCRIPT_ITEM.GAP ? [itemKey(item)] : [])),
      );

      setShownGaps((was) =>
        was.size === gaps.size && [...gaps].every((gap) => was.has(gap)) ? was : gaps,
      );
      shownTold.current?.(items);
    },
    [],
  );

  const reduceMotion = useReduceMotion();
  const { bottom } = useSafeAreaInsets();
  const list = useRef<FlashListRef<TranscriptItem>>(null);
  const itemsNow = useRef(items);
  useEffect(() => {
    itemsNow.current = items;
  }, [items]);
  const keys = useMemo(() => items.map(itemKey), [items]);
  const endsAt = useRef(Number.POSITIVE_INFINITY);
  const revealTop = (bar ?? 0) + CONTENT_EDGE;
  const restingFoot = useRef<number>(CONTENT_EDGE);

  const {
    followsEnd,
    isFollowingEnd,
    scrolledTo,
    intend,
    holdEnd,
    holdRow,
    keepPlace,
    keepPlaceAsContentMoves,
    settleReveal,
    revealRow,
    rowTop,
    toLatest,
  } = useTranscriptScroll({
    list,
    keys,
    opensAtEnd: reveal === undefined,
    revealTop,
    restingFoot,
    reduceMotion,
  });

  const arrivals = useArrivals(items, followsEnd);
  const [away, setAway] = useState(false);
  const [reached, setReached] = useState(false);
  const [width, setWidth] = useState(0);
  const sides = readingSides(width);
  const column = width - sides * 2;

  const calls = useRef(new Map<string, HostInstance>());
  const sentTo = useRef<string | undefined>(undefined);
  const settled = useRef(false);

  const focusSentTo = useCallback(() => {
    settled.current = true;
    const callId = sentTo.current;
    const row = callId === undefined ? undefined : calls.current.get(callId);

    if (row === undefined) return;
    sentTo.current = undefined;
    settled.current = false;
    AccessibilityInfo.sendAccessibilityEvent(row, "focus");
  }, []);

  const [picking, setPicking] = useState<string | undefined>(undefined);
  const picked = picking === undefined ? undefined : saidAt(items, picking);
  const react = drawing.onReact;
  const [held, setHeld] = useState<ReactionSheetLook | undefined>(undefined);

  const placeCall = useCallback(
    (callId: string, row: HostInstance | null) => {
      if (row === null) {
        calls.current.delete(callId);

        return;
      }

      calls.current.set(callId, row);

      if (settled.current && sentTo.current === callId) requestAnimationFrame(focusSentTo);
    },
    [focusSentTo],
  );

  const letGo = useCallback((item: TranscriptItem) => holdRow(itemKey(item)), [holdRow]);

  const rowDrawing = useRowDrawing(drawing, column, placeCall, setPicking, setHeld, letGo);

  const origin = usePictureOrigin();

  const pictureRows = useCallback(
    () =>
      items.map((item) => ({
        key: itemKey(item),
        media: () => transcriptRowMedia(item, origin, rowDrawing),
      })),
    [items, origin, rowDrawing],
  );

  const gapReach = useMemo(
    () => ({ reads: gaps, reached, shown: shownGaps, hold: letGo }),
    [gaps, reached, shownGaps, letGo],
  );

  const roomKnown = useDockRoomKnown();
  const measured = width > 0 && roomKnown;
  const hasRows = items.length > 0;

  const [opening, setOpening] = useState<
    { readonly at: number; readonly reveal: TranscriptReveal | undefined } | undefined
  >(undefined);

  if (measured && hasRows && opening === undefined) {
    setOpening({ at: reveal === undefined ? -1 : revealedIndex(items, reveal), reveal });
  }

  const revealOpening = opening?.at ?? -1;
  const openedOn = revealOpening >= 0 ? opening?.reveal : undefined;
  const [placed, setPlaced] = useState(false);

  if (placed && !hasRows) setPlaced(false);

  const drawn = measured && (hasRows ? placed : empty?.loading !== true);

  useEffect(() => {
    if (drawn) tellDrawn();
  }, [drawn, tellDrawn]);

  const keyboard = useDockKeyboard();
  const dock = useDockRoom();
  const foot = Math.max(0, bottom - keyboard) + dock;
  const footNow = useRef(foot);
  useEffect(() => {
    footNow.current = foot;

    if (!away) restingFoot.current = foot + CONTENT_EDGE;
  }, [foot, away]);

  const barNow = useRef(bar ?? 0);
  useEffect(() => {
    barNow.current = bar ?? 0;
  }, [bar]);

  const askBounds = useCallback(() => {
    const at = askIndexNow.current;

    if (at === undefined || at < 0) return undefined;

    const layout = list.current?.getLayout(at);
    const last = list.current?.getLayout(itemsNow.current.length - 1);
    const first = list.current?.getFirstItemOffset();
    const window = list.current?.getWindowSize().height;

    return layout === undefined || last === undefined || first === undefined || window === undefined
      ? undefined
      : {
          at,
          bottom: layout.y + first + layout.height,
          end: last.y + first + last.height,
          height: layout.height,
          window,
        };
  }, []);

  const lookForAsk = useCallback(() => {
    const bounds = askBounds();

    setAskShown(
      bounds === undefined ||
        rowInView(
          bounds,
          { height: bounds.window, foot: footNow.current },
          isFollowingEnd() ? undefined : scrolledTo.current,
          ASK_SEEN_REACH,
        ),
    );
  }, [askBounds, isFollowingEnd, scrolledTo]);

  useOwnSend(items, sending, toLatest);

  const landedBelowReader = useLandedBelow(keys, away);

  const offerLatest = useOfferLatest();

  useEffect(() => {
    if (offerLatest === undefined || !away) return;
    offerLatest({ onPress: toLatest, count: landedBelowReader });

    return () => offerLatest(undefined);
  }, [offerLatest, away, toLatest, landedBelowReader]);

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
        const bounds = askBounds();

        const row = bounds === undefined ? undefined : itemsNow.current[bounds.at];

        if (bounds === undefined || row === undefined) return;
        const fits = bounds.height < bounds.window - footNow.current - ASK_SEEN_REACH;
        intend({ kind: SCROLL_EVENT.ROW_HELD, key: itemKey(row), at: undefined });
        void list.current?.scrollToIndex({
          index: bounds.at,
          viewPosition: fits ? 0 : 1,
          viewOffset: fits ? 0 : footNow.current,
          animated: !reduceMotion,
        });
      },
    });

    return () => offerAsk(undefined);
  }, [offerAsk, askingId, askGlyph, askWords, askShown, reduceMotion, intend, askBounds]);

  useEffect(() => {
    lookForAsk();
  }, [askingId, items, lookForAsk]);

  const onContentSize = useCallback(
    (_width: number, height: number) => {
      keepPlaceAsContentMoves(height, endsAt.current);
      lookForAsk();
    },
    [keepPlaceAsContentMoves, lookForAsk],
  );

  const onLoad = useCallback(() => {
    keepPlace();
    settleReveal();
    setPlaced(hasRows);
    lookForAsk();
  }, [keepPlace, settleReveal, hasRows, lookForAsk]);

  const onScrollBegin = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollBegan(PRODUCT_SCROLL_LIST.TRANSCRIPT, event);
      intend({ kind: SCROLL_EVENT.READER_DRAGGED });
      setReached(true);
    },
    [intend],
  );

  const olderNow = useRef(older);
  useEffect(() => {
    olderNow.current = older;
  }, [older]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrolledTo.current = event.nativeEvent.contentOffset.y;
      endsAt.current = scrolledFromEnd(event.nativeEvent);
      setAway(endsAt.current > LATEST_REACH);

      if (askIndexNow.current !== undefined) lookForAsk();
      const pages = olderNow.current;

      if (isFollowingEnd() || pages === undefined || pages.reading || pages.failed) return;

      if (event.nativeEvent.contentOffset.y < OLDER_REACH) pages.onRead();
    },
    [lookForAsk, isFollowingEnd, scrolledTo],
  );

  const onScrollSettled = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      intend({ kind: SCROLL_EVENT.SETTLED, fromEnd: scrolledFromEnd(event.nativeEvent) });
    },
    [intend],
  );

  const onDragEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      intend({
        kind: SCROLL_EVENT.READER_LET_GO,
        fromEnd: scrolledFromEnd(event.nativeEvent),
        coasting: (event.nativeEvent.velocity?.y ?? 0) !== 0,
      });
    },
    [intend],
  );

  const onMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScrollSettled(event);
      focusSentTo();
    },
    [onScrollSettled, focusSentTo],
  );

  const listHead = useMemo(
    () => (
      <>
        {head}
        {older === undefined ? null : <OlderRow older={older} />}
      </>
    ),
    [head, older],
  );

  const content = useMemo(
    () => [
      styles.content,
      hasRows ? undefined : styles.emptyContent,
      { paddingLeft: sides, paddingRight: sides },
      bar === undefined ? undefined : { paddingTop: bar + CONTENT_EDGE },
    ],
    [hasRows, sides, bar],
  );

  const [landed, setLanded] = useState<LandedRow | undefined>(undefined);

  const headed = head !== null;

  const renderItem = useCallback(
    ({ item, index }: { readonly item: TranscriptItem; readonly index: number }) => (
      <TranscriptCell item={item} drawing={rowDrawing} topmost={index === 0 && !headed} />
    ),
    [rowDrawing, headed],
  );

  useEffect(() => {
    if (reveal === undefined || !measured) return;

    const index = revealedIndex(itemsNow.current, reveal);
    const row = itemsNow.current[index];

    if (row === undefined) return;
    const top = rowTop(itemKey(row));
    const layout = list.current?.getLayout(index);
    const height = layout?.isHeightMeasured === true ? layout.height : undefined;
    const newest = itemsNow.current.findLastIndex((item) => item.kind === TRANSCRIPT_ITEM.SAID);

    const from = list.current?.getAbsoluteLastScrollOffset();
    const view = list.current?.getWindowSize().height;

    const wholeAtEnd =
      endsAt.current < ANCHOR_REACH &&
      top !== undefined &&
      height !== undefined &&
      from !== undefined &&
      view !== undefined &&
      top >= from + barNow.current &&
      top + height <= from + view - footNow.current;

    intend({
      kind: SCROLL_EVENT.ROW_REVEALED,
      key: itemKey(row),
      beforeNewest: index < newest,
      wholeAtEnd,
    });

    if ("callId" in reveal) {
      sentTo.current = reveal.callId;
      settled.current = false;
    } else setLanded({ key: itemKey(row), serial: reveal.serial });

    const frame =
      wholeAtEnd || reveal === openedOn ? undefined : requestAnimationFrame(() => revealRow(index));

    const settling = setTimeout(focusSentTo, reduceMotion ? 0 : REVEAL_SETTLE_MS);

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(settling);
    };
  }, [reveal, openedOn, measured, reduceMotion, focusSentTo, rowTop, revealRow, intend]);

  return (
    <SafeAreaView
      edges={sidesInset ? NO_EDGES : SIDE_EDGES}
      style={[styles.list, { backgroundColor: overBackground ? "transparent" : colors.GROUND }]}
    >
      <View
        style={styles.list}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width);

          holdEnd();
        }}
      >
        {measured ? (
          <ThreadPicturesProvider rows={pictureRows}>
            <GapReach value={gapReach}>
              <Landed value={landed}>
                <RowLifts value={arrivals.lifts}>
                  <KeyboardDockScroll
                    follows={followsEnd}
                    arrivals={arrivals.count}
                    style={styles.list}
                  >
                    <FlashList
                      key={hasRows ? LIST_HOLDS.ROWS : LIST_HOLDS.EMPTY}
                      ref={list}
                      style={hasRows && !placed ? styles.unplaced : undefined}
                      data={items}
                      keyExtractor={itemKey}
                      getItemType={transcriptItemType}
                      renderItem={renderItem}
                      ListHeaderComponent={listHead}
                      ListEmptyComponent={
                        empty === undefined || hasRows ? undefined : (
                          <InlineHost style={styles.emptyHost}>
                            <EmptyState {...empty} />
                          </InlineHost>
                        )
                      }
                      contentContainerStyle={content}
                      contentInsetAdjustmentBehavior={bar === undefined ? "automatic" : "never"}
                      initialScrollIndex={
                        !hasRows ? undefined : revealOpening >= 0 ? revealOpening : items.length - 1
                      }
                      initialScrollIndexParams={
                        revealOpening >= 0
                          ? { viewOffset: -revealTop }
                          : { viewOffset: OPEN_PAST_NEWEST }
                      }
                      maintainVisibleContentPosition={followsEnd ? DOCK_HOLDS_END : HOLDING_PLACE}
                      keyboardDismissMode="interactive"
                      keyboardShouldPersistTaps="handled"
                      onScroll={onScroll}
                      onScrollBeginDrag={onScrollBegin}
                      onContentSizeChange={onContentSize}
                      onLoad={onLoad}
                      onScrollEndDrag={onDragEnd}
                      onMomentumScrollEnd={onMomentumEnd}
                      scrollEventThrottle={64}
                      onViewableItemsChanged={onShown}
                      accessibilityLabel="Transcript"
                    />
                  </KeyboardDockScroll>
                </RowLifts>
              </Landed>
            </GapReach>
          </ThreadPicturesProvider>
        ) : null}
        {react === undefined ? null : (
          <ChatReactionPickSheet
            picking={
              picking === undefined
                ? undefined
                : { messageId: picking, reactions: picked?.reactions ?? [] }
            }
            react={react}
            onDone={() => setPicking(undefined)}
          />
        )}
        <ReactionSheet look={held} onDismiss={() => setHeld(undefined)} />
      </View>
    </SafeAreaView>
  );
}

export { type RowDrawing, TranscriptRow };
