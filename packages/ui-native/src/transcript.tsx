// transcript.tsx -- an agent's transcript as the iPhone draws it: the app's one React Native list, lazy, anchored at its newest row, its rows the panel's anatomy in the brand's inks.

import { CUT_PART_WORDS, THOUGHT_LINE } from "@repo/features/agent-parts";
import { AGENT_TODO_STATUS, type AgentTodoStatus } from "@repo/features/agent-wire";
import type { EmojiGroup } from "@repo/features/emoji-model";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import type { LinkStanding } from "@repo/features/link-standing-model";
import {
  MANAGER_CHAT_REACTION,
  type ManagerChatReactionCount,
  type ManagerChatReactionPress,
  reactionOfEmoji,
} from "@repo/features/manager-chat-live";
import {
  CHAT_ADD_REACTION_WORDS,
  CHAT_EDIT_WORDS,
  CHAT_REACTION_PICKER_WORDS,
  CHAT_THREAD_WORDS,
  chatReactionCard,
  chatReactionEmoji,
  chatReactionWords,
  chatWorkWords,
  MANAGER_CHAT_REACTION_FACES,
} from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ReplyButtonLink } from "@repo/features/reply-button-wire";
import { workingTime } from "@repo/features/time-format";
import type { SentWords } from "@repo/features/tool-call-model";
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
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilitySize, useReduceMotion, useScaledSize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { CALL_GROUP_EDGE, CallGroup } from "./call-group.js";
import { CallMarkRule } from "./call-mark.js";
import { NewRule, ThreadReplies, ThreadRule } from "./channel-row.js";
import { ChipMarkView } from "./chip-mark.js";
import { CHIP_MARK } from "./chip-mark-model.js";
import { LATEST_REACH, useLandedBelow, useOfferLatest } from "./dock-latest.js";
import { EmptyState, type EmptyStateProps, TRY_AGAIN_WORDS } from "./empty-state.js";
import { FileChip } from "./file-chip.js";
import { GitHubLineCard } from "./github-line-card.js";
import { useDockKeyboard, useDockRoom, useDockRoomKnown } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { type HeldCall, HeldCallBody } from "./held-call.js";
import {
  CardMenu,
  CopyWordsMenu,
  type HeldAct,
  HeldLeadProvider,
  HeldMenu,
  MessageMenu,
  MessageWords,
  PictureOriginProvider,
  PictureSetProvider,
  TurnActs,
  useCopyWords,
  useMessageGround,
} from "./held-menu.js";
import { emojiIndex, IconPickerEmojiSheet } from "./icon-picker-emoji.js";
import { InlineHost } from "./inline-host.js";
import { useKept } from "./kept.js";
import { ROW_ACTION_TONE } from "./list-row.js";
import {
  MARKDOWN_LOOK,
  Markdown,
  type MarkdownWordPicture,
  Picture,
  QUOTE_INSET,
  Quote,
} from "./markdown.js";
import { AgentTile, IntegrationMark, ManagerFace, WorkingMark } from "./marks.js";
import { MediaCaption } from "./media-caption.js";
import { MEDIA_BOUNDS } from "./media-frame.js";
import {
  FaceHost,
  MESSAGE_SEAT,
  type MessageFaces,
  MessageRow,
  SenderFace,
  SenderPress,
} from "./message-row.js";
import { NativeText as Text } from "./native-text.js";
import { PictureSet } from "./picture-set.js";
import { LoaderImage, PICTURE_FIT, type PictureRef, usePictureRef } from "./picture-source.js";
import { Press } from "./press.js";
import { type PullRequestAct, PullRequestCard } from "./pull-request-card.js";
import { ReactionChips } from "./reaction-chips.js";
import { ReactionSheet, type ReactionSheetLook } from "./reaction-sheet.js";
import { RecycledRow, useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import type { MessageReminded } from "./reminder-mark.js";
import { CHOICE_MARK, type LongPressGroup, SUBMENU_LOOK } from "./row-menu-model.js";
import type { SuggestionLook } from "./suggestion-look.js";
import { MessageAnswer, MessageBody, type MessageParts } from "./thread-page.js";
import { useTickingNow } from "./ticking-now.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, RADIUS, READING_WIDTH, SPACE } from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { MONOSPACE_FONT, ROLE_SIZE } from "./tokens/type.js";
import { CALL_SYMBOL } from "./transcript-look.js";
import {
  CALL_GROUP_PLACE,
  CALL_STANDING,
  CARD_LEAD,
  type CallGroupPlace,
  type CallStanding,
  type CardLead,
  type ChatInboxReply,
  type ChatSender,
  type EndPress,
  type GapCursor,
  type OriginPart,
  RULE_LOOK,
  type SaidCard,
  type SaidFile,
  type SaidHead,
  type SaidPicture,
  SHOWN_MEDIA,
  type ShownMedia,
  standsUnderWriter,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
  type TranscriptPlace,
  type TurnHead,
} from "./transcript-model.js";
import { NoticeRow, type UsageLimitReset } from "./transcript-notice.js";
import { TurnEndLine } from "./turn-end-line.js";
import { type UndeliveredLine, UndeliveredMark } from "./undelivered-mark.js";
import { Video } from "./video.js";

/** Who the reader's own line is from, as a picture's viewer names it. */
const SENT_BY_YOU = "You";

/** How far a row a fold or a group holds stands in, for each step it is held. */
const DEPTH_INSET = 18;

/** How near its newest row, as a share of the list's height, the reader stands for a row that lands to be scrolled into view, as FlashList's chat lists keep their end. */
const AUTOSCROLL_SHARE = 0.1;

/** How the list keeps its place as rows land while it follows its end: opening at its newest row, keeping it in view as rows land while the reader stands near it, and leaving the row the reader reads where it stood as an older page lands before the oldest row, as FlashList's chat lists do. */
const FOLLOWING_END = {
  startRenderingFromBottom: true,
  autoscrollToBottomThreshold: AUTOSCROLL_SHARE,
  animateAutoScrollToBottom: false,
} as const;

/** The same without scrolling to the end as rows land, while a row the reader opened stands where they pressed it. */
const HOLDING_PLACE = { startRenderingFromBottom: true } as const;

/** How far past its newest row's top the list opens, which the scroll view clamps to its end: as far as any row could stand, so a newest row taller than the screen opens at its end rather than its top. */
const OPEN_PAST_NEWEST = Number.MAX_SAFE_INTEGER;

/** The safe area's edges the list stands inside: its sides, since the bar over it and the dock under it hold its top and its foot. */
const SIDE_EDGES = ["left", "right"] as const;

/** Which list stands: the one of rows, or the one holding the empty state alone, each mounted afresh, so a list whose rows land after it first stood, as a transcript's do once read, mounts with them and opens at its newest from its first frame (`initialScrollIndex`, which FlashList reads only as it mounts). */
const LIST_HOLDS = { ROWS: "rows", EMPTY: "empty" } as const;

/** How near its newest row the list stands to keep it in view as rows land, in points. */
const ANCHOR_REACH = 48;

/** Where a call stands, as VoiceOver hears it after the call's line, its mark saying it on screen. */
const CALL_STANDING_HEARD = {
  [CALL_STANDING.RUNNING]: "Working",
  [CALL_STANDING.FAILED]: "Failed",
  [CALL_STANDING.DONE]: "Done",
} as const satisfies Record<CallStanding, string>;

/** What a call that ended with no outcome known is heard as, in Done's place, as its line wears no check (`endStanding`). */
const ENDED_HEARD = "Ended";

/** What a call held for the reader's answer is heard as, in its standing's place. */
const HELD_HEARD = "Waiting for your answer";

/** What a closed row is heard as, since React Native says "expanded" of an open one alone. */
const COLLAPSED_HEARD = "Collapsed";

/** What a press on a call's line, or a fold's, is heard to do. */
const CALL_HINT = "Shows or hides the call's input and output";
const SENT_HINT = "Shows or hides what it sent";
const OPENS_AGENT_HINT = "Opens the agent";
const FOLD_HINT = "Shows or hides the steps it holds";
const THOUGHT_HINT = "Shows or hides the whole thought";

/** What a press on a carry-on's line is heard to do, as the panel's line hints it. */
const CARRY_ON_HINT = "Shows or hides what the agent was sent";

/** What a press on a worker's row is heard to do: open its page, or, where it opens none, show its task and answer. */
const WORKER_HINT = {
  OPENS: "Opens the subagent",
  FOLDS: "Shows or hides the subagent's task and answer",
} as const;

/** How far a row's press reaches past its line, above and below, so a 28 pt line takes a press across the system's least target, 44 pt. */
const LINE_REACH = { top: 8, bottom: 8 } as const;

/** What a page's card says it opens. */
const PAGE_WORD = "Page";

/** What a pull request's card offers first: its page on GitHub. */
const REVIEW_WORD = "Review";

/** What a pull request card's long press offers, as the panel's pull request row's right-click names them. */
const PULL_REQUEST_MENU_WORDS = {
  COPY_GITHUB_LINK: "Copy GitHub link",
  OPEN_ON_GITHUB: "Open on GitHub",
} as const;

/** How near its oldest row the reader scrolls before the page older than it is read, in points. */
const OLDER_REACH = 400;

/** What stands over the oldest row where the page older than it could not be read, and what reads it again, as the panel says them. */
const OLDER_WORDS = {
  FAILED: "Earlier messages could not be read.",
  RETRY: TRY_AGAIN_WORDS,
} as const;

/** What a gap between the messages held says while it waits for the reader to reach it, and while its messages are read (as the spinner over the oldest row is heard too), as the panel's gap says them, and what VoiceOver hears its press does. */
const GAP_WORDS = {
  WAITING: "Earlier messages",
  READING: "Reading earlier messages",
  HINT: "Reads the messages between these",
} as const;

/** How far an open call's body stands in from its row, past the row's glyph and the gap after it, so it stands under the line's words. */
const BODY_STEP = MARK_SIZE.GLYPH + SPACE.ROW - 2;

const styles = StyleSheet.create({
  chatWorking: { flexDirection: "row", alignItems: "center", paddingVertical: SPACE.ROW },
  // Note that the face stands centered where the messages' faces stand, and the seat as wide as theirs with its gap, so the chevron and words start from the words column.
  chatWorkingSeat: {
    width: MESSAGE_SEAT,
    paddingRight: GLYPH_GAP.MESSAGE,
    alignItems: "center",
  },
  chatWorkingHead: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.TIGHT * 2 },
  list: { flex: 1 },
  content: { paddingVertical: SPACE.ROW },
  // Note that while there are no rows the content fills the list, so the empty state has room to center in.
  emptyContent: { flexGrow: 1 },
  emptyHost: { flex: 1 },
  // Note that a landed row's wash stands a step in from the row's sides, rounded as a card, as the panel's stands a step around the place it lights.
  landed: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    marginHorizontal: SPACE.EDGE / 2,
    borderRadius: RADIUS.CARD,
  },
  row: { paddingHorizontal: SPACE.EDGE, paddingVertical: SPACE.TIGHT },
  // Note that a message pads its sides alone, since it stands its own room over it (`MessageRow`).
  message: { paddingHorizontal: SPACE.EDGE },
  seated: { paddingLeft: MESSAGE_SEAT },
  // Note that a card a line stands in, an automation's prompt or an agent's description, spans the row under what it says it is from.
  cardRow: { gap: SPACE.TIGHT + 2, paddingTop: SPACE.MESSAGE },
  undelivered: { alignSelf: "flex-start", paddingTop: SPACE.TIGHT },
  // Note that the turn's acts stand their first glyph flush with the words above it, each glyph centered in its 44 pt target.
  turnActs: { alignSelf: "flex-start", marginStart: -(PRESS_SIZE - MARK_SIZE.GLYPH) / 2 },
  originBody: { alignSelf: "stretch", gap: SPACE.TIGHT },
  // Note that an opening card spans the row, as the panel's Prompt and Description cards span the message's measure.
  openingCard: {
    alignSelf: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.CARD,
    overflow: "hidden",
  },
  openingHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.ROW - 2,
    paddingHorizontal: SPACE.EDGE - 4,
    paddingVertical: SPACE.ROW,
  },
  openingWords: { gap: SPACE.ROW, paddingHorizontal: SPACE.EDGE - 4, paddingBottom: SPACE.ROW },
  callLine: { flexDirection: "row", alignItems: "center", gap: SPACE.ROW - 2, minHeight: 28 },
  callWords: { flex: 1, flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  wrapped: { flexWrap: "wrap" },
  failure: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.TIGHT + 2 },
  todos: { gap: SPACE.TIGHT },
  todo: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.ROW - 2 },
  todoMark: { alignItems: "center", justifyContent: "center" },
  lineHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  headChip: { flexDirection: "row", alignItems: "center", gap: 3 },
  carryOnWords: { marginLeft: MARK_SIZE.GLYPH + SPACE.ROW - 2, paddingTop: SPACE.TIGHT },
  chip: {
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.TAG,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  body: {
    marginLeft: BODY_STEP,
    gap: SPACE.TIGHT + 2,
    paddingTop: SPACE.TIGHT,
  },
  block: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.BLOCK, overflow: "hidden" },
  blockTitle: { paddingHorizontal: SPACE.ROW, paddingTop: 6 },
  blockText: { padding: SPACE.ROW, paddingTop: SPACE.TIGHT },
  media: { gap: SPACE.ROW },
  // Note that each picture or recording sizes itself by the media's one rule (`mediaFrame`), and its caption wraps at the widest one stands.
  shown: { maxWidth: MEDIA_BOUNDS.WIDTH, alignItems: "flex-start", gap: SPACE.TIGHT },
  page: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.ROW,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.CARD,
    paddingHorizontal: SPACE.EDGE - 4,
    paddingVertical: SPACE.ROW,
  },
  headLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  older: { alignItems: "center", gap: SPACE.TIGHT * 2, paddingVertical: SPACE.ROW },
  // Note that the approval card's presses stand `SPACE.CARD` in from its sides and, with this, from its top and bottom, as its calls' card stands its lines.
  heldCard: { paddingHorizontal: SPACE.CARD, paddingVertical: SPACE.TIGHT },
});

/** How far the list stands from its newest row's end, in points. */
function fromEnd({
  contentOffset,
  contentSize,
  layoutMeasurement,
  contentInset,
}: NativeScrollEvent): number {
  return contentSize.height + contentInset.bottom - (contentOffset.y + layoutMeasurement.height);
}

/** What kind of row an item stands as, which a cell is reused within. */
function itemType(item: TranscriptItem): TranscriptItem["kind"] {
  return item.kind;
}

/** An item's key in the list: its place, written out whole, since the list keys each row by a string. */
function itemKey(item: TranscriptItem): string {
  return JSON.stringify(item.place satisfies TranscriptPlace);
}

/** The reader's own newest line, a line on its way among them, by the id it is drawn under (its row's, which a line that reached a turn while it ran stands in); none where they sent none. */
function newestOwnLine(items: readonly TranscriptItem[]): string | undefined {
  return items.findLast((item) => item.kind === TRANSCRIPT_ITEM.SAID && !item.received)?.place.row;
}

/**
 * Tells `onSent` each time a line of the reader's lands as the transcript's
 * newest, as a send of theirs does: where the list lays gaps, only a line
 * on its way from this device (`sending`), since a gap's page may lay one
 * they sent elsewhere; never for the lines the transcript opens on, nor for
 * an older line of theirs becoming the newest again once a refused one is
 * deleted.
 */
function useOwnSend(
  items: readonly TranscriptItem[],
  sending: ReadonlySet<string> | undefined,
  onSent: () => void,
): void {
  const newest = newestOwnLine(items);
  const going = newest !== undefined && (sending === undefined || sending.has(newest));
  // The reader's lines already seen, so the lines the list opens on never count as sent.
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

/** The step a row stands in by, for the folds that hold it. */
function inset(depth: number): InsetResult {
  return { paddingLeft: SPACE.EDGE + depth * DEPTH_INSET };
}

/** How wide a row's own content stands, inside its sides and the steps it is held in, in a column of `column` points. */
function rowWidth(column: number, depth = 0): number {
  return column - SPACE.EDGE * 2 - depth * DEPTH_INSET;
}

/** How much further a Manager's chat's work stands in than a transcript's: its first step is the messages' words column, past their faces, as the panel's chat stands a turn's work; none for any other row. */
function chatWorkShift(item: TranscriptItem, drawing: RowDrawing): number {
  return item.place.work !== undefined && drawing.channel !== undefined
    ? MESSAGE_SEAT - DEPTH_INSET
    : 0;
}

/** How many steps further in than its card a row stands, for the folds inside the card that hold it; none outside a card. */
function stepsInCard(item: TranscriptItem): number {
  return item.group === undefined ? 0 : item.depth - item.group.depth;
}

/** How far a step's card stands in from the column's edge, where a row at the card's own depth would stand: by the steps the card is held in, a Manager's chat's work from its messages' words column, as a fold of its stands. */
function cardInset(item: TranscriptItem, drawing: RowDrawing): number {
  const depth = item.group?.depth ?? item.depth;

  // Note that a Manager's chat's own rows stand past the seat, in line with its words, as its folds and pictures stand.
  if (drawing.channel !== undefined && depth === 0) return SPACE.EDGE + MESSAGE_SEAT;

  return inset(depth).paddingLeft + chatWorkShift(item, drawing);
}

/** How wide a step's card stands, inside its hairlines (`cardInset`). */
function cardWidth(item: TranscriptItem, drawing: RowDrawing): number {
  return drawing.column - cardInset(item, drawing) - SPACE.EDGE - CALL_GROUP_EDGE * 2;
}

/** How far a row stands in: by the steps it is held in, a Manager's chat's work from its messages' words column; or, in a step's card, from the card's hairline by the card's inside and the steps it is held in past the card's own. */
function rowInset(item: TranscriptItem, drawing: RowDrawing): InsetResult {
  if (item.group !== undefined)
    return {
      paddingLeft: SPACE.CARD + stepsInCard(item) * DEPTH_INSET,
      paddingRight: SPACE.CARD,
    };

  return { paddingLeft: inset(item.depth).paddingLeft + chatWorkShift(item, drawing) };
}

/** How wide a row's own content stands, inside its sides and wherever it stands in (`rowInset`). */
function rowWidthOf(item: TranscriptItem, drawing: RowDrawing): number {
  if (item.group !== undefined)
    return cardWidth(item, drawing) - SPACE.CARD * 2 - stepsInCard(item) * DEPTH_INSET;

  return rowWidth(drawing.column, item.depth) - chatWorkShift(item, drawing);
}

/** What the press in a message's row of reactions that opens the picker over every emoji is called. */
const MORE_EMOJI = "More emoji…";

/** The reactions a message's row of reactions offers first, in the order they stand: 👍, then 👎. */
const OFFERED_REACTIONS = Object.values(MANAGER_CHAT_REACTION);

/** The group 👍 and 👎 lead the picker over every emoji in, as they lead the panel's. */
const QUICK_REACTIONS: EmojiGroup = {
  name: CHAT_REACTION_PICKER_WORDS.QUICK,
  // Note that the lead is never searched, since a search lists what the table finds, so its emoji carry no words to find them by.
  emojis: OFFERED_REACTIONS.map((kind) => ({
    emoji: MANAGER_CHAT_REACTION_FACES[kind].emoji,
    name: MANAGER_CHAT_REACTION_FACES[kind].name,
    terms: [],
    words: [],
  })),
};

/** Whether the reader gave `kind` among `reactions`. */
function reactedWith(reactions: readonly ManagerChatReactionCount[], kind: string): boolean {
  return reactions.some((reaction) => reaction.kind === kind && reaction.reacted);
}

/**
 * A chat message's reactions, as its long press menu leads with them: one
 * row of the system's palette (`SUBMENU_LOOK.QUICK_ROW`), 👍 and 👎 as
 * the panel's actions offer them, each standing chosen where the reader gave
 * it, a press giving it or taking it back, then More emoji…, which opens the
 * picker over every emoji; none where the message takes no reaction, such
 * as a line on its way.
 */
function reactionGroups(
  item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>,
  drawing: RowDrawing,
): readonly LongPressGroup[] {
  const { reactions } = item;
  const react = drawing.onReact;
  const pick = drawing.onPickReaction;

  if (reactions === undefined || react === undefined || pick === undefined) return [];
  const messageId = item.place.row;

  return [
    [
      {
        label: CHAT_ADD_REACTION_WORDS,
        symbol: GLYPH.REACT,
        look: SUBMENU_LOOK.QUICK_ROW,
        choices: OFFERED_REACTIONS.map((kind) => {
          const reacted = reactedWith(reactions, kind);
          const face = MANAGER_CHAT_REACTION_FACES[kind];

          return {
            label: face.press,
            mark: { kind: CHOICE_MARK.EMOJI, emoji: face.emoji },
            on: reacted,
            onPress: () => react({ messageId, kind, reacted: !reacted }),
          };
        }),
        actions: [
          {
            label: MORE_EMOJI,
            symbol: GLYPH.REACT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => pick(messageId),
          },
        ],
      },
    ],
  ];
}

/** The reactions a chat message was given, under it, each chip a press that gives the reader's own or takes it back; nothing where it was given none or takes none. */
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

/**
 * A member's message laid into a Manager's thread from one of its asks'
 * Inbox threads, under its writer's head, as the classic thread draws it:
 * the answer it carries, the ask's card with its picks checked, then its
 * files and its words, held for Copy message.
 */
function InboxReplyBody({
  reply,
  at,
  width,
  drawing,
}: {
  readonly reply: MessageParts;
  readonly at: number | undefined;
  readonly width: number;
  readonly drawing: RowDrawing;
}) {
  return (
    <>
      {reply.stamp === undefined &&
      reply.answered === undefined &&
      reply.values === undefined ? null : (
        <InlineHost matchContents={{ vertical: true }}>
          <MessageAnswer message={reply} />
        </InlineHost>
      )}
      <MessageMenu words={reply.words} at={at} link={undefined} more={[]} groups={[]} width={width}>
        <MessageBody
          message={reply}
          drawing={{
            repository: drawing.repository,
            onOpenLink: drawing.onOpenLink,
          }}
          width={width}
        />
      </MessageMenu>
    </>
  );
}

/**
 * What an agent showed and kept, as its row or a Manager's message draws it:
 * several pictures with no captions as one set side by side, as Messages
 * groups photos, and otherwise each alone, a recording, a sound clip, or a
 * picture with its own caption, so its caption stays under it.
 */
function ShownRun({
  media,
  drawing,
}: {
  readonly media: readonly ShownMedia[];
  readonly drawing: RowDrawing;
}) {
  if (
    media.length > 1 &&
    media.every((shown) => shown.kind === SHOWN_MEDIA.PICTURE && shown.caption === "")
  ) {
    return (
      <PictureSet
        pictures={media.map((shown, index) => ({
          key: shown.id ?? String(index),
          source: shownSource(drawing, shown),
          alt: shown.label,
          onRetry: shownRetry(drawing, shown),
        }))}
      />
    );
  }

  return media.map((shown, index) => (
    // Note that a piece's place among its call's is its identity where it was not kept: a call never reorders.
    <View key={shown.id ?? index} style={styles.shown}>
      <ShownMediaView
        shown={shown}
        source={shownSource(drawing, shown)}
        onOpenElsewhere={drawing.onOpenElsewhere}
        onRetry={shownRetry(drawing, shown)}
      />
      <MediaCaption caption={shown.caption} />
    </View>
  ));
}

/**
 * A message of a Manager's chat as a flat message (`MessageRow`): its
 * sender's face, name, and time where it opens their run, then what it
 * carried, its pictures and files, then its words, held for its menu,
 * which leads with its row of reactions, then Reply in thread where the
 * channel opens threads, the mark of words edited since it was sent run on
 * after them, then the reactions it was given, and under them the
 * summary of its thread's replies, which opens it, as the panel's channel
 * stands each message whoever sent it.
 */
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
  // Note that a line's words are drawn as marked, each picture its sender put in standing as its chip (`drawn`), while its menu copies the words sent.
  const words = item.drawn ?? item.words;
  const wordless = words.trim() === "";
  // Note that a member's message laid in from an ask's Inbox thread draws as the classic thread draws it, and a chat message carrying an ask that waits on another member stands it under its words.
  const inboxReply = item.inbox === undefined ? undefined : drawing.inboxReply?.(item.inbox);
  const chatAsk = item.inbox === undefined ? drawing.chatAsk?.(item.place.row) : undefined;
  // Note that a message's menu, and each thing it carried, ends with its reactions and then its reminder, as the panel's does.
  const reacting = [...reactionGroups(item, drawing), ...(drawing.messageGroups?.(item) ?? [])];
  const ground = useMessageGround();

  const replyAct: readonly HeldAct[] =
    thread === undefined || open === undefined
      ? []
      : [
          {
            label: CHAT_THREAD_WORDS.REPLY,
            symbol: GLYPH.REPLY_IN_THREAD,
            onPress: () => open(thread.root),
          },
        ];

  const threadAct = [...replyAct, ...turnWorkActs(item, drawing)];

  const message = (
    <MessageRow
      name={sender.name}
      face={<SenderFace sender={sender} faces={faces} size={MARK_SIZE.MESSAGE_FACE} />}
      address={sender.address}
      opens={!item.joinsAbove}
      stamp={item.stamp}
      onOpenLink={drawing.onOpenLink}
      reminded={drawing.messageReminded?.(item)}
    >
      {/* Note that a message's pictures name who sent it and when in their viewer's bar, and each of them and its files leads its long press with Reply in thread, as Messages leads a photo's with Reply, its row of reactions leading even that, and ends it with Remind me about this, so a message of files alone opens its thread, takes a reaction, and holds a reminder too. */}
      <HeldLeadProvider acts={threadAct} groups={reacting}>
        <PictureOriginProvider origin={{ by: sender.name, at: item.at }}>
          {/* Note that what the Manager showed stands over its words and before anything it carried, as the panel's chat stands it. */}
          {item.shown === undefined ? null : <ShownRun media={item.shown} drawing={drawing} />}
          <PictureSet
            atEnd={false}
            pictures={(item.pictures ?? []).map((picture) => ({
              key: picture.key,
              source: picture.url ?? saidSource(drawing, picture.pictureId),
              alt: picture.name,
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
        <InboxReplyBody reply={inboxReply} at={item.at} width={width} drawing={drawing} />
      )}
      {/* Note that a message of files alone, or of what the Manager showed alone, draws no words under them. */}
      {wordless || inboxReply !== undefined ? null : (
        <MessageMenu
          words={item.words}
          at={item.at}
          // Note that every message offers its link, the Manager's as much as a person's, as the panel's menu offers Copy link; every message leads with Reply in thread, then what the page offers every chat message, such as Edit.
          link={drawing.messageLink?.(item.place.row)}
          more={[...threadAct, ...(drawing.messageMore?.(item) ?? [])]}
          groups={reacting}
          width={width}
        >
          <View>
            {/* Note that Select text selects the words in the row itself (`MessageWords`). */}
            <MessageWords>
              {/* Note that a picture its words draw as its chip names who sent it and when in its viewer's bar, as the pictures over them do. */}
              <PictureOriginProvider origin={{ by: sender.name, at: item.at }}>
                <Markdown
                  words={words}
                  look={MARKDOWN_LOOK.CONVERSATION}
                  typed={!sender.manager}
                  repository={drawing.repository}
                  linkStanding={drawing.linkStanding}
                  onOpenLink={drawing.onOpenLink}
                  width={width}
                  wordPictures={item.wordPictures}
                  wordPicture={(name) => wordPictureOf(drawing, item.wordPictures?.get(name))}
                  after={item.edited === true ? CHAT_EDIT_WORDS.EDITED : undefined}
                />
              </PictureOriginProvider>
            </MessageWords>
          </View>
        </MessageMenu>
      )}
      {chatAsk === undefined || chatAsk === null ? null : (
        <InlineHost matchContents={{ vertical: true }}>{chatAsk}</InlineHost>
      )}
      <ChatReactionChips item={item} drawing={drawing} />
      {thread === undefined || open === undefined ? null : (
        <ThreadReplies thread={thread} faces={faces} onOpen={open} />
      )}
      <UndeliveredUnder line={drawing.undelivered?.(item.place.row)} />
    </MessageRow>
  );

  // Note that a line of no words and nothing it carried or showed offers Reply in thread on a long press of its head, since it holds nothing to hold.
  const bare =
    wordless &&
    (item.pictures ?? []).length + (item.files ?? []).length + (item.shown ?? []).length === 0;

  return (
    <View style={styles.message}>
      {bare ? (
        <HeldMenu
          acts={threadAct}
          groups={reacting}
          width={rowWidth(drawing.column)}
          ground={ground}
        >
          {message}
        </HeldMenu>
      ) : (
        message
      )}
    </View>
  );
}

/**
 * The working mark among the transcript's React Native views, in a host of
 * its own the mark's size, as the panel stands its mark in a running call's
 * row; hidden from VoiceOver, since its row says it is working.
 */
function TranscriptWorkingMark() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <InlineHost matchContents>
        <WorkingMark />
      </InlineHost>
    </View>
  );
}

/** The glyph and tone a call that ended stands at its line's end: the failed mark in danger, or round 4's check in the complete tone once it ended well (screen 3). */
const ENDED_MARK = {
  [CALL_STANDING.FAILED]: { glyph: GLYPH.FAILED, tone: STATUS_TONE.DANGER },
  [CALL_STANDING.DONE]: { glyph: GLYPH.CHECK, tone: STATUS_TONE.COMPLETE },
} as const satisfies Record<
  Exclude<CallStanding, typeof CALL_STANDING.RUNNING>,
  { readonly glyph: Glyph; readonly tone: StatusTone }
>;

/** Where a call's line says it stands at its end: where it stands, but nothing once it ended with no outcome known, as one stopped or cut off by the plan's limit (`checked`), so only a call that ended well wears the check. */
function endStanding(item: {
  readonly standing: CallStanding;
  readonly checked: boolean;
}): CallStanding | undefined {
  return item.standing === CALL_STANDING.DONE && !item.checked ? undefined : item.standing;
}

/** Where a call stands, as VoiceOver hears it, saying what its line's end mark says: Done only for one that ended well. */
function standingHeard(item: {
  readonly standing: CallStanding;
  readonly checked: boolean;
}): string {
  const standing = endStanding(item);

  return standing === undefined ? ENDED_HEARD : CALL_STANDING_HEARD[standing];
}

/** Where a call or a group stands, at its line's end: the working mark while it runs, the failed mark once it failed, and the check once it ended well; nothing where `standing` says none, as a fold that finished or a call held for the reader's answer; heard in its row's value rather than apart. */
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

/** One block of an open call's body, as its card draws it: its title, then its words in the code face, scrolling sideways. */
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

/**
 * A call's glyph at a row mark's size, the panel's own for its kind, through
 * the system's symbol view (`patches/expo-symbols@58.0.4.patch`), so a call's
 * row costs no SwiftUI host; or, for a call of an integration's tool, the
 * integration's mark, as the panel's row leads with it. Note that the mark
 * alone takes a SwiftUI host, because the symbol view tints whatever it draws
 * in one ink, which would flatten a mark in its brand's own colors.
 */
function CallGlyph({
  callKind,
  provider,
  icon,
}: {
  readonly callKind: CallKind;
  readonly provider: IntegrationProvider | undefined;
  /** What its app's icon is drawn from, once read; none while it is on its way, where it could not be read, or where its app kept none, when its kind's glyph stands in. */
  readonly icon: PictureRef | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  // Note that an icon kept by its id is read here, so its landing draws the glyph again and never its row.
  const drawn = usePictureRef(icon) ?? undefined;

  // Note that an app's icon is its own picture, drawn at the glyph's size in its place, as the panel's row wears it; its row's words name the app, so it is hidden from VoiceOver.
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

  return provider === undefined ? (
    <SymbolView
      name={glyphSymbol(CALL_SYMBOL[callKind])}
      size={size}
      tintColor={colors.TEXT_MUTED}
      accessibilityElementsHidden
    />
  ) : (
    <InlineHost style={{ width: size, height: size }}>
      <IntegrationMark provider={provider} size={size} ink={colors.TEXT_MUTED} />
    </InlineHost>
  );
}

/** The VoiceOver actions a call's row offers to open the thread or the agent its chip names, since the chip stands inside the row's one element. */
const OPEN_THREAD_ACTION = { name: "openThread", label: "Open thread" } as const;
const OPEN_AGENT_ACTION = { name: "openAgent", label: "Open agent" } as const;

/** The heading over a start's note, as the panel's quote of it is headed. */
const SENT_NOTE = "Note";

/**
 * What a call sent another agent, open under its row, as the panel's row
 * folds it open (`SentCall`): its words quoted, then a start's note quoted
 * under its heading.
 */
function SentQuotes({
  sent,
  drawing,
  row,
}: {
  readonly sent: SentWords;
  readonly drawing: RowDrawing;
  /** How wide its call's row stands (`rowWidthOf`). */
  readonly row: number;
}) {
  const colors = useColors();
  // Note that the quote's chips are held to the width inside the body's step, its rule, and its padding.
  const width = row - BODY_STEP - QUOTE_INSET;

  return (
    <>
      {sent.words === undefined ? null : (
        <Quote>
          <Markdown
            words={sent.words}
            repository={drawing.repository}
            linkStanding={drawing.linkStanding}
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
            linkStanding={drawing.linkStanding}
            onOpenLink={drawing.onOpenLink}
            width={width}
          />
        </Quote>
      )}
    </>
  );
}

/**
 * An ask's own card standing in the place of the call that posted it, in
 * SwiftUI, handing the transcript its place as the call's row would, so a
 * reader sent to the call lands on the card.
 */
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
      <InlineHost matchContents={{ vertical: true }}>{children}</InlineHost>
    </View>
  );
}

/**
 * A call's row: its kind's glyph, or its app's icon for a call on an app
 * on the reader's Mac, its verb in the full ink, what it was done to in the
 * muted one, where it ran, and where it stands; pressed, it opens on its
 * body. A call about one Inbox thread, such as a post, names
 * it by its chip, whose press alone opens the thread, as the panel's chip
 * does, and VoiceOver offers the same as one of the row's actions. A call
 * about one coding agent names it by its chip the same way, which opens the
 * agent's page; one that sent the agent words opens on them, quoted, and
 * one that sent none, such as a read or a stop, opens the agent from the
 * whole row, as the panel's row opens the agent's tab.
 */
function CallRow({
  item,
  held,
  drawing,
  onToggle,
  onOpenThread,
  placeCall,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>;
  /** The answer the agent holds the call for, where it does. */
  readonly held: HeldCall | undefined;
  /** How the media its open body holds is read and opened. */
  readonly drawing: RowDrawing;
  readonly onToggle: (item: TranscriptItem) => void;
  readonly onOpenThread: ((threadId: string) => void) | undefined;
  readonly placeCall: ((callId: string, row: HostInstance | null) => void) | undefined;
}) {
  const { callId, thread, agent } = item;

  const openThread =
    thread === undefined || onOpenThread === undefined ? undefined : () => onOpenThread(thread);

  const openAgent = agent === undefined ? undefined : () => drawing.onOpenLink(agent);
  const openChip = openThread ?? openAgent;
  const chipAction = openThread !== undefined ? OPEN_THREAD_ACTION : OPEN_AGENT_ACTION;
  const opensWhole = item.opensAgent ? openAgent : undefined;

  // Note that the row hands the transcript its press, so a reader sent to this call lands on it once the list has scrolled it into view.
  const press = useCallback(
    (row: HostInstance | null) => placeCall?.(callId, row),
    [callId, placeCall],
  );

  const colors = useColors();
  const large = useAccessibilitySize();
  // Note that at an accessibility size the line's words wrap rather than cut to a word or two.
  const lines = large ? undefined : 1;
  const { line, chip } = item;
  const subject = line.subject === undefined || line.subject === "" ? undefined : line.subject;
  // Note that the integration's mark is hidden from VoiceOver, so its name is heard in the mark's place.
  const mark = item.provider === undefined ? undefined : INTEGRATION_NAME[item.provider];
  const standing = held?.waiting === true ? HELD_HEARD : standingHeard(item);

  return (
    <View style={[styles.row, rowInset(item, drawing)]}>
      <Press
        ref={press}
        onPress={opensWhole ?? (() => onToggle(item))}
        accessibilityRole="button"
        accessibilityState={opensWhole === undefined ? { expanded: item.open } : undefined}
        accessibilityLabel={[line.verb, chip, subject, mark, item.runOn].filter(Boolean).join(" ")}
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
        // Note that a row that opens its agent whole offers no action of its own, since its press already does.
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
                { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
              ]}
            >
              <Text
                numberOfLines={lines}
                style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_BODY, fontWeight: "500" }}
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
        {/* Note that a call held for an answer is not working, so its line says so under it rather than turning. */}
        <StandingMark standing={held?.waiting === true ? undefined : endStanding(item)} />
      </Press>
      {held === undefined || heldApart(item, held) ? null : (
        <View style={styles.body}>
          {/* Note that the presses are SwiftUI's, hosted in the row at the height they draw. */}
          <InlineHost matchContents={{ vertical: true }}>
            <HeldCallBody held={held} />
          </InlineHost>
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
          {/* Note that what the body holds under its answer, such as the window a computer call read, stands after its blocks, as the panel's body ends on it. */}
          {item.answered.map((shown, index) => (
            // Note that a piece's place among its call's is its identity where it was not kept: a call never reorders.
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

/** How each to-do is marked by where it stands, and heard, as the panel's checklist marks it (`TODO_LOOK`). */
const TODO_LOOK = {
  [AGENT_TODO_STATUS.PENDING]: { glyph: GLYPH.TODO_PENDING, heard: "Pending" },
  [AGENT_TODO_STATUS.IN_PROGRESS]: { glyph: GLYPH.TODO_IN_PROGRESS, heard: "In progress" },
  [AGENT_TODO_STATUS.DONE]: { glyph: GLYPH.TODO_DONE, heard: "Done" },
} as const satisfies Record<AgentTodoStatus, { glyph: Glyph; heard: string }>;

/**
 * One to-do behind the glyph of where it stands, in the call glyph's column,
 * its words wrapping under themselves rather than under the glyph; the item
 * in progress in the ink and the rest in the muted one, a done item's words
 * muted too, as the panel's `TodoItem` draws it. The item in progress wears
 * the working mark only on the list the agent is at, since a list it wrote
 * over or stopped at is a record. Heard as one element, its words and then
 * where it stands.
 */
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

/**
 * A call carrying the agent's to-do list, as the panel's `TodosRow` draws
 * it: a call's line, the to-dos' glyph, its verb, and how far the list has
 * got ("2 of 5 done"), with where it stands at its end; pressed, it opens on
 * the checklist itself, set at the line's words as the panel hangs it under
 * the call, and the error the call ended in under it, as a call's body says it.
 */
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
            // Note that an item's place is its identity, as the panel keys it, so a write that moves an item on draws that item changing where it stands.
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

/** What a press on a to-do list's line is heard to do. */
const TODOS_HINT = "Shows or hides the to-do list";

/** What a webhook call's body is called, folded under the prompt it rode in with, and its block's title, as the panel names them. */
const WEBHOOK_BODY = { LABEL: "Webhook body", KIND: "body" } as const;

/** What each opening card is called and led by, as the panel's leads name and mark it: an automation's prompt by its zap, the task's description by its page, a worker's task by the agent's mark. */
const CARD_LOOK = {
  [CARD_LEAD.PROMPT]: { label: BRIEF_LABEL.PROMPT, glyph: GLYPH.AUTOMATION },
  [CARD_LEAD.DESCRIPTION]: { label: BRIEF_LABEL.DESCRIPTION, glyph: GLYPH.FILE_TEXT },
  [CARD_LEAD.WORKER]: { label: BRIEF_LABEL.SUBAGENT_TASK, glyph: GLYPH.AGENT },
} as const satisfies Record<CardLead, { readonly label: string; readonly glyph: Glyph }>;

/** What joins a closed card's label to its title. */
const CARD_JOIN = " · ";

/** What a part of a sender line that opens somewhere is offered to VoiceOver as, and the name its action goes by before its place in the line. */
const OPEN_WORD = "Open";
const OPEN_ACTION = "open-";

/**
 * Who sent a line, as the panel's sender line names it: an automation's
 * prompt by the automation, then what its run was about and who asked for
 * it; a line sent from a suggestion by the agent that suggested it, after
 * its lead; each joined by " · ". A part with an address opens it as a link
 * does, as an underlined word in the ink, and is offered to VoiceOver as one
 * of the line's actions, since a word inside a line is never an element of
 * its own on iOS.
 */
function OriginFrom({
  parts,
  onOpenLink,
}: {
  readonly parts: readonly OriginPart[];
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();

  // Note that each part that opens somewhere is offered by its place in the line, since two parts may read alike.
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

/**
 * The head a thread's, a comment's, a Slack message's, or a wakeup's line
 * stands under, as the panel's: who sent it where the reader did not, what
 * they did, and the chip of what they did it on, which opens the thread
 * through the app, as a call's thread chip does, or a page as a link does;
 * a wakeup's chip wears the alarm and opens nothing.
 */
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
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH - 3);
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
    <View style={styles.lineHead}>
      {sender === undefined ? null : (
        <SenderName name={sender} address={senderAddress} onOpenLink={drawing.onOpenLink} />
      )}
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
    </View>
  );
}

/** Where a turn was cut off and carried on by itself, as the panel's step: its glyph and why, a press opening the words the agent was sent under it, as a thought's fold opens. */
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

/**
 * Who sent a line, over its bubble: their name in semibold, heard as the
 * line's heading, and where it names a page (`address`), a tap that opens
 * it (`SenderPress`), as a press on the panel's sender opens their page, an
 * agent's, or a GitHub account's.
 */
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

/** A webhook call's body under the prompt it rode in with, folded under its own line, as the caller sent it. */
function OriginBody({ body }: { readonly body: string }) {
  const colors = useColors();
  const chevron = useScaledSize(MARK_SIZE.GLYPH - 3);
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

/**
 * An automation's prompt, the description an agent was handed, or the task
 * a worker was, as the panel's Prompt, Description and Subagent task cards
 * stand: closed under its label and its first line, the chevron iOS opens a
 * row by at its lead, and once a press opens it, its words and a webhook's
 * body under a head that names the label alone, since the words then say
 * their own first line. Note that the words stand in the card itself, never
 * inside its long press menu's host, which holds the head alone, so words
 * however long are laid out as the transcript's own rows are.
 */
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
  const chevron = useScaledSize(MARK_SIZE.GLYPH - 3);
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const { open } = card;
  const look = CARD_LOOK[card.lead];

  return (
    <View
      style={[
        styles.openingCard,
        { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
      ]}
    >
      <CardMenu
        words={item.words}
        link={drawing.messageLink?.(item.place.row)}
        width={rowWidth(drawing.column)}
        surface={colors.SURFACE}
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
            linkStanding={drawing.linkStanding}
            onOpenLink={drawing.onOpenLink}
            width={rowWidth(drawing.column) - (SPACE.EDGE - 4) * 2}
            wordPictures={item.wordPictures}
            wordPicture={(name) => wordPictureOf(drawing, item.wordPictures?.get(name))}
          />
          {item.body === undefined ? null : <OriginBody body={item.body} />}
        </View>
      ) : null}
    </View>
  );
}

/** A fold's chevron, leading its line: down while it stands open, else toward its words; never heard, since its line says whether it is open. */
function FoldChevron({ open }: { readonly open: boolean }) {
  const colors = useColors();
  const chevron = useScaledSize(MARK_SIZE.GLYPH - 3);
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

/** A fold's or a group's line: what it holds, counted, with the disclosure chevron iOS opens a row by. */
function FoldRow({
  item,
  onToggle,
  inset: indent,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.FOLD }>;
  readonly onToggle: (item: TranscriptItem) => void;
  /** How far in it stands. */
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

/**
 * What the agent thought, as the panel's thought draws it: the brain, then
 * "Thought" in the full ink and its first line of words in the muted one,
 * cut to the line, folded until a press opens it in place. Open, the line
 * says "Thought" alone, and its words stand under it whole in the muted
 * ink, set in to the line's words as a call's body is; while a thought its
 * page carried cut is read whole, the body says so.
 */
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

/** The mark a line of the reader's that did not go stands under its bubble at the column's trailing edge, as Messages marks one; nothing for a line that went. */
function UndeliveredUnder({ line }: { readonly line: UndeliveredLine | undefined }) {
  if (line === undefined) return null;

  return (
    <View style={styles.undelivered}>
      <InlineHost matchContents>
        <UndeliveredMark line={line} />
      </InlineHost>
    </View>
  );
}

/**
 * Who an agent's own page names its messages by, as flat messages
 * (`MessageRow`): the agent, whose turns open under its tile or a Manager's
 * face and its name, the reader, whose own lines stand under their name and
 * picture, and the pictures of the people who sent the rest.
 */
export interface TranscriptWriters {
  readonly agent: {
    readonly name: string;
    /** The provider whose harness the agent runs in, whose mark its tile wears; none where it is not known. */
    readonly harness: ModelProvider | undefined;
    /** A Manager's face, in its tile's place; none for any other agent. */
    readonly face: ManagerFaceValue | undefined;
  };
  readonly reader: { readonly name: string; readonly userId: string | undefined };
  readonly faces: MessageFaces;
}

/** What drawing the list's rows needs beyond the rows. */
interface RowDrawing {
  readonly repository: string | null | undefined;
  /** What GitHub holds of the pull request or issue a chip in the words names, as the host read it, which its chip and its long press preview say; none while unread, or where the screen reads none. */
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  /** How wide the column the rows stand in is, inside the window's safe area and the reading width, known before any row is laid out. */
  readonly column: number;
  /** Opens a link or a chip a message names, by the address it was written as, where the app draws it or in Safari. */
  readonly onOpenLink: (address: string) => void;
  readonly onToggle: (item: TranscriptItem) => void;
  /** Opens a worker's own page, its transcript, by the item of the delegation that started it; none where the screen opens no worker, when a worker's row folds open on its task and answer, as on a worker's own page. */
  readonly onOpenWorker?: ((item: WorkerItem) => void) | undefined;
  /** Opens a page the agent showed whole, by the item that names it. */
  readonly onOpenPage: (
    item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PAGE }>,
  ) => void;
  /** What a picture or a recording is drawn from, by its id: a picture the service's address and its read's headers, or a file; none while it is on its way, and `null` where it could not be read. */
  readonly mediaSource: (id: string) => PictureRef | null | undefined;
  /** Reads a picture or a recording whose bytes could not be read again, by its id. */
  readonly onRetryMedia?: ((id: string) => void) | undefined;
  /** Where a file a sent line carried was written for its chip to open, by the line's message and the file's place on it; none while it is written, and `null` where it could not be. A file the line kept no bytes of is drawn by its name and kind alone. */
  readonly fileSource?: ((message: string, key: string) => string | null | undefined) | undefined;
  /** Writes a sent line's file again where it could not be written, by the line's message and the file's place on it. */
  readonly onRetryFile?: ((message: string, key: string) => void) | undefined;
  /** Opens a recording the system's player cannot play where it plays. */
  readonly onOpenElsewhere?: (() => void) | undefined;
  /** Opens a web address in Safari, such as a pull request's page on GitHub. */
  readonly onOpenAddress: (address: string) => void;
  /** A message's address on vespin.dev by its id, which its Copy link copies; none where messages have none. */
  readonly messageLink?: ((messageId: string) => string | undefined) | undefined;
  /** What a sent line's long press or a finished turn's ⋯ offers past copying and sharing it, in the panel's order, such as Edit, Rewind conversation to here, and Fork to new agent; none where messages offer nothing more. */
  readonly messageMore?: ((item: MessageItem) => readonly HeldAct[]) | undefined;
  /** The groups a sent line's long press holds after its acts, such as Remind me about this on a Manager's chat message; none where it holds none. */
  readonly messageGroups?: ((item: MessageItem) => readonly LongPressGroup[]) | undefined;
  /** The reader's reminder on a Manager's chat thread where it came due on this message, which stands it on the attention tint with Reminder and when it was for over it; none where it did not, or no message is reminded. */
  readonly messageReminded?: ((item: MessageItem) => MessageReminded | undefined) | undefined;
  /** Opens an Inbox thread by its id, as a press on a call's thread chip asks; none where the app opens no thread from here. */
  readonly onOpenThread?: ((threadId: string) => void) | undefined;
  /** Goes on from the turn by the end line's press (`withEndLine`); none where the list offers no press there. */
  readonly onEndPress?: ((press: EndPress) => void) | undefined;
  /** Opens a pull request's own screen, as a press on its card asks; none where the app draws no screen for it. */
  readonly onOpenPullRequest?: ((item: PullRequestItem) => void) | undefined;
  /** What a pull request's card offers after Review, such as Merge where it may merge now; none where it offers nothing more. */
  readonly pullRequestActs?: ((item: PullRequestItem) => readonly PullRequestAct[]) | undefined;
  /** The answer the agent holds a call for, by the call's id; none where it holds none. */
  readonly heldCall?: ((callId: string) => HeldCall | undefined) | undefined;
  /** How a suggestion the agent wrote into its words stands, by its button and the words it was written with; every suggestion is drawn as its plain link where none is given. */
  readonly suggestion?:
    | ((link: ReplyButtonLink, words: string) => SuggestionLook | undefined)
    | undefined;
  /** Hands the transcript a call's row as it stands and as it goes, so a reader sent to the call lands on it. */
  readonly placeCall?: ((callId: string, row: HostInstance | null) => void) | undefined;
  /** That a line of the reader's did not go, by the id it is drawn under, with what mends it; none for a line that went. */
  readonly undelivered?: ((lineId: string) => UndeliveredLine | undefined) | undefined;
  /** The faces of a Manager's chat, which draws as a channel, each message headed by its sender's face and name, where the transcript is one; none for any other agent. */
  readonly channel?: MessageFaces | undefined;
  /** On an agent's own page, who its messages are written by, each line and turn headed by its writer's face and name; none in a Manager's chat (`channel`), or where the page names none, when a line's sender is named alone and a turn stands with no head. */
  readonly writers?: TranscriptWriters | undefined;
  /** The same drawing for a row standing past its turn's head (`standsUnderWriter`), its column narrower by the seat; set by the list where the page names its writers. */
  readonly seated?: RowDrawing | undefined;
  /** Opens a Manager chat message's thread, by the message it hangs on, from Reply in thread or the summary of its replies; none where the chat opens no thread, as on a thread's own page. */
  readonly onOpenChatThread?: ((root: string) => void) | undefined;
  /** The reset credit the agent's plan offers, which a usage limit's pause still standing draws as Use reset; none where it offers none. */
  readonly usageLimitReset?: UsageLimitReset | undefined;
  /** Gives the reader's reaction to a Manager chat message or takes it back, from its chips and its menu's row of reactions; none where messages take no reaction. */
  readonly onReact?: ((press: ManagerChatReactionPress) => void) | undefined;
  /** Opens the picker over every emoji for a Manager chat message, by its id, from its More emoji…; the transcript's own. */
  readonly onPickReaction?: ((messageId: string) => void) | undefined;
  /** Says who gave a Manager chat message's reaction, from a long press on its chip; the transcript's own. */
  readonly onHoldReaction?: ((look: ReactionSheetLook) => void) | undefined;
  /** On a Manager's thread's own page, what a member's message laid in from one of its asks' Inbox threads is drawn from, as the classic thread draws it: its answer, the ask's card with its picks checked at its head (`MessageAnswer`), then its files and words, read under the ask's own item's pictures (`MessageBody`); none where the page lays none in. */
  readonly inboxReply?: ((reply: ChatInboxReply) => MessageParts | undefined) | undefined;
  /** The ask a Manager chat message carries while it waits on another member, drawn under its words in SwiftUI (`HeldAsk`), by the message's id; none for a message carrying none. */
  readonly chatAsk?: ((messageId: string) => ReactNode) | undefined;
  /**
   * What stands in the place of the newest call that posted an ask on an
   * Inbox thread (`postsAsk`), by the thread's id: the ask's own card,
   * answerable in SwiftUI, set in its place by `frame`, while it waits on
   * the reader and its thread is read, and the call's `row` otherwise; none
   * where the call's row always stands.
   */
  readonly threadAsk?:
    | ((threadId: string, row: ReactNode, frame: (card: ReactNode) => ReactNode) => ReactNode)
    | undefined;
}

/** A message whose acts the transcript draws: a sent line, held for its menu, and a finished turn's foot. */
export type MessageItem = Extract<
  TranscriptItem,
  { kind: typeof TRANSCRIPT_ITEM.SAID | typeof TRANSCRIPT_ITEM.FOOT }
>;

/** A pull request an agent opened, as the transcript lists it. */
type PullRequestItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PULL_REQUEST }>;

/** A delegation to a worker, as the transcript lists it. */
type WorkerItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.WORKER }>;

/** What a picture a sent line kept by its id is drawn from, read as the agent's shown ones are; `null` for one the line names no way to, which stands as could not be read. */
function saidSource(
  drawing: RowDrawing,
  pictureId: string | undefined,
): PictureRef | null | undefined {
  return pictureId === undefined ? null : drawing.mediaSource(pictureId);
}

/** Where a sent line's file is opened from: the file the app wrote of its bytes, none while it is written, or `null` where it could not be or the list writes none, which the chip says it could not read. */
function sentFileSource(
  drawing: RowDrawing,
  message: string,
  file: SaidFile,
): string | null | undefined {
  return drawing.fileSource === undefined ? null : drawing.fileSource(message, file.key);
}

/** What writes a sent line's file again, where the transcript offers it. */
function sentFileRetry(
  drawing: RowDrawing,
  message: string,
  file: SaidFile,
): (() => void) | undefined {
  const retry = drawing.onRetryFile;

  return retry === undefined ? undefined : () => retry(message, file.key);
}

/** A picture a sent line's words name by its marker, as its chip draws it: read as the line's other pictures are, by its bytes or its id. */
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

/** What reads a picture or a recording again, by its id, where the transcript offers it. */
function retryOf(drawing: RowDrawing, id: string): (() => void) | undefined {
  const retry = drawing.onRetryMedia;

  return retry === undefined ? undefined : () => retry(id);
}

/** Where a shown piece's bytes are read from: its kept file, or none while a picture a set showed was not kept, which stands as one still on its way. */
function shownSource(drawing: RowDrawing, shown: ShownMedia): PictureRef | null | undefined {
  return shown.id === undefined ? undefined : drawing.mediaSource(shown.id);
}

/** What reads a shown piece again, where it was kept and the transcript offers it. */
function shownRetry(drawing: RowDrawing, shown: ShownMedia): (() => void) | undefined {
  return shown.id === undefined ? undefined : retryOf(drawing, shown.id);
}

/** One thing a call showed, as its kind draws it: a picture, a recording in the system's player, or a sound clip in its strip; one whose bytes could not be read offers Try again. */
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
  // Note that a clip plays from a file alone, so one held any other way stands as one that could not be read; a recording plays from its address too, as a picture draws from it.
  const played = source == null || Predicate.isString(source) ? source : null;
  // Note that what a player or a picture holds of its piece, where it stood in its playing or its size, is let go as its cell is handed another item.
  const row = useRecycledRow();

  switch (shown.kind) {
    case SHOWN_MEDIA.VIDEO:
      return (
        <Video
          key={row}
          source={source}
          label={shown.label}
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
          onRetry={onRetry}
        />
      );
  }
}

/**
 * Show work, or Hide work while it stands open under the message, where the
 * Manager's message, or the pictures it showed, opens a finished turn's work
 * (`workShown`), as the panel's message menu offers it rather than a fold
 * over the message; none where it opens none.
 */
function turnWorkActs(
  item: Extract<
    TranscriptItem,
    { kind: typeof TRANSCRIPT_ITEM.SAID | typeof TRANSCRIPT_ITEM.MEDIA }
  >,
  drawing: RowDrawing,
): readonly HeldAct[] {
  if (item.workShown === undefined) return [];

  return [
    {
      label: chatWorkWords(item.workShown),
      symbol: GLYPH.SHOW_WORK,
      onPress: () => drawing.onToggle(item),
    },
  ];
}

/**
 * The line a Manager's chat ends on while a turn runs, no row of the
 * Manager's: its face centered in the messages' faces' column, working while
 * it works and at rest while it waits on the reader, as an agent session
 * stands its status's mark; then, from the words column, what it is doing in
 * the muted ink, or the attention ink while it waits. Once the turn has done
 * work, the words are a fold as the transcript's are (`FoldRow`), its chevron
 * standing where the work's own folds stand theirs, which opens that work
 * below the line.
 */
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

  // Note that at an accessibility size the words wrap rather than cut.
  const headStyle = [styles.chatWorkingHead, large ? styles.wrapped : undefined];

  return (
    <View style={[styles.row, styles.chatWorking]}>
      <View
        style={styles.chatWorkingSeat}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {manager === undefined ? null : (
          <InlineHost style={{ width: face, height: face }}>
            <ManagerFace face={manager} size={face} working={!waiting} />
          </InlineHost>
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

/** How long a running worker has worked, beside its working mark, counted each second from when it began, as the panel's `WorkingTime` counts it. */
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

/**
 * A worker's row, as the panel's subagent row (`TranscriptSubagent`)
 * stands: one line led by the mark of the harness its model runs in, or the
 * worker's glyph where its model is not known, its job in the full ink, the
 * pair it runs on in the muted one, how long it has worked while it runs,
 * and where it stands at its end. A press opens the worker's own page,
 * where its steps and its answer are read, so it folds nothing open; a
 * native harness's subagent, whose work no page keeps, and a worker on a
 * page that opens none, fold open on the task and the answer instead, as a
 * call's row does. A failure stands under the line in the danger's ink,
 * set in under the job's words, as a call's failure stands under its line.
 */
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
        <View style={[styles.body, styles.failure]}>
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

/** The line of a Manager's chat a message stands as among `items`, by its id; none where no line of it stands. */
function saidAt(
  items: readonly TranscriptItem[],
  messageId: string,
): Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> | undefined {
  for (const item of items)
    if (item.kind === TRANSCRIPT_ITEM.SAID && item.place.row === messageId) return item;

  return undefined;
}

/** When a card's line was sent, over its card, in the time's muted ink, since a card stands under no writer's name to stand it beside. */
function SaidTime({ stamp }: { readonly stamp: string }) {
  const colors = useColors();

  return <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{stamp}</Text>;
}

/** No faces, where a page names none: each person stands by their letters. */
const NO_FACES: MessageFaces = { manager: undefined };

/**
 * A line sent to an agent on its own page as a flat message (`MessageRow`),
 * as the panel's channel stands one: who sent it, by their face and name
 * with when, where it opens their run, the reader's own under their own
 * name; then where it came from (`OriginFrom`) or what it answers
 * (`LineHead`), its pictures and files, its words, held for its menu, and a
 * webhook's body. An automation's prompt, the description an agent was
 * handed, or a worker's task stands across the row in its card instead,
 * under where it came from, as the panel's cards stand.
 */
function LineSaid({
  item,
  drawing,
}: {
  readonly item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;
  readonly drawing: RowDrawing;
}) {
  const { writers } = drawing;

  // Note that the pictures a line carried that its words name none of stand over its words, as the panel stands a message's photos: one by the media's one rule, several as a set side by side; a picture its words name stands where they name it, as its chip. A line's pictures name who sent it and when in their viewer's bar, and its other files, such as a PDF, stand under them as their chips.
  const carried = (
    <>
      <PictureOriginProvider origin={{ by: item.sender ?? SENT_BY_YOU, at: item.at }}>
        <PictureSet
          atEnd={false}
          pictures={(item.pictures ?? []).map((picture) => ({
            key: picture.key,
            source: picture.url ?? saidSource(drawing, picture.pictureId),
            alt: picture.name,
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
    </>
  );

  // Note that a card's line stands what it carried over the card, as a sent line stands it over its words, so a description's pictures stand whether or not the card is open.
  if (item.card !== undefined) {
    return (
      <View style={[styles.row, styles.cardRow]}>
        {item.from === undefined ? null : (
          <OriginFrom parts={item.from} onOpenLink={drawing.onOpenLink} />
        )}
        {item.stamp === undefined ? null : <SaidTime stamp={item.stamp} />}
        {carried}
        <OpeningCard item={item} card={item.card} drawing={drawing} />
        <UndeliveredUnder line={drawing.undelivered?.(item.place.row)} />
      </View>
    );
  }

  // Note that a line no one is named for, such as a started agent's first, whose head names who started it, stands past the seat with no head of its own.
  const name = item.received ? item.sender : (writers?.reader.name ?? SENT_BY_YOU);
  const opens = name !== undefined && !item.joinsAbove;
  const userId = item.received ? item.by : writers?.reader.userId;
  const width = rowWidth(drawing.column) - MESSAGE_SEAT;

  return (
    <View style={styles.message}>
      <MessageRow
        name={name ?? ""}
        face={
          <SenderFace
            sender={{ name: name ?? "", manager: false, userId }}
            faces={writers?.faces ?? NO_FACES}
            size={MARK_SIZE.MESSAGE_FACE}
          />
        }
        address={item.senderAddress}
        opens={opens}
        stamp={item.stamp}
        onOpenLink={drawing.onOpenLink}
      >
        {item.from === undefined ? null : (
          <OriginFrom parts={item.from} onOpenLink={drawing.onOpenLink} />
        )}
        {/* Note that a head names its sender where no name over it does, as the panel's head reads on from their name. */}
        {item.head === undefined ? null : (
          <LineHead
            head={item.head}
            sender={opens ? undefined : item.sender}
            senderAddress={item.senderAddress}
            drawing={drawing}
          />
        )}
        {carried}
        {/* Note that a line of no words, files alone or another agent's message whose words were only its head, draws no words, as the panel's draws none; a line of pictures alone draws them as their chips in its words (`drawn`), while its menu copies the words sent. */}
        {(item.drawn ?? item.words).trim() === "" ? null : (
          <MessageMenu
            words={item.words}
            at={item.at}
            // Note that a line that reached a turn under way stands in the turn's message, so it is linked by its own row's id.
            link={drawing.messageLink?.(item.place.row)}
            more={drawing.messageMore?.(item)}
            groups={drawing.messageGroups?.(item)}
            width={width}
          >
            <View>
              {/* Note that Select text selects the words in the row itself (`MessageWords`). */}
              <MessageWords>
                {/* Note that a picture its words draw as its chip names who sent it and when in its viewer's bar, as the pictures over them do. */}
                <PictureOriginProvider origin={{ by: item.sender ?? SENT_BY_YOU, at: item.at }}>
                  <Markdown
                    words={item.drawn ?? item.words}
                    look={MARKDOWN_LOOK.CONVERSATION}
                    typed
                    repository={drawing.repository}
                    linkStanding={drawing.linkStanding}
                    onOpenLink={drawing.onOpenLink}
                    width={width}
                    wordPictures={item.wordPictures}
                    wordPicture={(picture) =>
                      wordPictureOf(drawing, item.wordPictures?.get(picture))
                    }
                  />
                </PictureOriginProvider>
              </MessageWords>
            </View>
          </MessageMenu>
        )}
        {item.body === undefined ? null : <OriginBody body={item.body} />}
        <UndeliveredUnder line={drawing.undelivered?.(item.place.row)} />
      </MessageRow>
    </View>
  );
}

/**
 * The head an agent's turn opens under on its own page, as a flat message
 * opens its writer's run (`MessageRow`): the agent's tile, or a Manager's
 * face, then its name and when the turn began (`head`), its rows standing
 * past the seat under it.
 */
function TurnWriter({
  agent,
  head,
}: {
  readonly agent: TranscriptWriters["agent"];
  readonly head: TurnHead;
}) {
  return (
    <View style={styles.message}>
      <MessageRow
        name={agent.name}
        face={
          <FaceHost size={MARK_SIZE.MESSAGE_FACE}>
            <AgentTile harness={agent.harness} face={agent.face} size={MARK_SIZE.MESSAGE_FACE} />
          </FaceHost>
        }
        opens
        stamp={head.stamp}
      >
        {null}
      </MessageRow>
    </View>
  );
}

/** One of the transcript's rows, as its kind draws it. */
function RowBody({
  item,
  held,
  drawing,
}: {
  readonly item: TranscriptItem;
  /** The answer the agent holds the call it draws for, where it draws a call held for one. */
  readonly held: HeldCall | undefined;
  readonly drawing: RowDrawing;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const pageMark = useScaledSize(MARK_SIZE.WRITER);
  const pageChevron = useScaledSize(MARK_SIZE.GLYPH - 3);
  const copyWords = useCopyWords();

  switch (item.kind) {
    case TRANSCRIPT_ITEM.SAID: {
      // Note that a Manager's chat stands every message as a channel's row, whoever sent it, as the panel's chat does.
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

      return <LineSaid item={item} drawing={drawing} />;
    }

    case TRANSCRIPT_ITEM.FOOT:
      // Note that a finished turn ends on how long it worked, then the acts on its words, standing rather than on a hover, as ChatGPT's row stands under its reply.
      return (
        <View style={[styles.row, { paddingBottom: SPACE.ROW }]}>
          <Text selectable style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
            {item.words}
          </Text>
          <View style={styles.turnActs}>
            {/* Note that a line the voice said offers its words alone, as the panel's voice line does, since it is no turn to link, fork, or rewind to. */}
            <TurnActs
              words={item.copy}
              link={item.spoken === true ? undefined : drawing.messageLink?.(item.place.message)}
              more={item.spoken === true ? undefined : drawing.messageMore?.(item)}
            />
          </View>
        </View>
      );
    case TRANSCRIPT_ITEM.WORKING:
      // Note that a Manager's chat ends on a quiet line in its messages' column, never a row of the Manager's, as the panel's chat ends on it.
      if (item.chat === true) return <ChatWorkingRow item={item} drawing={drawing} />;

      // Note that the line is words alone, as the panel's Working line is, its mark left to the rows of what runs; and that an agent held for an answer says so in the attention ink, since it waits on the reader rather than working.
      return (
        <View style={[styles.row, styles.headLine, { paddingVertical: SPACE.ROW }]}>
          <Text
            style={{
              fontSize: ROLE_SIZE.ROW_LINE,
              color: item.waiting === true ? colors.ATTENTION : colors.TEXT_MUTED,
            }}
          >
            {item.words}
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
      return (
        <View style={[styles.row, { paddingVertical: SPACE.ROW }]}>
          {item.look === RULE_LOOK.NEW ? (
            <NewRule words={item.words} />
          ) : (
            <ThreadRule words={item.words} reason={item.reason} />
          )}
        </View>
      );
    case TRANSCRIPT_ITEM.WORDS:
      return (
        <View style={[styles.row, rowInset(item, drawing), { paddingVertical: SPACE.TIGHT + 2 }]}>
          <CopyWordsMenu words={item.words} width={rowWidthOf(item, drawing)}>
            <View>
              <MessageWords>
                <Markdown
                  words={item.words}
                  repository={drawing.repository}
                  linkStanding={drawing.linkStanding}
                  onOpenLink={drawing.onOpenLink}
                  suggestion={drawing.suggestion}
                  width={rowWidthOf(item, drawing)}
                />
              </MessageWords>
            </View>
          </CopyWordsMenu>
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

      // Note that the newest call that posted an ask on its thread stands as that ask's own card, answered in place, while it waits on the reader, as round 4's chat stands it, and as its row otherwise.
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
      // Note that a fold stands in its step's card, which stands where its depth stands it (`cardInset`).
      return <FoldRow item={item} onToggle={drawing.onToggle} inset={rowInset(item, drawing)} />;
    case TRANSCRIPT_ITEM.MEDIA: {
      // Note that what a Manager shows in its chat stands past its face, in line with its bubbles.
      const mediaInset =
        drawing.channel === undefined || item.depth > 0 || item.group !== undefined
          ? rowInset(item, drawing)
          : { paddingLeft: SPACE.EDGE + MESSAGE_SEAT };

      // Note that each picture's long press leads with Show work where its message opens a turn's work, since a message of pictures alone joined to the run above draws no row of its own to hold.
      const workActs = turnWorkActs(item, drawing);

      return (
        <View style={[styles.row, mediaInset, styles.media]}>
          <HeldLeadProvider acts={workActs}>
            <ShownRun media={item.media} drawing={drawing} />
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
            style={[
              styles.page,
              { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
            ]}
          >
            <SymbolView
              name={glyphSymbol(GLYPH.PAGE)}
              size={pageMark}
              tintColor={colors.TEXT_MUTED}
              accessibilityElementsHidden
            />
            <View style={{ flex: 1, gap: 2 }}>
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
      // Note that GitHub's card stands across the column at its leading edge, as the panel stands a received line, between the sent lines' bubbles.
      return (
        <View style={[styles.row, { paddingVertical: SPACE.ROW }]}>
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
        <View style={[styles.row, rowInset(item, drawing), { paddingVertical: SPACE.TIGHT + 2 }]}>
          {/* Note that the card is SwiftUI's, hosted in the row at the height it draws. */}
          <InlineHost matchContents={{ vertical: true }}>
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
              // Note that the long press offers what a press does not, as the panel's pull request row's right-click does: its GitHub link to copy, then its page on GitHub, where a press opens its own screen.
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
          </InlineHost>
        </View>
      );
    case TRANSCRIPT_ITEM.CALL_MARK:
      return (
        <View style={[styles.row, { paddingVertical: SPACE.ROW }]}>
          <CallMarkRule mark={item} onOpenLink={drawing.onOpenLink} />
        </View>
      );
    case TRANSCRIPT_ITEM.GAP:
      return <GapRow item={item} />;
    case TRANSCRIPT_ITEM.NOTICE:
      // Note that a notice stands among the rows in place, between the stretches of work it parts, as the panel keeps it.
      return (
        <View style={[styles.row, inset(item.depth), { paddingVertical: SPACE.TIGHT + 2 }]}>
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

/** The places in a step's card that close it, after which a card of its own may stand. */
const CLOSES_CARD: ReadonlySet<CallGroupPlace> = new Set([
  CALL_GROUP_PLACE.LAST,
  CALL_GROUP_PLACE.ALONE,
]);

/**
 * Whether a call's answer stands in a card of its own after its step's card,
 * as round 4's approval card stands (screen 3): a call held for the reader's
 * answer whose step's card closes on it, as the model closes it on a call
 * waiting (`inCallGroups`); else its answer stands under its line inside the
 * card. Note that the card's place decides, not the answer's waiting alone,
 * because an answer on its way still waits here after the service took the
 * call off the waiting list, and an approval card between two slices of one
 * card would split it.
 */
function heldApart(item: TranscriptItem, held: HeldCall): boolean {
  return held.waiting && item.group !== undefined && CLOSES_CARD.has(item.group.place);
}

/**
 * A row of the transcript, past its turn's seat where it stands under its
 * writer, then in its slice of its step's card where one holds it
 * (`CallGroup`), the card standing where a row at its depth stands, and a
 * call held for the reader's answer standing it in a card of its own after
 * it. Note that it is drawn again only as its item or the list's drawing
 * moves, because a working agent's transcript moves several times a second,
 * and every row on screen drawn again for each move held the JS thread
 * behind the reader's keys.
 */
const TranscriptRow = memo(function TranscriptRow({
  item,
  drawing,
}: {
  readonly item: TranscriptItem;
  readonly drawing: RowDrawing;
}) {
  // Note that an agent's own rows, its step's cards among them, stand past the seat of the head its turn opened under, which stands over its first, as a flat message's words stand past its writer's face.
  if (drawing.seated !== undefined && drawing.writers !== undefined && standsUnderWriter(item)) {
    return (
      <View>
        {item.opensTurn === undefined ? null : (
          <TurnWriter agent={drawing.writers.agent} head={item.opensTurn} />
        )}
        <View style={styles.seated}>
          <TranscriptRow item={item} drawing={drawing.seated} />
        </View>
      </View>
    );
  }

  const held = item.kind === TRANSCRIPT_ITEM.CALL ? drawing.heldCall?.(item.callId) : undefined;

  if (item.group === undefined) return <RowBody item={item} held={held} drawing={drawing} />;

  return (
    <View style={{ paddingLeft: cardInset(item, drawing), paddingRight: SPACE.EDGE }}>
      <CallGroup place={item.group.place}>
        <RowBody item={item} held={held} drawing={drawing} />
      </CallGroup>
      {held === undefined || !heldApart(item, held) ? null : (
        <CallGroup place={CALL_GROUP_PLACE.ALONE}>
          <View style={styles.heldCard}>
            {/* Note that the presses are SwiftUI's, hosted in the card at the height they draw. */}
            <InlineHost matchContents={{ vertical: true }}>
              <HeldCallBody held={held} />
            </InlineHost>
          </View>
        </CallGroup>
      )}
    </View>
  );
});

/** The pages older than the oldest row held, as the list reads them: whether one is being read, whether the last read failed, and the read. */
export type OlderPages = {
  readonly reading: boolean;
  readonly failed: boolean;
  /** Reads the page older than the oldest row held, which lands before it, as the reader scrolls up to it; nothing where the last read failed. */
  readonly onRead: () => void;
  /** Reads it again once a read failed, as Try again asks. */
  readonly onRetry: () => void;
};

/**
 * What stands over the oldest row while older pages stand: the system's
 * spinner while one is read, and where it could not be read, why, with Try
 * again, which reads it again; nothing between reads.
 */
function OlderRow({ older }: { readonly older: OlderPages }) {
  const colors = useColors();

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
      <InlineHost matchContents>
        <Button label={OLDER_WORDS.RETRY} look={BUTTON_LOOK.BORDERED} onPress={older.onRetry} />
      </InlineHost>
    </View>
  );
}

/** How the read of a gap's messages stands: waiting for the reader to reach it, under way, or refused, when the gap offers Try again. */
export const GAP_STANDING = {
  WAITING: "waiting",
  READING: "reading",
  FAILED: "failed",
} as const;

export type GapStanding = (typeof GAP_STANDING)[keyof typeof GAP_STANDING];

/** A log's gaps as the list reads them, each by where its next page is read below (`GapCursor`): how its read stands, and the read. */
export interface GapReads {
  readonly standing: (before: GapCursor) => GapStanding;
  /** Reads the gap's next page, which the host lays inside it; nothing while a read of it is out, or once one was refused, until Try again. */
  readonly onRead: (before: GapCursor) => void;
  /** Reads it again once a read was refused, as Try again asks. */
  readonly onRetry: (before: GapCursor) => void;
}

/** The gaps' reads, and whether the reader has scrolled the list themselves, before which no gap is read, so none is read as the log opens. */
const GapReach = createContext<{
  readonly reads: GapReads | undefined;
  readonly reached: boolean;
  /** The gaps on screen now, by their rows' keys (`itemKey`), which stand while each gap narrows, so a gap whose row stays on screen as its cursor moves goes on being read; only these are read as the reader reaches them. */
  readonly shown: ReadonlySet<string>;
  /** Lets the list's end go and holds the row where it stands, as a row the reader opens is held (`letGo`). */
  readonly hold: (item: TranscriptItem) => void;
}>({ reads: undefined, reached: false, shown: new Set(), hold: () => undefined });

/**
 * Where messages not read stand between those held, as the panel's "Earlier
 * messages" row: its words alone, with no spinner, as the one mark of
 * what is not read; its page read once the reader has scrolled the list and
 * the row stands on screen, or as the reader presses it, never as the log
 * opens nor while the list draws it ahead of the screen; and where the read was
 * refused, why, with Try again. Note
 * that its read's standing is the caller's, by the gap's cursor, never the
 * row's own, so a cell the list hands another gap draws that gap's.
 */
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
  // The reads as they stand now, which the row's reach reads without reading again as each read moves.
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
        <InlineHost matchContents>
          <Button
            label={OLDER_WORDS.RETRY}
            look={BUTTON_LOOK.BORDERED}
            onPress={() => reads?.onRetry(before)}
          />
        </InlineHost>
      </View>
    );
  }

  const words = standing === GAP_STANDING.READING ? GAP_WORDS.READING : GAP_WORDS.WAITING;

  // Note that a press on the gap lets the list's end go, as a drag does, so the page landing inside it leaves the reader where they pressed rather than taking them to the newest row; and that it reads it too, as any touch of the reader's in the panel's log does, so a gap standing on screen as the log opens, as an iPad's tall column stands it, never waits on a drag the reader has no need to make.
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
  /** The rows, oldest first (`transcriptItems`). */
  readonly items: readonly TranscriptItem[];
  /** What stands over the oldest row, such as the agent's head. */
  readonly head: ReactNode;
  /** The empty state that stands in the rows' place while there are none, such as a read under way. */
  readonly empty?: EmptyStateProps | undefined;
  /** The pages older than the oldest row, read as the reader scrolls up to it; none where nothing older stands. */
  readonly older?: OlderPages | undefined;
  /** The reads of the gaps among the rows (`TRANSCRIPT_ITEM.GAP`), each read as the reader scrolls to it; none where the log lays no gap. */
  readonly gaps?: GapReads | undefined;
  /** The reader's lines on their way from this device, by the id each is drawn under, which alone bring the end into view as they land, as a send does, so a line of theirs a gap's or an older page lays in never does; none where the list lays no gap, when every line of theirs that lands as the newest brings it into view. */
  readonly sending?: ReadonlySet<string> | undefined;
  /** A row to scroll into view, such as the call a held approval waits on or the message a link names, each ask a serial of its own so the same row is shown again. */
  readonly reveal?: TranscriptReveal | undefined;
  /** Told the rows on screen each time they change, so a page reads only what it shows, such as a pull request card's state or a picture's bytes. */
  readonly onRowsShown?: ((items: readonly TranscriptItem[]) => void) | undefined;
};

/** What a list's caller hands its rows: the drawing less what the list measures and places itself. */
type HandedDrawing = Omit<
  RowDrawing,
  "column" | "placeCall" | "onPickReaction" | "onHoldReaction" | "seated"
>;

/** A drawing's presses, by their names (`onOpenLink`, `onToggle`), which a row calls only as it is pressed. */
const PRESS_NAME = /^on[A-Z]/;

/** One of a drawing's fields, by its name. */
type DrawingField = keyof HandedDrawing;

/** A press as a row calls it, with what the row hands it. */
type RowPress = (...pressed: readonly unknown[]) => void;

/** Whether a drawing's field is one of its presses. */
function isPress(field: DrawingField): boolean {
  return PRESS_NAME.test(field);
}

/** The fields a drawing holds, by their names. */
function fieldsOf(drawing: HandedDrawing): readonly DrawingField[] {
  return Struct.keys(drawing);
}

/**
 * The drawing last kept, where `next` draws the same rows: every read the
 * same object, and the same presses offered, whatever each press is.
 */
function keptDrawing(held: HandedDrawing, next: HandedDrawing): HandedDrawing {
  const fields = new Set([...fieldsOf(held), ...fieldsOf(next)]);

  const same = [...fields].every((field) =>
    isPress(field)
      ? (held[field] === undefined) === (next[field] === undefined)
      : held[field] === next[field],
  );

  return same ? held : next;
}

/**
 * The drawing the list hands its rows, the same object for as long as what
 * a row draws from stands: the caller's reads (a picture's source, a held
 * call, a message's acts), each by its identity, the column's width, and
 * which of the presses are offered, with the list's own: where a call's row
 * stands, and the reaction a row opens the picker for. Each press itself is read as it is
 * pressed, from the drawing the caller handed last, so a caller's press made
 * anew on each render never draws a row again; every field named `on…` is a
 * press, so one added later is held the same way. Note that a row the reader
 * opens lets the end go (`letGo`), so the call or fold they opened stays
 * where they pressed it rather than scrolling away under the body it opens,
 * and is held there as its body lands (`holdOpened`).
 */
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

    // Note that a page naming its writers stands its agent's rows past their turn's head, in a column that much narrower, made once with the drawing rather than for each row.
    return row.writers === undefined
      ? row
      : { ...row, seated: { ...row, column: column - MESSAGE_SEAT } };
  }, [kept, column, placeCall, onPickReaction, onHoldReaction, letGo]);
}

/** A row the reader opened or closed, by its key (`itemKey`), and how far below the list's top it stood on screen as they pressed it; or a row a reveal brought into view, held at the reveal's own place (`REVEAL_POSITION`) for its height as it is laid out then. */
type OpenedRow =
  | { readonly key: string; readonly at: number }
  | { readonly key: string; readonly revealed: true };

/** A row the transcript is asked to bring into view, the ask told apart by its serial: a call's, which then takes VoiceOver's focus, or a message's, by its row's id, which is lit once as it lands (`LandedWash`). */
export type TranscriptReveal =
  | { readonly callId: string; readonly serial: number }
  | { readonly messageId: string; readonly serial: number };

/** The row a message the transcript was asked to bring into view stands in, by its key (`itemKey`), lit once as it lands, each ask its own. */
type LandedRow = { readonly key: string; readonly serial: number };

/**
 * The index of the row a reveal names, below 0 where no row is it: its
 * call's line, or its message's: the line someone said, by its row's id,
 * as a Manager's chat names each message, else the first row of the turn
 * a transcript's message is.
 */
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

/** How long a landed row's wash stands, then fades, in milliseconds: the panel's (`landed.css`'s `--ui-confirm-delay` and `--ui-duration-shape`). */
const LANDED_MS = { HOLD: 1200, FADE: 460 } as const;

/** The accent's share in a landed row's wash, as a hex color's alpha: the panel's 18%. */
const LANDED_ALPHA = "2e";

/**
 * "You landed here", as the panel lights a place a link brought the eye to
 * (`@repo/ui/landed`): a wash of the accent behind the row, standing for a
 * moment and then fading. Reduce Motion drops the fade alone, so the wash
 * still stands, still, for as long.
 */
function LandedWash({ children }: { readonly children: ReactNode }) {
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
      <Animated.View
        pointerEvents="none"
        style={[
          styles.landed,
          { backgroundColor: `${colors.ACCENT}${LANDED_ALPHA}`, opacity: light },
        ]}
      />
      {children}
    </View>
  );
}

/** How long a revealed row's scroll takes to settle at most, in milliseconds, after which its row takes VoiceOver's focus where the scroll's own end did not send it: the system's scroll animation, with room. */
const REVEAL_SETTLE_MS = 600;

/** How the list opens at a row a reveal asked for before it first stood: with the row at its top, which the reveal's own scroll then moves to its place. */
const OPEN_AT_REVEAL = { viewOffset: 0 } as const;

/** Where a revealed row stands in the screen, from its top: a little above the middle, clear of the composer docked over the foot. */
const REVEAL_POSITION = 0.35;

/**
 * An agent's transcript as one lazy list, the app's one React Native list,
 * since SwiftUI has no piece for its rows: FlashList's own chat list, which
 * opens at its newest row (`startRenderingFromBottom`), while a row that
 * lands as the reader reads back holds their place. It keeps to its newest
 * row as `@repo/ui/end-anchor` keeps a log on the panel: it opens anchored
 * there, only the reader's own drag, a row they open, or a reveal lets go,
 * and while anchored every change of its content's size or its own (a row
 * landing or growing as its words stream, a picture drawn late, the list
 * resized) takes it back to its end, which FlashList's own autoscroll does
 * only as rows land; a line the reader sends brings it into view wherever
 * they stood, just over the composer's stack, as Messages' does; a reader
 * scrolled back is offered Jump to latest, at the end of the row of capsules
 * over the composer of the dock it stands in (`useOfferLatest`).
 * Only the rows near the screen are drawn, however long the transcript runs.
 */
export function AgentTranscript({
  items,
  head,
  empty,
  older,
  gaps,
  sending,
  reveal,
  onRowsShown,
  ...drawing
}: AgentTranscriptProps) {
  const colors = useColors();
  // Note that the list is handed one callback for the rows on screen, which tells the newest one the page gave, since FlashList reads the callback it was first handed.
  const shownTold = useRef(onRowsShown);
  useEffect(() => {
    shownTold.current = onRowsShown;
  }, [onRowsShown]);

  // The gaps on screen, by their rows' keys, kept as the same set while they stand, so a scroll that shows no gap anew draws no gap again.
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
  // The rows as they stand now, which a reveal and a held row read without being asked anew as each lands.
  const itemsNow = useRef(items);
  useEffect(() => {
    itemsNow.current = items;
  }, [items]);
  // The row the reader last opened or closed, or a reveal last brought into view, held where they pressed it or the reveal lands it until they move the list themselves or it is moved for them (a send, Jump to latest, another reveal), and how far the list stood scrolled as it last moved.
  const opened = useRef<OpenedRow | undefined>(undefined);
  const scrolledTo = useRef(0);
  // How far the list stood from its end as it last moved, none known before it first moves, so a reveal whose row already stands whole in view at the end keeps following it.
  const endsAt = useRef(Number.POSITIVE_INFINITY);
  // Whether the list keeps to its newest row; it opens there, unless it opens at a row a reveal asked for, so its content settling never takes it off that row.
  const anchored = useRef(reveal === undefined);
  // Whether FlashList's own autoscroll keeps the end in view as rows land; let go as the reader opens a row, until they move the list again themselves.
  const [followsEnd, setFollowing] = useState(true);
  // Whether the list follows its end as last set, before it is drawn again with it, which a scroll settling reads (`onScrollSettled`).
  const followsNow = useRef(true);

  const setFollowsEnd = useCallback((follows: boolean) => {
    followsNow.current = follows;
    setFollowing(follows);
  }, []);

  const [away, setAway] = useState(false);
  // Whether the reader has scrolled the list themselves, before which no gap among its rows is read.
  const [reached, setReached] = useState(false);
  // The list's own width inside its view's safe area, so a wide window's rows stand centered within the reading width rather than across it.
  const [width, setWidth] = useState(0);
  const sides = Math.max(0, (width - READING_WIDTH) / 2);
  const column = width - sides * 2;

  // The calls' rows as they stand, and the call a reader was sent to whose row has not yet taken VoiceOver's focus.
  const calls = useRef(new Map<string, HostInstance>());
  const sentTo = useRef<string | undefined>(undefined);
  // Whether the scroll that brings the call sent to into view has settled, so its row, mounted after, takes the focus as it stands.
  const settled = useRef(false);

  // Note that the focus waits for the scroll that brings the call into view to settle, since a focus sent as it starts lands on a row still off screen, and a row the list had not yet drawn as it settled takes it once it stands (`placeCall`).
  const focusSentTo = useCallback(() => {
    settled.current = true;
    const callId = sentTo.current;
    const row = callId === undefined ? undefined : calls.current.get(callId);

    if (row === undefined) return;
    sentTo.current = undefined;
    settled.current = false;
    AccessibilityInfo.sendAccessibilityEvent(row, "focus");
  }, []);

  // The message whose More emoji… opened the picker over every emoji, by its id; none while the picker stands away.
  const [picking, setPicking] = useState<string | undefined>(undefined);
  const picked = picking === undefined ? undefined : saidAt(items, picking);
  const react = drawing.onReact;
  // Who gave the reaction a long press on its chip asked about; none while its sheet stands away.
  const [held, setHeld] = useState<ReactionSheetLook | undefined>(undefined);

  const placeCall = useCallback(
    (callId: string, row: HostInstance | null) => {
      if (row === null) {
        calls.current.delete(callId);

        return;
      }

      calls.current.set(callId, row);

      // Note that the row takes the focus a frame later, once it is laid out, where the scroll settled before it was drawn.
      if (settled.current && sentTo.current === callId) requestAnimationFrame(focusSentTo);
    },
    [focusSentTo],
  );

  // Where a row stands from the top of the list's content as it is drawn now, from the list's own layout of it, which counts the room a short list stands its rows under; none while it is not laid out.
  const rowTop = useCallback((key: string) => {
    const index = itemsNow.current.findIndex((item) => itemKey(item) === key);
    const layout = index < 0 ? undefined : list.current?.getLayout(index);
    const first = list.current?.getFirstItemOffset();

    return layout === undefined || first === undefined ? undefined : layout.y + first;
  }, []);

  // Note that a row the reader opens lets the end go, so the call or fold they opened stays where they pressed it rather than scrolling away under the body it opens, and where it stood on screen is kept to hold it there (`holdOpened`).
  const letGo = useCallback(
    (item: TranscriptItem) => {
      anchored.current = false;
      setFollowsEnd(false);
      const key = itemKey(item);
      const top = rowTop(key);

      opened.current = top === undefined ? undefined : { key, at: top - scrolledTo.current };
    },
    [rowTop],
  );

  const rowDrawing = useRowDrawing(drawing, column, placeCall, setPicking, setHeld, letGo);

  const gapReach = useMemo(
    () => ({ reads: gaps, reached, shown: shownGaps, hold: letGo }),
    [gaps, reached, shownGaps, letGo],
  );

  // Note that the list waits for its own width, so no row is ever laid out unbounded, and its first render, which starts from its newest row, has the rows to start from.
  // Note that it waits too for the room the dock's bar takes to be the bar's own rather than a guess, since its end stands that far over the screen's foot, and a room corrected after the list stood moved every row up under the reader as the page slid in.
  const roomKnown = useDockRoomKnown();
  const measured = width > 0 && roomKnown;
  const hasRows = items.length > 0;
  // The row a reveal already asked for as the list first stands with rows, which it opens at rather than its newest, so the list's own first scroll, which it may apply again as it settles, never takes the reader back off it; -1 where none was asked.
  // Note that it is chosen as the render that first measures the list, before the list mounts, so the list is first drawn with it.
  const [opensAtReveal, setOpensAtReveal] = useState<number | undefined>(undefined);

  if (measured && hasRows && opensAtReveal === undefined) {
    setOpensAtReveal(reveal === undefined ? -1 : revealedIndex(items, reveal));
  }

  const revealOpening = opensAtReveal ?? -1;

  const keyboard = useDockKeyboard();
  const dock = useDockRoom();
  // Note that the room under the newest row clears the bar docked over the list's foot as tall as it stands, so a composer grown by its head never covers the end of the transcript, and no more, since no tab bar stands under a conversation (`(tabs)/_layout.tsx`). While the keyboard stands, the list's own keyboard inset holds the room under the bar, since the keyboard covers the safe area and the bar stands right on it.
  // Note that a keyboard standing only partway over that room, as one an interactive drag is pulling down, takes only the part it covers, since the bar stands clear of the safe area until the keyboard rises past it.
  const foot = Math.max(0, bottom - keyboard) + dock;
  const footNow = useRef(foot);
  useEffect(() => {
    footNow.current = foot;
  }, [foot]);

  // Note that a line the reader sends brings the end into view, wherever they stood, as Messages' does, and anchors it there.
  useOwnSend(items, sending, () => {
    opened.current = undefined;
    anchored.current = true;
    setFollowsEnd(true);
    list.current?.scrollToEnd({ animated: !reduceMotion });
  });

  // Note that Jump to latest anchors the list at its end again and scrolls there, at once where the reader asked for less motion.
  const jumpToLatest = useCallback(() => {
    opened.current = undefined;
    anchored.current = true;
    setFollowsEnd(true);
    list.current?.scrollToEnd({ animated: !reduceMotion });
  }, [reduceMotion]);

  // Note that the rows landed below a reader scrolled back are counted from the rows the list held as they scrolled back, which it lets go at the newest row.
  const keys = useMemo(() => items.map(itemKey), [items]);
  const landedBelowReader = useLandedBelow(keys, away);

  // Note that the list offers Jump to latest to the dock it stands in while the reader stands scrolled back, so it stands at the end of the row of capsules over the composer rather than floating over the rows, and takes it back at the newest row or as it goes.
  const offerLatest = useOfferLatest();

  useEffect(() => {
    if (offerLatest === undefined || !away) return;
    offerLatest({ onPress: jumpToLatest, count: landedBelowReader });

    return () => offerLatest(undefined);
  }, [offerLatest, away, jumpToLatest, landedBelowReader]);

  // Note that a row the reader opened is held where they pressed it as its body lands, since the room a short list stands its rows under goes as they outgrow the window, which would carry the row up by that much, the whole of it on a short window such as the folded Duo's. The scroll view keeps the hold within its content, so a row too near the top to stay put stands as low as the content allows.
  // Note that a held row the list holds no longer, as a gap the reader pressed once its page closes it, lets the hold go: FlashList's own autoscroll follows the end again, which brings a landing row into view only where the reader stands near the end as it lands, measured then, so a page that made the list outgrow its view never pulls the reader from what they pressed; the anchor waits for where the reader's next scroll settles, as after a drag.
  const releaseGone = useCallback(() => {
    const held = opened.current;

    if (held === undefined || itemsNow.current.some((item) => itemKey(item) === held.key)) return;
    opened.current = undefined;
    setFollowsEnd(true);
  }, []);

  // Note that the rows are read for the held row as they change, not only as the content's size does, since a row leaving a list that still fits its view leaves the content's height as it stood, the patched bottom margin taking up its room.
  useEffect(() => {
    releaseGone();
  }, [items, releaseGone]);

  // Where a revealed row stands below the list's top, as FlashList's `viewPosition` places it, from its height as it is laid out now, since the height the reveal was aimed with may still have been an estimate; none while it is not laid out.
  const revealedAt = useCallback((key: string) => {
    const index = itemsNow.current.findIndex((item) => itemKey(item) === key);
    const height = index < 0 ? undefined : list.current?.getLayout(index)?.height;
    const windowHeight = list.current?.getWindowSize().height;

    return height === undefined || windowHeight === undefined
      ? undefined
      : (windowHeight - height) * REVEAL_POSITION;
  }, []);

  const holdOpened = useCallback(() => {
    const held = opened.current;
    const top = held === undefined ? undefined : rowTop(held.key);
    const at = held === undefined ? undefined : "at" in held ? held.at : revealedAt(held.key);

    if (held === undefined || top === undefined || at === undefined) {
      releaseGone();

      return;
    }

    list.current?.scrollToOffset({ offset: top - at, animated: false });
  }, [rowTop, revealedAt, releaseGone]);

  // Note that every change of the content's size takes an anchored list back to its end, since FlashList's own autoscroll scrolls once as a row lands, before the row is measured, and skips a growth that follows a scroll within 100 ms: a row growing as its words stream, a picture drawn late, or a Not delivered mark would otherwise leave the end behind the composer.
  const onContentSize = useCallback(() => {
    if (anchored.current) list.current?.scrollToEnd({ animated: false });
    else holdOpened();
  }, [holdOpened]);

  // Note that only the reader's own scroll moves the anchor, never the list's own: a drag lets it go, and where the scroll settles sets it again.
  const onScrollBegin = useCallback(() => {
    opened.current = undefined;
    anchored.current = false;
    setFollowsEnd(true);
    setReached(true);
  }, []);

  // The older pages as they stand now, which the scroll reads without being made anew for each.
  const olderNow = useRef(older);
  useEffect(() => {
    olderNow.current = older;
  }, [older]);

  // Note that only the reader's own scroll up reads an older page, never the list's as it opens at its newest row, and a read that failed waits for Try again.
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolledTo.current = event.nativeEvent.contentOffset.y;
    endsAt.current = fromEnd(event.nativeEvent);
    setAway(endsAt.current > LATEST_REACH);
    const pages = olderNow.current;

    if (anchored.current || pages === undefined || pages.reading || pages.failed) return;

    if (event.nativeEvent.contentOffset.y < OLDER_REACH) pages.onRead();
  }, []);

  // Note that a scroll settling sets the anchor only while the list follows its end, as it does once the reader moves it (`onScrollBegin`), since on Fabric every scroll the list makes itself ends in a momentum's end too (`_handleFinishedScrolling`): a reveal's, a held row's, and FlashList's own scroll to the end, queued as a page landed while it followed, which would anchor a list a reveal or an opened row let go at its end, and scroll it there as the next row is measured.
  const onScrollSettled = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!followsNow.current) return;
    anchored.current = fromEnd(event.nativeEvent) < ANCHOR_REACH;
  }, []);

  // Note that a drag let go with speed carries on in its momentum, which settles it, so the anchor stays let go until then rather than taken where the finger left, and a room or a keyboard that changes meanwhile never pulls the list back under the reader.
  const onDragEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if ((event.nativeEvent.velocity?.y ?? 0) === 0) onScrollSettled(event);
    },
    [onScrollSettled],
  );

  // The message a link brought into view, whose row is lit once.
  const [landed, setLanded] = useState<LandedRow | undefined>(undefined);

  // Note that a cell FlashList hands another item as the list scrolls keeps its views, SwiftUI's hosts among them, as Slack's and UIKit's lists reuse a cell, and only what a row's pieces hold of the item they drew is let go (`RecycledRow`), so a row scrolled in costs its new item's words rather than every view anew.
  const renderItem = useCallback(
    ({ item }: { readonly item: TranscriptItem }) => (
      <RecycledRow value={itemKey(item)}>
        <PictureSetProvider>
          {landed !== undefined && itemKey(item) === landed.key ? (
            <LandedWash key={landed.serial}>
              <TranscriptRow item={item} drawing={rowDrawing} />
            </LandedWash>
          ) : (
            <TranscriptRow item={item} drawing={rowDrawing} />
          )}
        </PictureSetProvider>
      </RecycledRow>
    ),
    [rowDrawing, landed],
  );

  // Note that a revealed row lets the anchor go, and FlashList's own autoscroll to the end with it, as a row the reader opens does, so neither a row landing at the end nor the rows over it measured as they land, as a link's earlier replies are, scrolls it away again.
  // Note that an ask made before the list has its width waits for it, since the list stands only once measured, and its scroll waits a frame, past the list's own first scroll to its newest row.
  useEffect(() => {
    if (reveal === undefined || !measured) return;

    const index = revealedIndex(itemsNow.current, reveal);
    const row = itemsNow.current[index];

    if (row === undefined) return;
    // Note that the reveal takes the list over from a row the reader opened before, and holds the row it brings into view where its scroll lands it, as a row the reader opens is held (`holdOpened`): the rows over it not yet measured stand at FlashList's estimate as the scroll is aimed, and one far taller than that, as a long brief just above a link's message, grew as it was drawn and pushed the row out of the tree below it.
    opened.current = { key: itemKey(row), revealed: true };
    anchored.current = false;
    const top = rowTop(itemKey(row));
    const layout = list.current?.getLayout(index);
    const height = layout?.isHeightMeasured === true ? layout.height : undefined;
    const newest = itemsNow.current.findLastIndex((item) => item.kind === TRANSCRIPT_ITEM.SAID);

    // Note that a row standing whole in view at the list's end, as a waiting call's, needs no scroll, so the list stays at its end and keeps following it; a row not yet measured is taken as out of view. Where the list stands is read from FlashList itself, since the list's own scroll events pause for a moment after FlashList moves it to keep the rows in view as a page lands over them, as a thread's earlier replies do.
    const from = list.current?.getAbsoluteLastScrollOffset();
    const view = list.current?.getWindowSize().height;

    const wholeAtEnd =
      endsAt.current < ANCHOR_REACH &&
      top !== undefined &&
      height !== undefined &&
      from !== undefined &&
      view !== undefined &&
      top >= from &&
      top + height <= from + view - footNow.current;

    // Note that any other reveal takes the reader off the end, so the list lets its following go, but for the newest message or a row past it, which a list opened at it stands at its end with; one that needs no scroll leaves the list anchored at its end and following it, as a scroll settling there would.
    if (wholeAtEnd) {
      anchored.current = true;
      setFollowsEnd(true);
    } else if (index < newest) setFollowsEnd(false);

    if ("callId" in reveal) {
      sentTo.current = reveal.callId;
      settled.current = false;
    } else setLanded({ key: itemKey(row), serial: reveal.serial });

    const frame = wholeAtEnd
      ? undefined
      : requestAnimationFrame(() => {
          void list.current?.scrollToIndex({
            index,
            viewPosition: REVEAL_POSITION,
            animated: !reduceMotion,
          });
        });

    // Note that a scroll that moves the list ends in its momentum's end, which sends the focus and anchors a list still following its end that it leaves there, while one that has nowhere to go, the row already in view, ends at once, so the focus is also sent once the scroll would have settled.
    const settling = setTimeout(focusSentTo, reduceMotion ? 0 : REVEAL_SETTLE_MS);

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(settling);
    };
  }, [reveal, measured, reduceMotion, focusSentTo, rowTop, setFollowsEnd]);

  // Note that the keyboard rising under a reader at the newest row brings the row up with it, as Messages' does, rather than leaving it behind the keyboard; the list's inset has already grown for it, so its end is the row clear of the bar.
  useEffect(() => {
    if (keyboard > 0 && anchored.current) list.current?.scrollToEnd({ animated: !reduceMotion });
  }, [keyboard, reduceMotion]);

  // Note that the dock's room changing under a reader at the newest row, as a queued line or a held call joins the composer's head, keeps the row clear of it, as the keyboard's rise does, since the list holds the row the reader reads where it stood rather than its end. The room the list opened against is no change, since the list opened at its end clear of it.
  const dockWas = useRef(dock);

  useEffect(() => {
    if (dock === dockWas.current) return;
    dockWas.current = dock;

    if (anchored.current) list.current?.scrollToEnd({ animated: false });
  }, [dock]);

  // Note that the rows stand inside the list's own view's safe area at its sides, measured natively where it stands rather than read from the window's, so they stay clear of a rail the system draws there, as the folded iPhone Duo's, and rewrap to the width left them where a column stands over the list's side, as an iPad's thread column stands over a Manager's chat, whose rows otherwise stood at the chat's whole width, cut under the thread.
  return (
    <SafeAreaView edges={SIDE_EDGES} style={[styles.list, { backgroundColor: colors.GROUND }]}>
      <View
        style={styles.list}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width);

          // Note that the list resized under a reader at its end keeps the end in view, as an iPad's page column narrows once the split view stands its sidebar and list beside it and its rows reflow taller, which left a page just opened above its end.
          if (anchored.current) list.current?.scrollToEnd({ animated: false });
        }}
      >
        {measured ? (
          <GapReach value={gapReach}>
            <FlashList
              key={hasRows ? LIST_HOLDS.ROWS : LIST_HOLDS.EMPTY}
              ref={list}
              data={items}
              keyExtractor={itemKey}
              // Note that a cell is reused only for a row of its own kind, whose views it already holds.
              getItemType={itemType}
              // Note that each row's pictures are one set its viewer swipes through, a message's or a showing's own, since rows scrolled away are drawn no longer.
              renderItem={renderItem}
              // Note that a row lit as it lands is drawn again, since FlashList draws a row again only as its data or this moves.
              extraData={landed}
              ListHeaderComponent={
                <>
                  {head}
                  {older === undefined ? null : <OlderRow older={older} />}
                </>
              }
              // Note that the empty state is SwiftUI's, so it stands in a host of its own: mounted bare in the list's React Native view, it raises a native exception that crashes the app. The host fills the room the list leaves rather than matching its content, since the state asks for all the height it is offered, so a host sized to its content stood at no height and a brand-new agent's page was blank.
              ListEmptyComponent={
                empty === undefined || hasRows ? undefined : (
                  <InlineHost style={styles.emptyHost}>
                    <EmptyState {...empty} />
                  </InlineHost>
                )
              }
              ListFooterComponent={<View style={{ height: foot }} />}
              // Note that the rows stand centered within the reading width in a wide column, the safe area's sides already left out by the view around the list.
              contentContainerStyle={[
                styles.content,
                hasRows ? undefined : styles.emptyContent,
                { paddingLeft: sides, paddingRight: sides },
              ]}
              contentInsetAdjustmentBehavior="automatic"
              // Note that FlashList opens at its newest row's top, so the list asks it for an offset past that row which the scroll view clamps to the content's end, and a newest row taller than the screen opens at its end, clear of the composer, as the rest do.
              initialScrollIndex={
                !hasRows ? undefined : revealOpening >= 0 ? revealOpening : items.length - 1
              }
              initialScrollIndexParams={
                revealOpening >= 0 ? OPEN_AT_REVEAL : { viewOffset: OPEN_PAST_NEWEST }
              }
              // Note that a row the reader opened stops the autoscroll too, since FlashList scrolls to its end as the rows it opens land, whatever the list's own anchor says, which would carry the row they pressed, such as a Manager's working line over the work it opens below it, off the screen.
              maintainVisibleContentPosition={followsEnd ? FOLLOWING_END : HOLDING_PLACE}
              // Note that the list stands its end clear of the keyboard with the system's own inset, moved on the keyboard's own curve, so the newest rows never sit behind it.
              automaticallyAdjustKeyboardInsets
              // Note that a drag lowers the keyboard under the finger, as Messages' does, since the composer docked over the list holds no key that does and the dock follows the keyboard frame by frame.
              keyboardDismissMode="interactive"
              onScroll={onScroll}
              onScrollBeginDrag={onScrollBegin}
              onContentSizeChange={onContentSize}
              onScrollEndDrag={onDragEnd}
              onMomentumScrollEnd={(event) => {
                onScrollSettled(event);
                focusSentTo();
              }}
              scrollEventThrottle={64}
              onViewableItemsChanged={onShown}
              accessibilityLabel="Transcript"
            />
          </GapReach>
        ) : null}
        {react === undefined ? null : (
          <IconPickerEmojiSheet
            title={CHAT_ADD_REACTION_WORDS}
            presented={picked !== undefined}
            lead={QUICK_REACTIONS}
            chosen={
              new Set(
                (picked?.reactions ?? [])
                  .filter((each) => each.reacted)
                  .map((each) => chatReactionEmoji(each)),
              )
            }
            onPick={(emoji) => {
              setPicking(undefined);
              const kept = reactionOfEmoji(emojiIndex(), emoji);

              if (picking === undefined || kept === undefined) return;
              const given = reactedWith(picked?.reactions ?? [], kept.name);
              react({ messageId: picking, kind: kept.name, reacted: !given, emoji: kept.emoji });
            }}
            onDismiss={() => setPicking(undefined)}
          />
        )}
        {react === undefined ? null : (
          <ReactionSheet look={held} onDismiss={() => setHeld(undefined)} />
        )}
      </View>
    </SafeAreaView>
  );
}
