// thread-page.tsx -- an Inbox thread: its path small in the bar, a menu of what it opens, its title as the page's heading, then each message flat, its writer's face or tile in a seat of its own, beside it the name and time in SwiftUI, and under them its words, pictures, videos, sound clips, and files in React Native views.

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
  overlay,
  padding,
  scrollDismissesKeyboard,
  scrollPosition,
  scrollTargetLayout,
  strikethrough,
} from "@expo/ui/swift-ui/modifiers";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { repliesWords } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { PENDING_WORD } from "@repo/features/pending-review";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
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
import { type ReactionPill, ReactionPills } from "./button.js";
import {
  DockLatestProvider,
  LATEST_REACH,
  useDockSent,
  useLandedBelow,
  useOfferLatest,
} from "./dock-latest.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { FileChip } from "./file-chip.js";
import { font } from "./font.js";
import { useDockRoom } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import {
  CopyWordsSwiftMenu,
  MessageWords,
  PictureOriginProvider,
  PictureSetProvider,
} from "./held-menu.js";
import { HostedViews } from "./hosted-views.js";
import {
  MARKDOWN_LOOK,
  Markdown,
  type MarkdownVideo,
  type MarkdownWordPicture,
  Picture,
} from "./markdown.js";
import { AgentTile, Avatar, type Face } from "./marks.js";
import type { MediaSize } from "./media-frame.js";
import { MESSAGE_SEAT } from "./message-row.js";
import { PictureSet, type SetPicture } from "./picture-set.js";
import type { PictureRef } from "./picture-source.js";
import { ProblemLine } from "./problem-line.js";
import { PendingTag } from "./pull-request-page.js";
import { type MessageReminded, ReminderMark } from "./reminder-mark.js";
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
import { newestRuns, threadRuns } from "./thread-group-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, READING_WIDTH, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type UndeliveredLine, UndeliveredMark } from "./undelivered-mark.js";
import { Video } from "./video.js";

/** What a message edited since it was sent says under its words, the panel's word for it. */
const EDITED_WORDS = "edited";

/** What a press on a message's writer is heard to do. */
const WRITER_HINT = "Opens their page";

/** The writer's press, as a flow finds it, since a message after its run's head is a container heard by the same words. */
const WRITER_ID = "thread-writer";

/** Between a writer's name, their Pending tag, and the time beside it. */
const WRITER_GAP = GLYPH_GAP.ROW;

/** How many of a thread's newest messages its first frame draws at least, the runs before them a render later: more than most threads hold, so most open whole. */
const FIRST_DRAWN = 10;

/** Between one message and the next of the same run, closer than between runs (`SPACE.MESSAGE`), as Messages draws a speaker's bubbles. */
const RUN_GAP = SPACE.TIGHT * 2;

/** How far a message's words stand in from the page's edge: past the writer's seat, under the name, as a Manager chat's message stands its words (`MessageRow`). */
const WORDS_INSET = SPACE.EDGE + MESSAGE_SEAT;

/** Between the pieces of a thread's page: its heading, each run of messages, and the rule counting the replies, as far apart as two writers' messages stand (`MessageRow`). */
const PAGE_GAP = SPACE.MESSAGE;

/** The id of the room at the thread's foot, which Jump to latest scrolls to (`scrollPosition`). */
const THREAD_END = "thread-end";

/** The id of the rule counting the replies under the thread's first message, a scroll target as each run is. */
const THREAD_REPLIES = "thread-replies";

/** The id of the line under the messages that says how many more replies stand elsewhere, a scroll target as each run is. */
const THREAD_MORE = "thread-more";

/** The id of the line under the thread's first message where its earlier messages stand, a scroll target as each run is. */
const THREAD_OLDER = "thread-older";

/** The press that asks the earlier messages again once their read failed, the panel's words. */
const styles = StyleSheet.create({
  body: { gap: SPACE.ROW },
  excerpt: { paddingHorizontal: SPACE.EDGE },
});

/**
 * The most a thread's hosted words stand across on the commit that first
 * lays them out: the window's width, or the reading width in a wider one,
 * which is never narrower than the column SwiftUI then gives them.
 * Note that SwiftUI reports a hosted view's width to Yoga only after its
 * first layout, and until it does, expo's shadow node measures the content
 * with no bound but the content's own (`ExpoViewShadowNode`'s
 * `hostedContentConstraints`), so a message's every paragraph stood on one
 * line, the thread fit the screen, stood at its top, and jumped to its foot
 * once the width landed; SwiftUI's width overrides this one when it does.
 * `inset` is what SwiftUI stands around the hosted views across the page,
 * such as a message's seat and margins, so the first measure is already the
 * column's and a paragraph that wraps there wraps in it too.
 */
function useFirstMeasureBound(inset = 0) {
  return { maxWidth: Math.min(useWindowDimensions().width, READING_WIDTH) - inset };
}

/** What a message's file is drawn as over its words: a picture, a video in the system's player, a sound clip in its strip, or any other file, such as a PDF, as its chip. */
export const THREAD_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
} as const;

/** One file a message carried, drawn over its words; its source none while its bytes are on their way and `null` where they could not be read, which `onRetry` reads again. */
export type ThreadMedia =
  | {
      readonly kind: typeof THREAD_MEDIA.PICTURE;
      readonly key: string;
      /** A file, an address with the header its read carries, or one kept by its id that it reads where it is drawn (`PictureByIdProvider`). */
      readonly source: PictureRef | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly alt: string;
      /** The size its header states, in pixels, where its bytes are held, which it stands at before it decodes. */
      readonly size?: MediaSize | undefined;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.VIDEO;
      readonly key: string;
      readonly source: PictureRef | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly label: string;
      /** Opens the video where it plays, such as its thread in Safari, for one the system's player cannot read. */
      readonly onOpenElsewhere?: (() => void) | undefined;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.AUDIO;
      readonly key: string;
      /** The clip's file under the app's caches, named by its type's extension; none while its bytes are on their way, and `null` where they could not be read. */
      readonly source: string | null | undefined;
      readonly label: string;
      readonly onRetry: () => void;
    }
  | {
      readonly kind: typeof THREAD_MEDIA.FILE;
      readonly key: string;
      /** The file's address under the app's caches, which its viewer opens. */
      readonly source: string | null | undefined;
      readonly onRetry?: (() => void) | undefined;
      readonly name: string;
      readonly mediaType: string;
      /** Its size in words once its bytes are read. */
      readonly size: string | undefined;
    };

/** One message of a thread, as its comment draws it. */
export type ThreadMessage = {
  readonly id: string;
  /** Who wrote it: a member's face, or the agent, whose tile wears its harness's mark where it is known, or a Manager's face in the tile's place. */
  readonly writer: Face & {
    readonly agent: boolean;
    readonly harness?: ModelProvider | undefined;
    /** The Manager's face, and whether it works, which stands in the agent's tile; none for any other agent. */
    readonly manager?: { readonly face: ManagerFaceValue; readonly working: boolean } | undefined;
    /** Opens their page, a member's or the agent's, as a press on the panel's writer does; none where it opens nothing. */
    readonly onOpen?: (() => void) | undefined;
  };
  /** When it was written, in epoch milliseconds. */
  readonly at: number;
  readonly words: string;
  /** Whether a member typed it line by line, whose line breaks are kept. */
  readonly typed: boolean;
  readonly media: readonly ThreadMedia[];
  /** The names of the pictures its words name by their markers ("[Picture 1]"), each marker drawn where it stands as the picture's chip (`PictureChip`), as a transcript's sent line draws one; every marker stays its words where none is given. Note that the words are read again only when this changes, so a caller hands the same one while the names stand. */
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  /** The picture a marker names, by its name, which its chip is drawn from. */
  readonly wordPicture?: ((name: string) => MarkdownWordPicture | undefined) | undefined;
  /** What its files and the pictures its words name are read under, where they are another owner's than the page's, such as an Inbox item's reply on a Manager's feed card, read under that item's pictures; the page's own where none is given. */
  readonly pictureScope?: ((drawn: ReactNode) => ReactNode) | undefined;
  /** What the answer it carries says it was, "Chose Both", and whether it went ahead, a check in the done tone, or held back, a turn back in the muted ink. */
  readonly stamp?: { readonly words: string; readonly ahead: boolean } | undefined;
  /** What happened to the thread after it, such as a member resolving it or the agent withdrawing its ask. */
  readonly after?: readonly ThreadEvent[] | undefined;
  /** The ask the answer it carries answered, as the answer left it, such as its options with the picks checked, standing at the head of its words, as the panel's answered card stands in the reply; none where it answered none, or one of words alone. */
  readonly answered?: ReactNode | undefined;
  /** The ask it carried that takes no answer here, after its words: one withdrawn or asked again since, stepped back with nothing picked, as the panel's held ask stands, or one of a type this build does not know, saying where to answer it; none otherwise. */
  readonly held?: ReactNode | undefined;
  /** How the ask it carries stood once answered, "Answered", ending its words with the done check, where no reply's card says so; none otherwise. */
  readonly settled?: string | undefined;
  /** The form's values the answer filled, each field's name and what was put in it, which stand under the stamp, as the panel lists them. */
  readonly values?: readonly { readonly label: string; readonly words: string }[] | undefined;
  /** That the reader sent it and it did not go, which it says under its words with what mends it; none for a message that went. */
  readonly undelivered?: UndeliveredLine | undefined;
  /** Whether it is the reader's own comment of a review they have not yet submitted, which nobody else sees, tagged Pending after their name, as the panel and GitHub tag one. */
  readonly pending?: boolean | undefined;
  /** The reactions it wears, drawn as pills under its words (`ReactionPills`), a tap giving or taking one where it takes one; none where it wears none. */
  readonly reactions?: readonly ReactionPill[] | undefined;
  /** Whether its words were edited since it was sent, which it says under them, as the panel's comment says it beside its time. */
  readonly edited?: boolean | undefined;
  /** What its long press menu holds after Copy message, such as Add reaction; none where it offers nothing more. */
  readonly menu?: readonly LongPressGroup[] | undefined;
  /** The reader's reminder on its thread, where it stands on it and came due, which stands it on the attention tint with Reminder and when it was for over it, as the panel's message does; none otherwise. */
  readonly reminded?: MessageReminded | undefined;
};

/** The line under a thread's first message where messages older than those it draws stand, which asks for their page as the reader scrolls to it. */
type ThreadOlderLine = {
  /** What it says, such as "Earlier messages", or that they are being read, or why they could not be; none once every earlier message is read, when the line goes and the first message still stands alone, so the runs under it keep their heads. */
  readonly words?: string | undefined;
  /** Whether the last read of them failed, so the line stands as a problem with Try again rather than asking again as it shows. */
  readonly failed: boolean;
  /** The oldest message drawn before any earlier page was read, by its id, which always heads a run of its own, so a page laid above it never takes the run the reader is on; none where none is known. */
  readonly from?: string | undefined;
  /** Told on each draw while the system shows the line, which reads the next page where one is not out. */
  readonly onShown: () => void;
  /** Reads the page again once its read failed. */
  readonly onRetry: () => void;
};

/** A line of what happened to a thread: who did it, what they did in the panel's words, when, and an agent's why for a withdrawn ask. */
export type ThreadEvent = {
  readonly key: string;
  readonly who: { readonly name: string; readonly agent: boolean };
  readonly did: string;
  readonly at: number | undefined;
  readonly reason?: string | undefined;
  /** The glyph leading it; the resolved glyph for a member's line and the undo glyph for an agent's where none is given, as an Inbox thread's resolve and withdrawn ask stand. */
  readonly glyph?: Glyph | undefined;
};

type ThreadPageProps = {
  /** Where the thread stands, its task and then its agent, as the panel's crumbs name them. */
  readonly path: readonly string[];
  /** The status of the task it stands in, its ring leading the path; none for an agent's own thread. */
  readonly status?: TaskStatus | undefined;
  /** The face of the Manager whose thread it is, on no task, leading the path; none for a task's thread. */
  readonly manager?: ManagerFaceValue | undefined;
  /** What the path opens, such as its task and its agent, as the panel's crumbs open them, which a press on the path offers as a menu; none leaves it words alone. */
  readonly pathActions?: BarMenu["actions"] | undefined;
  /** Whether the path heads the page over its title rather than standing in the bar's middle, as in a split view's detail column, whose bar is left to the page's acts. */
  readonly pathInHead?: boolean | undefined;
  /** The thread's title, which heads the page. */
  readonly title: string;
  /** Whether the title is the words the thread stands on, such as a description's comment, quoted as the panel's thread quotes them: muted, regular, and cut to two lines, rather than a heading of its own. */
  readonly quoted?: boolean | undefined;
  readonly messages: readonly ThreadMessage[];
  /** The thread's first message, by its id, and how many replies stand after it, which a rule under it counts ("3 replies"), as the panel's thread tab draws it; none where either is not known, such as while only a row's latest messages are read, when no rule stands. */
  readonly replies?: { readonly root: string; readonly count: number } | undefined;
  /** What happened to the thread before every message read, such as a close on a thread nobody wrote on, drawn under its heading. */
  readonly opening?: readonly ThreadEvent[] | undefined;
  /** The task's repository, `owner/name`, whose GitHub pages are its files' chips. */
  readonly repository?: string | null | undefined;
  /** Whether its messages are GitHub's, a review thread's comments, whose raw HTML is read as GitHub's page draws it, every other tag unseen. */
  readonly githubWords?: boolean | undefined;
  /** Opens a link or a chip pressed, by the address it was written as, where the app draws it or in Safari. */
  readonly onOpenLink: (address: string) => void;
  /** The address a picture its words draw is drawn from, by the address they name it by; none while it is on its way, and `null` where it could not be read. */
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  /** The size a picture its words draw stands at before its bytes land, by the address they name it by; none where it is not known. */
  readonly pictureSize?: ((written: string) => MediaSize | undefined) | undefined;
  /** Reads a picture its words draw again, by the address they name it by, where it could not be read. */
  readonly onRetryPicture?: ((written: string) => void) | undefined;
  /** The video a picture its words draw names, played in its place; every address names a picture where none is given. */
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  /** What GitHub holds of a pull request or issue a chip in its words names, by its page, which the chip says where it stands. */
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  /** What the times count from; now where none is given. */
  readonly now?: number | undefined;
  /** How a settled thread ended, in one word under its heading, as the panel's card says it: "Answered", "Resolved", "Withdrawn"; none while it stands open. */
  readonly standing?: string | undefined;
  /** What the thread is on, drawn under its heading in React Native views, such as a review thread's lines (`DiffExcerpt`); none for a thread on nothing more than its title says. */
  readonly excerpt?: ReactNode | undefined;
  /** The line under the thread's first message where its earlier messages stand, read as the reader scrolls to it; none where every message it holds is drawn. */
  readonly older?: ThreadOlderLine | undefined;
  /** The replies the thread holds that were not read, which open where they are kept, said under its messages as the panel's card says them ("2 more replies on GitHub"); none where every one was read. */
  readonly more?: { readonly words: string; readonly onPress: () => void } | undefined;
  /** That the words a quoted title stands on were deleted since, said over it, led by the delete glyph, the title struck through under it, as the panel's thread says "Original content deleted" over its old quote; none while they stand. */
  readonly gone?: string | undefined;
  /** The thread's main acts as glyphs before its ⋯ in a split view's detail bar, such as Resolve; none in a compact window, whose ⋯ holds them. */
  readonly acts?: readonly BarFootItem[] | undefined;
  /** The thread's ⋯ menu, such as Copy link, in a split view's detail bar; a compact window's stack holds it in its own bar. */
  readonly menu?: BarMenu | undefined;
  /** What stands at the page's foot under its scroll, such as a split view's composer (`ComposerFoot`). */
  readonly foot?: ReactNode | undefined;
};

/**
 * The line under a thread's first message where its earlier messages stand:
 * their words muted, told to its page (`onStanding`) whether it stands in
 * the window's view as it moves, or, once their read failed, the problem with Try again. Note
 * that it is a scroll target of its own, as the rule counting the replies
 * is.
 */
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

  // Note that the line is told in view by its frame in the window, as a feed's card is, because the page's stack is not lazy, so SwiftUI shows every row of it at once, the line above the reader's view included.
  const modifiers = useMemo(
    () => [
      padding({ leading: WORDS_INSET, trailing: SPACE.EDGE }),
      id(THREAD_OLDER),
      onGeometryChange(({ y, height }) => onStanding(y + height > 0 && y < viewport)),
      onDisappear(() => onStanding(false)),
    ],
    [onStanding, viewport],
  );

  return (
    <Group modifiers={modifiers}>
      {failed ? (
        <HStack spacing={SPACE.ROW}>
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

/** A thread's heading under its bar: its path where it heads the page, its title in the page heading's style, semibold, or the words it stands on quoted in the row title's style, muted and cut to two lines, and how it ended under it in the row line's style, muted, once it is settled. */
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

  // Note that a quoted block reads as what the thread is on, as the panel's quote line does, so a whole paragraph never stands as the page's bold title.
  const look = quoted
    ? [font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT_MUTED), lineLimit(2)]
    : [
        font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
        foregroundStyle(colors.TEXT),
      ];

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.TIGHT}
      modifiers={[padding({ horizontal: SPACE.EDGE, top: SPACE.TIGHT })]}
    >
      {path}
      {gone === undefined ? null : (
        <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[accessibilityElement("combine")]}>
          <Image
            {...glyphImage(GLYPH.DELETE)}
            size={MARK_SIZE.GLYPH - 2}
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

/** A message's files in runs: each run of pictures side by side as one set, and each other file alone, in the order the message carried them. */
function mediaRuns(media: readonly ThreadMedia[]): readonly (readonly ThreadMedia[])[] {
  const runs: ThreadMedia[][] = [];

  for (const each of media) {
    const last = runs.at(-1);
    const joins = each.kind === THREAD_MEDIA.PICTURE && last?.[0]?.kind === THREAD_MEDIA.PICTURE;

    if (joins) last.push(each);
    else runs.push([each]);
  }

  return runs;
}

/** A picture of a run as its set draws it; none for a file of another kind, which a run of pictures never holds. */
function setPicture(media: ThreadMedia): readonly SetPicture[] {
  return media.kind === THREAD_MEDIA.PICTURE
    ? [{ key: media.key, source: media.source, alt: media.alt, onRetry: media.onRetry }]
    : [];
}

/** A file after a message's words, as its kind draws it. */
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

/** What a sent answer's mark is heard as: it went ahead with what was asked, or held back. */
const STAMP_HEARD = { AHEAD: "Went ahead", HELD: "Held back" } as const;

/** The quiet line over a message the reader's reminder came due on: the clock, Reminder, and when it was for, in the muted ink, where its words start. */
function ReminderLine({ reminded }: { readonly reminded: MessageReminded }) {
  return (
    <HStack modifiers={[padding({ leading: WORDS_INSET, trailing: SPACE.EDGE })]}>
      <ReminderMark at={reminded.at} onRemove={reminded.onRemove} />
      <Spacer />
    </HStack>
  );
}

/** A sent answer's stamp under its writer's name, where its words start: its mark and its words, in the row line's style. */
function AnswerStamp({ stamp }: { readonly stamp: NonNullable<ThreadMessage["stamp"]> }) {
  const colors = useColors();

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image
        {...glyphImage(stamp.ahead ? GLYPH.CHECK : GLYPH.UNDO)}
        size={MARK_SIZE.GLYPH - 2}
        color={stamp.ahead ? colors.COMPLETE : colors.TEXT_MUTED}
        modifiers={[accessibilityLabel(stamp.ahead ? STAMP_HEARD.AHEAD : STAMP_HEARD.HELD)]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {stamp.words}
      </Text>
      <Spacer />
    </HStack>
  );
}

/**
 * A line of what happened to the thread among its messages, as the panel's
 * thread draws one: a glyph in the face's column, whoever did it, what
 * they did and when, in the muted ink, and an agent's why for a
 * withdrawn ask under it, where the messages' words start.
 */
export function EventLine({
  event,
  now,
}: {
  readonly event: ThreadEvent;
  readonly now?: number | undefined;
}) {
  const colors = useColors();
  const glyph = event.glyph ?? (event.who.agent ? GLYPH.UNDO : GLYPH.RESOLVED);
  const moment = now ?? Date.now();
  const when = event.at === undefined ? undefined : sinceText(event.at, moment);
  const heard = `${event.who.name} ${event.did}${event.at === undefined ? "" : `, ${sinceHeard(event.at, moment)}`}${event.reason === undefined ? "" : `. ${event.reason}`}`;

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.TIGHT}
      modifiers={[
        padding({ horizontal: SPACE.EDGE }),
        accessibilityElement("ignore"),
        accessibilityLabel(heard),
      ]}
    >
      <HStack spacing={GLYPH_GAP.MESSAGE} alignment="firstTextBaseline">
        <Image
          {...glyphImage(glyph)}
          size={MARK_SIZE.GLYPH - 2}
          color={colors.TEXT_MUTED}
          modifiers={[frame({ width: MARK_SIZE.MESSAGE_FACE }), accessibilityHidden()]}
        />
        {/* Note that the line is one text, never a nested one, since `@expo/ui`'s native text keeps a nested child's first words. */}
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {`${event.who.name} ${event.did}${when === undefined ? "" : ` · ${when}`}`}
        </Text>
        <Spacer />
      </HStack>
      {event.reason === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            padding({ leading: MESSAGE_SEAT }),
          ]}
        >
          {event.reason}
        </Text>
      )}
    </VStack>
  );
}

/**
 * The rule under a thread's first message, counting the replies after it,
 * as the panel's thread tab draws it: the count muted and semibold in the
 * row line's style, centered between two hairlines across the page.
 */
function RepliesRule({ count }: { readonly count: number }) {
  const colors = useColors();
  const words = repliesWords(count);

  // Note that each hairline is the system's divider in a stack of its own, since a divider standing in a row draws upright, and the two take the room either side alike, so the count stands centered.
  const hairline = (
    <VStack>
      <Divider modifiers={[overlay({ color: colors.CHIP_EDGE })]} />
    </VStack>
  );

  return (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        padding({ horizontal: SPACE.EDGE }),
        accessibilityElement("ignore"),
        accessibilityLabel(words),
        id(THREAD_REPLIES),
      ]}
    >
      {hairline}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
          foregroundStyle(colors.TEXT_MUTED),
        ]}
      >
        {words}
      </Text>
      {hairline}
    </HStack>
  );
}

/** The values an answer filled, one a line under its stamp, where the message's words start: each field's name muted, then what was put in it, as the panel's answered thread lists them; past an accessibility size the value stands under its name rather than beside it, so neither wraps to a narrow column, and each is heard as one element. */
function AnswerValues({ values }: { readonly values: NonNullable<ThreadMessage["values"]> }) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  const label = (words: string) => (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}>
      {words}
    </Text>
  );

  const value = (words: string) => (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}>
      {words}
    </Text>
  );

  return (
    <VStack alignment="leading" spacing={SPACE.TIGHT}>
      {values.map(({ label: name, words }) =>
        stacked ? (
          <VStack
            key={name}
            alignment="leading"
            spacing={2}
            modifiers={[accessibilityElement("combine")]}
          >
            {label(name)}
            {value(words)}
          </VStack>
        ) : (
          <HStack
            key={name}
            alignment="firstTextBaseline"
            spacing={SPACE.TIGHT * 2}
            modifiers={[accessibilityElement("combine")]}
          >
            {label(name)}
            {value(words)}
            <Spacer />
          </HStack>
        ),
      )}
    </VStack>
  );
}

/** A message's files read under the page's own pictures. */
function ownScope(drawn: ReactNode): ReactNode {
  return drawn;
}

/** What a message's answer and its words are drawn from (`MessageAnswer`, `MessageBody`). */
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
>;

/**
 * The answer a reply carries, as the classic thread heads its words with it:
 * its stamp ("Done 3/3"), the ask's card with its picks checked, and the
 * values a form's answer filled, in SwiftUI; none where it answers nothing.
 * It stands where its row sets it, as a thread's message sets it in the
 * column past its writer's seat.
 */
export function MessageAnswer({
  message,
}: {
  readonly message: Pick<MessageParts, "stamp" | "answered" | "values">;
}) {
  const { stamp, answered, values } = message;

  if (stamp === undefined && answered === undefined && values === undefined) return null;

  return (
    <VStack alignment="leading" spacing={SPACE.TIGHT}>
      {stamp === undefined ? null : <AnswerStamp stamp={stamp} />}
      {answered}
      {values === undefined ? null : <AnswerValues values={values} />}
    </VStack>
  );
}

/**
 * A message's files and words, in React Native views, as every thread draws
 * them: the files over its words, a run of pictures side by side, and its
 * words as Markdown at a conversation's leading (`MARKDOWN_LOOK.CONVERSATION`), each picture its words name by its marker standing in
 * them as its chip, all read under the message's own pictures where it
 * names them (`pictureScope`). `width` holds a chip to the widest the words
 * stand where the caller knows it, as a transcript's row does.
 */
export function MessageBody({
  message,
  drawing,
  width,
  style,
}: {
  readonly message: Pick<
    MessageParts,
    "words" | "typed" | "media" | "wordPictures" | "wordPicture" | "pictureScope"
  >;
  readonly drawing: ThreadDrawing;
  readonly width?: number | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
}) {
  const scoped = message.pictureScope ?? ownScope;

  return scoped(
    <View style={[styles.body, style]}>
      {mediaRuns(message.media).map((run) =>
        run.length === 1 && run[0] !== undefined ? (
          <MediaView key={run[0].key} media={run[0]} />
        ) : (
          <PictureSet key={run[0]?.key} pictures={run.flatMap(setPicture)} />
        ),
      )}
      {/* Note that the words are selected in place where the message's menu offers Select text (`MessageWords`), and stand as drawn everywhere else. */}
      {message.words.trim() === "" ? null : (
        <MessageWords>
          <Markdown
            look={MARKDOWN_LOOK.CONVERSATION}
            words={message.words}
            repository={drawing.repository}
            githubWords={drawing.githubWords}
            onOpenLink={drawing.onOpenLink}
            typed={message.typed}
            pictureSource={drawing.pictureSource}
            pictureSize={drawing.pictureSize}
            onRetryPicture={drawing.onRetryPicture}
            videoAt={drawing.videoAt}
            linkStanding={drawing.linkStanding}
            wordPictures={message.wordPictures}
            wordPicture={message.wordPicture}
            width={width}
          />
        </MessageWords>
      )}
    </View>,
  );
}

/**
 * An ask a message carries that waits on another member, as the panel's
 * chat stands it under the message: its controls held still, taking
 * nothing (`card`), and whom it waits on, in the muted ink ("Waiting on Ada
 * Lovelace"), in SwiftUI.
 */
export function HeldAsk({ card, waiting }: { readonly card: ReactNode; readonly waiting: string }) {
  const colors = useColors();

  return (
    <VStack alignment="leading" spacing={SPACE.TIGHT}>
      {card}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          foregroundStyle(colors.TEXT_MUTED),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {waiting}
      </Text>
    </VStack>
  );
}

/** What a message's words and files are drawn with, wherever a message of a thread stands: a thread's page, or a card of the Inbox feed. */
export type ThreadDrawing = Pick<
  ThreadPageProps,
  | "repository"
  | "githubWords"
  | "onOpenLink"
  | "pictureSource"
  | "pictureSize"
  | "onRetryPicture"
  | "videoAt"
  | "linkStanding"
  | "now"
>;

/** How far a message's words stand in from the page's edge, where a fold or a rule under a message lines up with them. */
export const THREAD_WORDS_INSET = WORDS_INSET;

/**
 * One message, flat on the page, as a Manager chat's message stands
 * (`MessageRow`): where it leads its run, the writer's face or tile in a
 * seat of its own at the page's edge, and beside it their name in the
 * writer's style, bold, and the time, muted; under the name, in the column
 * past the seat, the files it carried over its words, as the panel's thread
 * and a transcript's sent line stand them, a picture its words name by its
 * marker standing in them as its chip, then an ask's card it carries and
 * the lines under it. A message after its run's head stands in the same
 * column, its seat empty.
 */
export function MessageView({
  message,
  head,
  repository,
  githubWords,
  onOpenLink,
  pictureSource,
  pictureSize,
  onRetryPicture,
  videoAt,
  linkStanding,
  now,
}: ThreadDrawing & {
  readonly message: ThreadMessage;
  /** Whether it leads its run, which names who wrote it and when; the messages after it stand under that head with none of their own. */
  readonly head: boolean;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const bound = useFirstMeasureBound(WORDS_INSET + SPACE.EDGE);
  const { writer } = message;
  const moment = now ?? Date.now();

  const name = (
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

  const face = writer.agent ? (
    <AgentTile
      harness={writer.harness}
      face={writer.manager?.face}
      working={writer.manager?.working}
      size={MARK_SIZE.MESSAGE_FACE}
    />
  ) : (
    <Avatar
      name={writer.name}
      id={writer.id}
      picture={writer.picture}
      size={MARK_SIZE.MESSAGE_FACE}
    />
  );

  const pending = message.pending === true ? <PendingTag /> : null;

  const nameLine = large ? (
    <VStack alignment="leading" spacing={2}>
      {name}
      {pending}
      {time}
    </VStack>
  ) : (
    <HStack spacing={WRITER_GAP} alignment="firstTextBaseline">
      {name}
      {pending}
      {time}
    </HStack>
  );

  // Note that a pending comment is heard so between who wrote it and when, as it reads.
  const who = message.pending === true ? `${writer.name}, ${PENDING_WORD}` : writer.name;

  const writerHeard = [
    accessibilityElement("ignore"),
    accessibilityLabel(`${who}, ${sinceHeard(message.at, moment)}`),
    accessibilityAddTraits(["isHeader"]),
  ];

  // Note that the face and the name each open the writer's page where they have one, the system's plain button, which a scroll begun on it cancels and a long press leaves to the message's menu, as the panel's name and face open theirs; the face is left unheard, since the name's heading says who it is.
  const seat =
    writer.onOpen === undefined ? (
      <HStack modifiers={[accessibilityHidden()]}>{face}</HStack>
    ) : (
      <Button onPress={writer.onOpen} modifiers={[buttonStyle("plain"), accessibilityHidden()]}>
        {face}
      </Button>
    );

  const writerHead = (
    <HStack>
      {writer.onOpen === undefined ? (
        <HStack modifiers={writerHeard}>{nameLine}</HStack>
      ) : (
        <Button
          onPress={writer.onOpen}
          modifiers={[
            buttonStyle("plain"),
            ...writerHeard,
            accessibilityHint(WRITER_HINT),
            accessibilityIdentifier(WRITER_ID),
          ]}
        >
          {nameLine}
        </Button>
      )}
      <Spacer />
    </HStack>
  );

  // Note that the writer's line is heard as one heading, who and when, so VoiceOver's Headings rotor steps from run to run, that a message after its run's head is a container labeled who and when, so VoiceOver says it on entering the message as Messages reads the sender on every bubble, while the message's lines, links and files stay elements of their own, and that past the accessibility sizes the time stands under the name rather than beside it, as Mail's and Settings' do, so a long name keeps its width, and that a long press on the message offers Copy message, a picture's, a recording's, or a file's own menu standing over it.
  // Note that everything the message holds stands in the column past the seat, its ask's card and stamps with its words, so no line sets its own inset from the page's edge.
  return (
    <CopyWordsSwiftMenu words={message.words} groups={message.menu}>
      <VStack
        alignment="leading"
        spacing={SPACE.TIGHT}
        modifiers={[
          ...(head
            ? []
            : [
                accessibilityElement("contain"),
                accessibilityLabel(`${writer.name}, ${sinceHeard(message.at, moment)}`),
              ]),
          ...(message.reminded !== undefined
            ? [
                padding({ vertical: SPACE.TIGHT }),
                background(
                  colors.ATTENTION_TINT,
                  SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.BLOCK }),
                ),
              ]
            : []),
        ]}
      >
        {message.reminded === undefined ? null : <ReminderLine reminded={message.reminded} />}
        <HStack
          alignment="top"
          spacing={GLYPH_GAP.MESSAGE}
          modifiers={[padding({ leading: head ? SPACE.EDGE : WORDS_INSET, trailing: SPACE.EDGE })]}
        >
          {head ? seat : null}
          <VStack
            alignment="leading"
            spacing={SPACE.TIGHT}
            modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
          >
            {head ? writerHead : null}
            <MessageAnswer message={message} />
            <HostedViews matchContents={{ vertical: true }}>
              <PictureOriginProvider origin={{ by: writer.name, at: message.at }}>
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
                    linkStanding,
                    now,
                  }}
                  style={bound}
                />
              </PictureOriginProvider>
            </HostedViews>
            {message.held}
            {message.settled === undefined ? null : (
              <AnswerStamp stamp={{ words: message.settled, ahead: true }} />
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
          </VStack>
        </HStack>
      </VStack>
    </CopyWordsSwiftMenu>
  );
}

/**
 * A thread's page, in a `Screen` or a split view's detail alike: SwiftUI
 * scrolls it and draws its heading and each message's writer, and each
 * message's words and files stand in a React Native host as wide as the
 * page and as tall as they are, since SwiftUI has no piece that draws the
 * panel's Markdown. A compact window's stack names the path as the screen's
 * title; elsewhere the page draws it, in the bar's middle or, where it asks,
 * over its title, as a split view's detail column does, so its narrow bar
 * holds the thread's acts with the path's words uncut. It opens at its
 * newest message, as Messages and the panel's board do. A message that lands while it is open is drawn at its foot, as the
 * thread's document moves; the open ask's controls stand in the box under
 * it (`foot`, or the composer the screen docks), as the panel's box holds them.
 */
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
    ...drawing
  } = props;

  const colors = useColors();

  // Note that a page docked under a composer leaves room under its last message for the bar as tall as it stands; one in a split view's column leaves none.
  const footRoom = useDockRoom();
  // Note that the room at the thread's foot is a view of its own, the last of the stack, rather than the stack's padding, so Jump to latest scrolls to it and the newest message stands clear of the bar.
  const endRoom = Math.max(0, SPACE.PAGE + footRoom - PAGE_GAP);
  const reduceMotion = useReduceMotion();
  const bound = useFirstMeasureBound();

  // Note that the thread's first message stands alone where its earlier messages are read under it, as it does over the rule counting its replies.
  const root = replies?.root ?? (older === undefined ? undefined : messages[0]?.id);
  const leads = older?.from;
  const runs = useMemo(() => threadRuns(messages, root, leads), [messages, root, leads]);

  // Whether the line where the earlier messages stand is in view, which asks their next page on each draw while it is, as the panel's line asks as it nears the view.
  const [olderSeen, showOlder] = useState(false);
  const olderShown = olderSeen && older?.words !== undefined;
  const onOlderShown = older?.onShown;

  useEffect(() => {
    if (olderShown) onOlderShown?.();
  });

  // Whether the reader stands scrolled back from the newest message, read where each scroll settles, and the place the page scrolls to by id.
  const [away, setAway] = useState(false);
  const position = useNativeState<string | null>(null);
  const keys = useMemo(() => messages.map((message) => message.id), [messages]);
  const landed = useLandedBelow(keys, away);

  const settled = useMemo(
    () =>
      onScrollPhaseChange((phase, at) => {
        if (phase !== "idle") return;
        setAway(at.contentHeight - at.contentOffsetY - at.containerHeight > LATEST_REACH);
      }),
    [],
  );

  const jumpToLatest = useCallback(() => {
    setAway(false);
    position.value = THREAD_END;
  }, [position]);

  // Note that the reader's own send brings them to the thread's foot, where their reply lands, as Slack's does, the foot then keeping to it as it is drawn; the sends made before the page opened move nothing.
  const sent = useDockSent();
  const sentBefore = useRef(sent);

  useEffect(() => {
    if (sentBefore.current === sent) return;
    sentBefore.current = sent;
    jumpToLatest();
  }, [sent, jumpToLatest]);

  // Note that the page offers Jump to latest to the dock it stands in while the reader stands scrolled back, counting the messages landed below them, as an agent's transcript does; a page standing its own composer at its foot, as a split view's detail does, is that dock itself (`ThreadPage`).
  const offerLatest = useOfferLatest();

  useEffect(() => {
    if (offerLatest === undefined || !away) return;
    offerLatest({ onPress: jumpToLatest, count: landed });

    return () => offerLatest(undefined);
  }, [offerLatest, away, jumpToLatest, landed]);

  // Note that a long thread's first frame draws its newest runs alone, and React draws the runs before them in the render after it, above them, while the page holds to its foot, so opening a thread of many messages costs what one of a few does.
  const shown = useDeferredValue(runs, newestRuns(runs, FIRST_DRAWN));

  // Note that the path heading the page wraps, so its words stand uncut, while the bar's keeps to one line.
  const pathTitle = (
    <PathTitle
      path={path}
      status={status}
      manager={manager}
      actions={pathActions}
      wrap={pathInHead}
    />
  );

  // Note that a thread keeps to its foot as it grows or the keyboard rises, while one too short to scroll stands under its heading; the anchor holds only because each message's words stand at their own height in the first layout (`useFirstMeasureBound`).
  // A reader scrolled back is held where they read instead, a message landing below moving nothing, and Jump to latest takes them to the foot.
  // Note that the thread's pictures are one set its viewer swipes through, every message's together.
  return (
    <PictureSetProvider>
      <Toolbar>
        <VStack spacing={0}>
          <Scroll
            bar={SCROLL_BAR.FOLLOWS}
            modifiers={[
              scrollDismissesKeyboard("interactively"),
              defaultScrollAnchorForRole("bottom", "initialOffset"),
              // Note that while the earlier messages' line stands in view the foot holds instead, so a page laid above the messages the reader is on moves none of them, the line and the first message going up past the bar.
              defaultScrollAnchorForRole(away && !olderShown ? "top" : "bottom", "sizeChanges"),
              defaultScrollAnchorForRole("top", "alignment"),
              scrollPosition(position, { anchor: "bottom" }),
              settled,
            ]}
          >
            <VStack
              alignment="leading"
              spacing={PAGE_GAP}
              modifiers={[
                // Note that the stack itself is the scroll's target layout, its rows the targets, so the frames that center it wrap it rather than standing in as the layout.
                scrollTargetLayout(),
                // Note that a wide window centers the thread's column at the reading width, as Mail centers a message, rather than running its lines across the screen.
                frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
                frame({ maxWidth: Number.POSITIVE_INFINITY }),
                // Note that a message landing, a reply's included, comes in on the system's default spring, as Messages' bubbles do; with Reduce Motion on it stands at once.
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
                <EventLine key={event.key} event={event} now={drawing.now} />
              ))}
              {/* Note that a run's messages stand under its first one's head, a line of what happened after a message ends its run, so it stands between runs, and the rule counting the replies stands under the thread's first message, which stands in a run of its own (`threadRuns`'s `alone`). */}
              {/* Note that each run is a scroll target by its first message's id, and the rule by its own, as the foot's room is by its own, so the position the scroll reports names the run the reader stands at rather than holding the foot's id while they read back, which a later write of the foot's id would then never move; each stands in the page's own stack, whose children are the targets. */}
              {shown.map((run) => {
                const first = run[0];

                if (first === undefined) return null;

                return (
                  <Fragment key={first.id}>
                    <VStack alignment="leading" spacing={RUN_GAP} modifiers={[id(first.id)]}>
                      {run.map((message, index) => (
                        <VStack key={message.id} alignment="leading" spacing={SPACE.EDGE}>
                          <MessageView message={message} head={index === 0} {...drawing} />
                          {(message.after ?? []).map((event) => (
                            <EventLine key={event.key} event={event} now={drawing.now} />
                          ))}
                        </VStack>
                      ))}
                    </VStack>
                    {replies !== undefined && replies.count > 0 && first.id === replies.root ? (
                      <RepliesRule count={replies.count} />
                    ) : null}
                    {older?.words !== undefined && first.id === root ? (
                      <OlderLine
                        words={older.words}
                        failed={older.failed}
                        onRetry={older.onRetry}
                        onStanding={showOlder}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              {more === undefined ? null : (
                <HStack
                  modifiers={[
                    padding({ leading: WORDS_INSET, trailing: SPACE.EDGE }),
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

/**
 * A thread's page (`ThreadPageBody`). Note that one standing its own
 * composer at its foot, as a split view's detail stands it, is a dock of its
 * own (`DockLatestProvider`), since no screen's dock stands around it: it
 * offers Jump to latest over that composer while the reader stands scrolled
 * back, as a compact window's docked composer stands it, and hears that
 * composer's send to bring the reader to the foot, where the reply lands.
 */
export function ThreadPage(props: ThreadPageProps) {
  if (props.foot === undefined) return <ThreadPageBody {...props} />;

  return (
    <DockLatestProvider>
      <ThreadPageBody {...props} />
    </DockLatestProvider>
  );
}
