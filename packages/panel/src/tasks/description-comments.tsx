import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachment,
  inlineAttachmentsOf,
} from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { textChange } from "@repo/features/description-comment-anchor";
import {
  threadComments,
  threadLookSends,
  threadUnread,
} from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentEntry,
  type DescriptionCommentFile,
  type DescriptionCommentStart,
  type DescriptionCommentThread,
  type DescriptionCommentWriter,
} from "@repo/features/description-comment-wire";
import type { DescriptionSection } from "@repo/features/description-sections";
import { fileMarkers } from "@repo/features/file-marker";
import {
  type CommentHolder,
  commentPlace,
  commentSubjectOf,
  LINK_DESTINATION,
} from "@repo/features/link-grammar";
import type { FrameBox, PagePicked } from "@repo/features/page-pick";
import { readMarkStay } from "@repo/features/read-mark-stay";
import { MESSAGE_BLOCK, messageBlocks, messageText, replyOf } from "@repo/features/reply-quote";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { playheadText } from "@repo/features/time-format";
import { countWords, IRREVERSIBLE_WORDS, loadingWords, TERM } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_CORNER,
  CARD_HOVER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_PRESS_CORNER,
  CARD_PRESS_REACH,
  CARD_SHADOW,
  Card,
  type CardHover,
  CardPress,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  COMMENT_PIN_LOOK,
  COMMENT_PIN_STANDS,
  CONFIRM_LOSS,
  Comment,
  type CommentAuthor,
  CommentPin,
  type CommentPinStands,
  CommentQuote,
  CommentsIcon,
  ConfirmDialog,
  CornerCount,
  cssCustomProperties,
  type DialogQuestion,
  DRAFT_WORD,
  EditedMark,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  GAP,
  HoverCard,
  HoverCardScroll,
  IconButton,
  isBoxRegion,
  MENU_SURFACE_FLOW,
  MediaCommentSurface,
  MediaCommentThumb,
  type MediaRegionBox,
  MenuSurface,
  mediaRegionViewportBox,
  OVER_PANE_EDGE,
  OverPane,
  PaneBar,
  PlaceholderScope,
  POPOVER_SIDE,
  pointCard,
  QuietWords,
  RectFloat,
  SCROLL_OVERSCROLL,
  SCROLL_SIZE,
  ScrollArea,
  Skeleton,
  SkeletonRegion,
  Stack,
  TEXT_BUTTON_TONE,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
  Time,
  Tooltip,
  TrashIcon,
  useConfirmDialog,
  useMinute,
  usePressAway,
  VisuallyHidden,
} from "@repo/ui";
import { type Actor, DELETED_ACCOUNT_ACTOR } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import {
  commentsHome,
  type DescriptionCommentsControl,
  hungTop,
  type MarginView,
  marginTops,
  openThread,
  PENDING_THREAD,
  type PendingThread,
} from "@repo/ui/description-comments";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  GLYPH,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  RotateCcwIcon,
} from "@repo/ui/icons";
import { ReplayPrivate, writeWithheldSheet } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { VIRTUAL_ROWS_ANCHOR, VirtualRows, type VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { useSelector } from "@tanstack/react-store";
import { Equal } from "effect";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ActorMark, ActorRef, commentAuthor } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { coarsePointerNow, FINGER_SELECTION_GAP } from "../coarse-pointer.js";
import {
  type BrowserNotePlace,
  type DescriptionCommentPlace,
  DRAFT_PLACE,
  type DraftPageElement,
  type DraftPlace,
  EMPTY_DRAFT,
  heldLines,
  useDraft,
  useDraftWriter,
} from "../composer-drafts.js";
import { useLinkItems } from "../copy-link-item.js";
import type { DescriptionEditorHandle } from "../description-editor/contract.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure, failureShown, unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { MarkdownMessage } from "../markdown-message.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { centerWithin } from "../scroll-within.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import { AgentActorRef, type AgentSubject, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { attachmentChips } from "./attached-file-chips.js";
import { useHandedWords } from "./box-words.js";
import { useCommentEditHistory } from "./comment-edit-history.js";
import {
  COMMENT_CARD_LEAST,
  COMMENTS_FILTER,
  COMMENTS_TOGGLE_CLASS,
  type CommentsFilter,
  editorPending,
  holdsFiles,
  PAGE_COMMENT_WORDS,
  type PageCommentOn,
  PendingSetter,
  type PinPlace,
  pageDraftOn,
  pinPlace,
  threadsByElement,
  useCommentFocus,
} from "./comment-focus.js";
import { CommentMenu, CommentTools } from "./comment-menu.js";
import { CommentsTo, ReviewTo } from "./comment-recipients.js";
import { REPLY_LOOK, REPLY_VARIANT, type ReplyVariant } from "./comment-variant.js";
import {
  CommentFiles,
  useCommentFileChips,
  useCommentFileEntries,
} from "./description-comment-files.js";
import { EDITOR_ROOM_CLASS } from "./description-document-editor.js";
import type { EditAgents } from "./edit-ref.js";
import { useWordFiles, type WordFiles } from "./file-chips.js";
import { useMediaReview } from "./media-review.js";
import { listedSubject } from "./mentioned-agent-card.js";
import { useMentionedPlace } from "./mentioned-place.js";
import { MessageBox, useMessageBox } from "./message-box.js";
import { keyedLinks, MESSAGE_MENU_CHORD } from "./message-menu-chords.js";
import { pagePinGroups } from "./page-pin-groups.js";
import {
  CommentReviewPress,
  type HeldComment,
  PAGE_REVIEW_WORDS,
  type PageReviewControl,
  type PendingComment,
  type ReviewControl,
  type ThreadReview,
} from "./page-review.js";
import { PendingWords } from "./pending-comments.js";
import { heldAhead } from "./refused-send.js";
import { pressPlace, ReplyPress, roomAround } from "./reply-to-selection.js";
import { useMentionLink } from "./task-mentions.js";
import { useHeldUnread, useUnreadListed } from "./unread-listing.js";
import { useOpenLink, useOpenPlace } from "./use-open-link.js";
import {
  useWordsDatePicker,
  WordsDatePickerRoom,
  type WordsDates,
  WordsDatesContext,
  wordsDatesDoor,
} from "./words-dates.js";

const COMMENTS_SURFACES = [SURFACE_KIND.COMMENTS] as const;

const SLOT_CLASS =
  "comment-slot absolute inset-x-0 top-0 data-[moves=true]:transition-transform data-[moves=true]:duration-(--ui-duration-shape)";

const FLOW_SLOT_CLASS = "comment-slot";

interface MarginCard {
  readonly id: string;
  readonly thread: DescriptionCommentThread | undefined;
  readonly pending: PendingThread | undefined;
  readonly top: number;
  readonly open: boolean;
}

interface DrawnCard extends MarginCard {
  readonly leaving: boolean;
}

function sameCards(a: readonly MarginCard[], b: readonly MarginCard[]): boolean {
  return (
    a.length === b.length &&
    a.every((card, at) => {
      const other = b[at];

      return (
        other !== undefined &&
        card.id === other.id &&
        card.thread === other.thread &&
        card.pending === other.pending &&
        card.top === other.top &&
        card.open === other.open
      );
    })
  );
}

type UseMarginCardsResult = {
  drawn: readonly DrawnCard[];
  gone: (id: string) => void;
};

function useMarginCards(cards: readonly MarginCard[], drawing: boolean): UseMarginCardsResult {
  const [held, setHeld] = useState<{
    last: readonly MarginCard[];
    leaving: readonly MarginCard[];
  }>(() => ({ last: cards, leaving: [] }));

  let { leaving } = held;

  if (!sameCards(held.last, cards) || (!drawing && leaving.length > 0)) {
    const standing = new Set(cards.map((card) => card.id));
    const left = held.last.filter((card) => !standing.has(card.id));
    leaving = drawing ? [...leaving.filter((card) => !standing.has(card.id)), ...left] : [];
    setHeld({ last: cards, leaving });
  }

  const gone = useCallback((id: string) => {
    setHeld((now) => ({ last: now.last, leaving: now.leaving.filter((card) => card.id !== id) }));
  }, []);

  return {
    drawn: [
      ...cards.map((card) => ({ ...card, leaving: false })),
      ...leaving.map((card) => ({ ...card, leaving: true })),
    ],
    gone,
  };
}

function MarginSlot({
  card,
  moves,
  slotRef,
  onGone,
  flows = false,
  onPointed,
  children,
}: {
  card: DrawnCard;
  moves: boolean;
  slotRef: (element: HTMLDivElement | null) => void;
  onGone: (id: string) => void;
  flows?: boolean;
  onPointed?: ((id: string | undefined) => void) | undefined;
  children: ReactNode;
}): React.JSX.Element | null {
  const shown = useDisclosure(!card.leaving);
  const { id } = card;
  const pointing = useRef(false);
  const unpoint = useRef(onPointed);
  unpoint.current = onPointed;
  useEffect(() => {
    if (!shown.mounted) onGone(id);
  }, [shown.mounted, onGone, id]);
  useEffect(() => {
    if (!shown.mounted) return;

    return () => {
      if (!pointing.current) return;
      pointing.current = false;
      unpoint.current?.(undefined);
    };
  }, [shown.mounted]);

  if (!shown.mounted) return null;

  return (
    <div
      ref={(element) => {
        shown.ref(element);
        slotRef(card.leaving ? null : element);
      }}
      className={flows ? FLOW_SLOT_CLASS : SLOT_CLASS}
      data-moves={moves && !card.leaving}
      data-leaving={card.leaving ? "true" : undefined}
      inert={card.leaving}
      style={flows ? undefined : { transform: `translateY(${card.top}px)` }}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch" || card.leaving) return;
        pointing.current = true;
        onPointed?.(id);
      }}
      onPointerLeave={() => {
        pointing.current = false;
        onPointed?.(undefined);
      }}
    >
      {children}
    </div>
  );
}

const MARGIN_ROOM = 48 + 288;

const OUTLINE_ROOM = 32;

const READING_WIDTH = 720;

const COMMENT_MARK_CLASS = "description-comment-mark";

const REVEAL_ROOM = 96;

const MENTION_REF = "[data-mention-ref]";

const BLOCK_BUTTON_CLASS = "comment-block-button";

const COMMENT_LAYER_CLASS = "comment-layer";

const YIELDS_TO_SELECTION = (): boolean => false;

const CARD_GAP = 8;

const HUNG_DROP = 28;

const VIEW_EDGE = 16;

const THREAD_PLACE = {
  MARGIN: "margin",
  FLOAT: "float",
  LIST: "list",
} as const;

type ThreadPlace = (typeof THREAD_PLACE)[keyof typeof THREAD_PLACE];

const COMMENT_WORDS = {
  COMMENT: "Comment",
  ADD: "Add a comment",
  REPLY: "Reply",
  RESOLVE: "Resolve",
  REOPEN: "Reopen",
  THING: "Comment",
  EDIT: "Edit",
  DELETE: "Delete",
  DELETE_THREAD: "Delete thread",
  SAVE: "Save",
  CANCEL: "Cancel",
  GONE: "Original content deleted",
  RESOLVED_IT: "resolved this",
  REOPENED_IT: "reopened this",
  EDITED: "edited",
  OPEN_THREAD: "Open thread",
  CLOSE_THREAD: "Close",
  THREAD_SHEET: "Comment thread",
  SHOW_WORDS: "Show in the description",
  SHOW_ELEMENT: "Show on the page",
  DISCARD: "Discard",
  NOT_SENT: "This comment could not be sent.",
  NOT_SENT_MANY: "These comments could not be sent.",
  YOU: "You",
  UNREAD: "Unread",
  PIN_UNREAD: ", unread",
} as const;

interface WriterSubject {
  readonly subject: AgentSubject;
  readonly models: EditAgents["models"];
  readonly onOpen: (() => void) | undefined;
}

function useWriterSubject(
  agents: EditAgents | undefined,
  writer: DescriptionCommentWriter,
): WriterSubject | undefined {
  const agentId = writer.actor === DESCRIPTION_COMMENT_ACTOR.AGENT ? writer.agentId : undefined;
  const line = useTaskListRow(useTaskListCollections().agents, agentId);
  const place = useMentionedPlace();
  const openPlace = useOpenPlace();
  useAgentPending(agentId);

  if (agentId === undefined) return undefined;

  if (agents?.agentNow(agentId) !== undefined) {
    return {
      subject: agentSubject(agents.listedNow(), agentId, NOTHING_HELD, false),
      models: agents.models,
      onOpen: () => agents.onOpen?.(agentId),
    };
  }

  return {
    subject: listedSubject(agentId, line, place),
    models: place.models,
    onOpen:
      line === undefined || openPlace === undefined
        ? undefined
        : () =>
            openPlace({
              kind: LINK_DESTINATION.AGENT,
              ...(line.taskId === null ? undefined : { taskId: line.taskId }),
              agentId,
            }),
  };
}

type UseWriterResult = { author: CommentAuthor; nameRef: ReactNode };

function useWriter(
  writer: DescriptionCommentWriter,
  agents: EditAgents | undefined,
): UseWriterResult {
  const person = usePerson(writer.by);
  const written = useWriterSubject(agents, writer);

  if (written !== undefined) {
    return {
      author: commentAuthor(written.subject.tile),
      nameRef: <AgentActorRef {...written} nameOnly />,
    };
  }

  const member =
    writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER && writer.by === undefined
      ? DELETED_ACCOUNT_ACTOR
      : person;

  return { author: commentAuthor(member), nameRef: <ActorRef actor={member} nameOnly /> };
}

function WrittenComment({
  writer,
  agents,
  said,
  face,
  at,
  now,
  edited,
  unread = false,
  trailing,
  children,
}: {
  writer: DescriptionCommentWriter;
  agents: EditAgents | undefined;
  said?: string;
  face?: ReactNode;
  at: number;
  now: number;
  edited?: ReactNode;
  unread?: boolean;
  trailing?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  const { author, nameRef } = useWriter(writer, agents);

  return (
    <Comment
      author={face === undefined ? author : { ...author, face }}
      nameRef={nameRef}
      said={said}
      at={at}
      now={now}
      edited={edited}
      unread={unread ? COMMENT_WORDS.UNREAD : undefined}
      trailing={trailing}
    >
      {children}
    </Comment>
  );
}

function WriterMark({
  writer,
  agents,
}: {
  writer: DescriptionCommentWriter;
  agents: EditAgents | undefined;
}): ReactNode {
  const person = usePerson(writer.by);
  const written = useWriterSubject(agents, writer);
  const actor: Actor = written === undefined ? person : written.subject.tile;

  return <ActorMark actor={actor} />;
}

function writtenByReader(entry: DescriptionCommentEntry, me: string | undefined): boolean {
  return (
    entry.writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER &&
    me !== undefined &&
    entry.writer.by?.userId === me
  );
}

function EventLine({
  entry,
  agents,
  now,
}: {
  entry: DescriptionCommentEntry;
  agents: EditAgents | undefined;
  now: number;
}): React.JSX.Element {
  const resolved = entry.kind === DESCRIPTION_COMMENT_ENTRY.RESOLVED;

  return (
    <div className="comment-event" data-kind={entry.kind}>
      <WrittenComment
        writer={entry.writer}
        agents={agents}
        said={resolved ? COMMENT_WORDS.RESOLVED_IT : COMMENT_WORDS.REOPENED_IT}
        face={
          <span className="inline-flex size-avatar-comment items-center justify-center">
            <span className="comment-event-mark" aria-hidden="true">
              {resolved ? <CheckIcon /> : <RotateCcwIcon />}
            </span>
          </span>
        }
        at={entry.at}
        now={now}
      />
    </div>
  );
}

interface ThreadDoors {
  readonly control: DescriptionCommentsControl;
  readonly agents: EditAgents | undefined;
  readonly me: string | undefined;
  readonly review?: ThreadReview | undefined;
}

const DELETE_QUESTION: DialogQuestion = {
  title: "Delete this comment?",
  body: `The comment is deleted for everyone. ${IRREVERSIBLE_WORDS}`,
  verb: "Delete comment",
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const DELETE_THREAD_QUESTION: DialogQuestion = {
  title: "Delete this thread?",
  body: `Every comment in it is deleted with it. ${IRREVERSIBLE_WORDS}`,
  verb: "Delete thread",
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const DISCARD_QUESTION: DialogQuestion = {
  title: "Discard this comment?",
  body: `Its words and files are kept nowhere else. ${IRREVERSIBLE_WORDS}`,
  verb: "Discard comment",
  running: "Discarding",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const DISCARD_MANY_QUESTION: DialogQuestion = {
  title: "Discard these comments?",
  body: `Their words and files are kept nowhere else. ${IRREVERSIBLE_WORDS}`,
  verb: "Discard comments",
  running: "Discarding",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

function CommentEdited({
  thread,
  entry,
  editedAt,
  first,
  agents,
  words,
}: {
  thread: DescriptionCommentThread;
  entry: DescriptionCommentEntry;
  editedAt: number;
  first: boolean;
  agents: EditAgents | undefined;
  words: string;
}): React.JSX.Element {
  const { author } = useWriter(entry.writer, agents);

  const history = useCommentEditHistory(
    {
      threadId: thread.id,
      entryId: entry.id,
      authorName: author.name,
      words,
      editedAt,
      shownOf: (version) => (first ? ownWordsOf(thread, version) : version),
    },
    <WriterMark writer={entry.writer} agents={agents} />,
  );

  return <EditedMark history={history} label={COMMENT_WORDS.EDITED} />;
}

function taskHolderOf(taskId: string | undefined): CommentHolder | undefined {
  return taskId === undefined ? undefined : { taskId };
}

function CommentEntry({
  thread,
  entry,
  first,
  doors,
  now,
  unread = false,
}: {
  thread: DescriptionCommentThread;
  entry: DescriptionCommentEntry;
  first: boolean;
  doors: ThreadDoors;
  now: number;
  unread?: boolean;
}): React.JSX.Element {
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);

  const edited = useDraft({
    kind: DRAFT_PLACE.DESCRIPTION_COMMENT,
    taskId: commentHome(doors.control),
    on: { threadId: thread.id, entryId: entry.id },
  });

  const drafts = useDraftWriter();

  const deleting = useConfirmDialog(
    neverBusyAct(() => {
      void doors.control
        .act(
          thread.id,
          first
            ? { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD }
            : { action: DESCRIPTION_COMMENT_ACTION.DELETE, entry: entry.id },
        )
        .then((deleted) => {
          if (deleted)
            drafts.drop((place) => writtenOn(place, thread.id, first ? undefined : entry.id));
        });
    }),
    confirmFailure(FAILURE_SURFACE.DESCRIPTION_COMMENT_DELETE),
  );

  const linkItems = useLinkItems();
  const { holder = taskHolderOf(doors.control.taskId) } = doors.control;

  const linked =
    holder === undefined ? undefined : commentPlace(holder, thread.id, commentSubjectOf(thread));

  const copies = linked === undefined ? [] : keyedLinks(linkItems(linked));

  const mine = writtenByReader(entry, doors.me);
  const shown = first ? ownWordsOf(thread, entry.words ?? "") : (entry.words ?? "");

  const edits: MenuAction[] = mine
    ? [
        {
          label: COMMENT_WORDS.EDIT,
          icon: <GLYPH.RENAME />,
          onSelect: () => setEditing(edited.draft.text === "" ? shown : edited.draft.text),
          chord: MESSAGE_MENU_CHORD.EDIT,
        },
      ]
    : [];

  const deletes: MenuAction[] = [
    ...(mine && !first
      ? [
          {
            label: COMMENT_WORDS.DELETE,
            icon: <TrashIcon />,
            danger: true,
            onSelect: deleting.ask,
            chord: MESSAGE_MENU_CHORD.DELETE,
          },
        ]
      : []),
    ...(first && (mine || entry.writer.actor !== DESCRIPTION_COMMENT_ACTOR.MEMBER)
      ? [
          {
            label: COMMENT_WORDS.DELETE_THREAD,
            icon: <TrashIcon />,
            danger: true,
            onSelect: deleting.ask,
            chord: MESSAGE_MENU_CHORD.DELETE,
          },
        ]
      : []),
  ];

  const groups = [copies, edits, deletes].filter((group) => group.length > 0);
  const settle = first && openThread(thread);

  const settleThread = () =>
    void doors.control.act(thread.id, {
      action: settle ? DESCRIPTION_COMMENT_ACTION.RESOLVE : DESCRIPTION_COMMENT_ACTION.REOPEN,
    });

  const openDate = useWordsDatePicker();
  const latestWords = useRef(entry.words);
  latestWords.current = entry.words;
  const { control } = doors;

  const dates = useMemo<WordsDates | undefined>(
    () =>
      !mine || openDate === undefined
        ? undefined
        : wordsDatesDoor(
            openDate,
            () => latestWords.current,
            (words) => {
              if (words.trim() === "") return;
              void control.act(thread.id, {
                action: DESCRIPTION_COMMENT_ACTION.EDIT,
                entry: entry.id,
                words: words.trim(),
              });
            },
          ),
    [mine, openDate, control, thread.id, entry.id],
  );

  const write = (words: string) => {
    setEditing(words);
    edited.update((was) => ({
      ...was,
      text: words.trim() === "" || words === shown ? "" : words,
    }));
  };

  const save = (files: EditedFiles) => {
    const words = editing?.trim() ?? "";

    if (words === "") {
      deleting.ask();

      return;
    }

    setEditing(undefined);
    edited.update(() => EMPTY_DRAFT);
    const carried = entry.files ?? [];
    void doors.control
      .act(thread.id, {
        action: DESCRIPTION_COMMENT_ACTION.EDIT,
        entry: entry.id,
        words,
        ...filesChanged(carried, files),
      })
      .then((landed) => {
        if (landed) return;
        const kept = new Set(files.kept.map((file) => file.attachmentId));
        edited.update((was) => ({
          ...was,
          attachments: files.added,
          dropped: carried.map((file) => file.attachmentId).filter((id) => !kept.has(id)),
        }));
      });
  };

  const editFiles: EditFilesHolder = {
    files: {
      dropped: edited.draft.dropped ?? [],
      attachments: inlineAttachmentsOf(edited.draft.attachments),
    },
    update: (next) =>
      edited.update((was) => {
        const files = next({
          dropped: was.dropped ?? [],
          attachments: inlineAttachmentsOf(was.attachments),
        });

        return { ...was, dropped: files.dropped, attachments: files.attachments };
      }),
  };

  return (
    <div className="comment-entry" data-entry={entry.id} data-menu-open={menuOpen}>
      <WrittenComment
        writer={entry.writer}
        agents={doors.agents}
        at={entry.at}
        now={now}
        edited={
          entry.editedAt === undefined ? undefined : (
            <CommentEdited
              thread={thread}
              entry={entry}
              editedAt={entry.editedAt}
              first={first}
              agents={doors.agents}
              words={shown}
            />
          )
        }
        unread={unread}
        trailing={
          <>
            <CommentTools>
              {first ? (
                <Tooltip label={settle ? COMMENT_WORDS.RESOLVE : COMMENT_WORDS.REOPEN} fixedCopy>
                  <IconButton
                    size={BUTTON_SIZE.COMPACT}
                    icon={settle ? <CheckIcon /> : <RotateCcwIcon />}
                    label={settle ? COMMENT_WORDS.RESOLVE : COMMENT_WORDS.REOPEN}
                    busy={false}
                    onClick={settleThread}
                  />
                </Tooltip>
              ) : null}
              <CommentMenu groups={groups} onOpenChange={setMenuOpen} />
            </CommentTools>
            <ConfirmDialog
              open
              confirm={deleting}
              question={first ? DELETE_THREAD_QUESTION : DELETE_QUESTION}
            />
          </>
        }
      >
        {editing === undefined ? (
          <WordsDatesContext value={dates}>
            <PostedComment
              taskId={doors.control.taskId}
              files={entry.files ?? NO_FILES}
              words={shown}
            />
          </WordsDatesContext>
        ) : (
          <CommentEditField
            kept={{ taskId: doors.control.taskId, files: entry.files ?? NO_FILES }}
            changes={editFiles}
            value={editing}
            onChange={write}
            onSave={save}
            onCancel={() => setEditing(undefined)}
          />
        )}
      </WrittenComment>
    </div>
  );
}

function CommentEditField({
  kept,
  attached = NO_ATTACHMENTS,
  changes: handed,
  value,
  onChange,
  onSave,
  onCancel,
}: {
  kept:
    | { readonly taskId: string | undefined; readonly files: readonly DescriptionCommentFile[] }
    | undefined;
  attached?: readonly AgentAttachment[];
  changes?: EditFilesHolder | undefined;
  value: string;
  onChange: (words: string) => void;
  onSave: (files: EditedFiles) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [own, setOwn] = useState<EditFiles>({ dropped: [], attachments: attached });
  const changes = handed ?? { files: own, update: setOwn };
  const files = kept?.files ?? NO_FILES;
  const { entries, idOf } = useCommentFileEntries(kept?.taskId, files);

  const held = (edit: EditFiles) => [
    ...entries.filter((entry) => !edit.dropped.includes(idOf(entry) ?? "")),
    ...edit.attachments,
  ];

  const box = useMessageBox({
    draft: useHandedWords(value),
    setDraft: onChange,
    placeholder: COMMENT_WORDS.EDIT,
    label: COMMENT_WORDS.EDIT,
    maxLength: DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS,
    holder: {
      attachments: held(changes.files),
      update: (next) =>
        changes.update((was) => {
          const now = next(held(was));

          return {
            dropped: entries.flatMap((entry) => {
              const id = idOf(entry);

              return id === undefined || now.includes(entry) ? [] : [id];
            }),
            attachments: now.filter((entry) => idOf(entry) === undefined),
          };
        }),
    },
    onLeave: onCancel,
    onSubmit: () => {
      if (box.files.reading) return;
      const held = new Set(box.files.attachments.flatMap((entry) => idOf(entry) ?? []));

      const unheld = files.filter(
        (file) => !entries.some((entry) => idOf(entry) === file.attachmentId),
      );

      onSave({
        kept: [
          ...[...held].flatMap((id) => files.find((file) => file.attachmentId === id) ?? []),
          ...unheld,
        ],
        added: box.files.attachments.filter((entry) => idOf(entry) === undefined),
      });
    },
    focus: true,
  });

  return (
    <MessageBox
      box={box}
      look={REPLY_LOOK[REPLY_VARIANT.EDIT]}
      className="comment-field comment-editing"
      data-variant={REPLY_VARIANT.EDIT}
      beforeSend={
        <Button variant={BUTTON_VARIANT.QUIET} onClick={onCancel}>
          {COMMENT_WORDS.CANCEL}
        </Button>
      }
      send={{ label: COMMENT_WORDS.SAVE, empty: false, held: box.files.reading }}
    />
  );
}

interface EditedFiles {
  readonly kept: readonly DescriptionCommentFile[];
  readonly added: readonly AgentAttachment[];
}

interface EditFiles {
  readonly dropped: readonly string[];
  readonly attachments: readonly AgentAttachment[];
}

interface EditFilesHolder {
  readonly files: EditFiles;
  readonly update: (next: (was: EditFiles) => EditFiles) => void;
}

const NO_FILES: readonly DescriptionCommentFile[] = [];

const NO_ATTACHMENTS: readonly AgentAttachment[] = [];

type FilesChangedResult = {
  readonly keep?: readonly string[];
  readonly attachments?: readonly AgentAttachment[];
};

function filesChanged(
  carried: readonly DescriptionCommentFile[],
  { kept, added }: EditedFiles,
): FilesChangedResult {
  const keep = kept.map((file) => file.attachmentId);

  const same =
    keep.length === carried.length && keep.every((id, at) => carried[at]?.attachmentId === id);

  if (same && added.length === 0) return {};

  return { keep, ...(added.length === 0 ? undefined : { attachments: added }) };
}

function leadQuoteDropped(words: string, quote: string): string {
  const [lead, ...rest] = messageBlocks(words);

  if (lead?.kind !== MESSAGE_BLOCK.QUOTE || lead.words !== replyOf(quote)) return words;
  const own = messageText(rest).trim();

  return own === "" ? words : own;
}

function ownWordsOf(thread: DescriptionCommentThread, words: string): string {
  return thread.page?.element === undefined ? words : leadQuoteDropped(words, thread.quote);
}

function CommentWords({
  words,
  files,
}: {
  words: string;
  files?: WordFiles | undefined;
}): React.JSX.Element {
  const link = useMentionLink();
  const openLink = useOpenLink();

  return (
    <MarkdownMessage
      words={files === undefined ? words : withFileImages(words, files.names)}
      className="comment-words block text-body-foreground wrap-anywhere"
      link={link}
      openLink={openLink}
      picture={
        files === undefined
          ? undefined
          : (src) => {
              const name = fileNameOf(src);

              return name === undefined ? undefined : files.chip(name);
            }
      }
    />
  );
}

const FILE_SOURCE = "#file:";

function withFileImages(words: string, names: ReadonlySet<string>): string {
  let written = "";
  let at = 0;

  for (const marker of fileMarkers(words)) {
    if (!names.has(marker.name)) continue;
    written += `${words.slice(at, marker.start)}![](${FILE_SOURCE}${encodeURIComponent(marker.name)})`;
    at = marker.end;
  }

  return written + words.slice(at);
}

function fileNameOf(src: string): string | undefined {
  if (!src.startsWith(FILE_SOURCE)) return undefined;

  try {
    return decodeURIComponent(src.slice(FILE_SOURCE.length));
  } catch {
    return undefined;
  }
}

function CommentBody({
  chips,
  words,
  folded = false,
}: {
  chips: readonly FileChip[];
  words: string;
  folded?: boolean | undefined;
}): React.JSX.Element {
  const shown = useWordFiles(chips, words);

  return (
    <>
      {folded ? null : <CommentFiles chips={shown.beside} />}
      <CommentWords words={words} files={shown.named} />
      {shown.viewer}
    </>
  );
}

function commentHome(control: DescriptionCommentsControl): string {
  return commentsHome(control) ?? "";
}

function PostedComment({
  taskId,
  files,
  words,
  folded,
}: {
  taskId: string | undefined;
  files: readonly DescriptionCommentFile[];
  words: string;
  folded?: boolean | undefined;
}): React.JSX.Element {
  return <CommentBody chips={useCommentFileChips(taskId, files)} words={words} folded={folded} />;
}

interface CommentReview {
  readonly open: boolean;
  readonly onHold: (words: string, attachments: readonly AgentAttachment[]) => boolean;
}

function ReplyField({
  label,
  place,
  onSend,
  onCancel,
  autoFocus,
  failure,
  variant = REPLY_VARIANT.REPLY,
  review,
  files: opening,
  toOf,
}: {
  label: string;
  place: CommentPlace;
  onSend: (
    words: string,
    clientKey: string,
    attachments: readonly AgentAttachment[],
  ) => Promise<boolean>;
  onCancel?: (() => void) | undefined;
  autoFocus: boolean;
  failure?: string | undefined;
  variant?: ReplyVariant;
  review?: CommentReview | undefined;
  files?: readonly AgentAttachment[] | undefined;
  toOf: (words: string) => ReactNode;
}): React.JSX.Element {
  const { draft, update } = useDraft(place);
  const [held, setHeld] = useState<readonly AgentAttachment[]>(opening ?? NO_ATTACHMENTS);
  const words = draft.text;
  const setWords = (text: string) => update((was) => ({ ...was, text }));

  const box = useMessageBox({
    draft: useHandedWords(words),
    setDraft: setWords,
    placeholder: label,
    label,
    maxLength: DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS,
    onLeave: onCancel,
    onSubmit: () => submit(),
    focus: autoFocus,
    holder: { attachments: held, update: (next) => setHeld(next) },
  });

  const { files } = box;
  const attempt = useRef<CommentSend | undefined>(undefined);
  const lines = useSelector(unsentLines.store);
  const unsent = lines.filter((each) => Equal.equals(each.place, place)).map(({ send }) => send);
  const keepUnsent = unsentLines.set;

  const addUnsent = (sends: readonly CommentSend[]) =>
    keepUnsent((all) => [...all, ...sends.map((send) => ({ place, send }))]);

  const dropUnsent = () =>
    keepUnsent((all) => all.filter((each) => !Equal.equals(each.place, place)));

  const wordsNow = useRef(words);
  wordsNow.current = words;
  const standing = useRef(true);
  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);

  const takeBack = (sends: readonly CommentSend[]) => {
    const [first] = sends;

    if (first === undefined) return;
    attempt.current = first;

    const back = heldAhead(
      { text: first.words, attachments: first.attachments },
      { text: wordsNow.current, attachments: files.now() },
      DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS,
    );

    if (sends.length > 1 || !standing.current || back === undefined) {
      addUnsent(sends);

      return;
    }

    update((now) => ({ ...now, text: back.text }));
    files.set(back.attachments);
  };

  const go = (out: CommentSend) => {
    void onSend(out.words, out.key, out.attachments).then((sent) => {
      if (!sent) takeBack([out]);
    });
  };

  const send = () => {
    const trimmed = words.trim();

    if (trimmed === "" || files.reading || unsent.length > 0) return;
    const { attachments } = files;
    const was = attempt.current;
    const same = was?.words === trimmed && sameFiles(was.attachments, attachments);
    attempt.current = undefined;
    setWords("");
    files.set([]);
    go({
      words: trimmed,
      attachments,
      key: same ? was.key : crypto.randomUUID(),
    });
  };

  const hold = () => {
    const trimmed = words.trim();

    if (review === undefined || trimmed === "" || files.reading || unsent.length > 0) return;
    const { attachments } = files;

    if (!review.onHold(trimmed, attachments)) return;
    attempt.current = undefined;
    setWords("");
    files.set([]);
  };

  const holds = review?.open === true;
  const submit = holds ? hold : send;

  const other =
    review === undefined || holds ? undefined : (
      <Button disabled={words.trim() === "" || files.reading || unsent.length > 0} onClick={hold}>
        {PAGE_REVIEW_WORDS.START}
      </Button>
    );

  const retry = () => {
    if (unsent.length === 0) return;
    dropUnsent();

    for (const each of unsent) go(each);
  };

  const discard = useConfirmDialog(
    neverBusyAct(() => {
      dropUnsent();
      attempt.current = undefined;
    }),
    confirmFailure(FAILURE_SURFACE.DESCRIPTION_COMMENT_DISCARD),
    { subject: unsent.length > 0 },
  );

  return (
    <div className="comment-reply" data-variant={variant}>
      {toOf(words)}
      <MessageBox
        box={box}
        look={REPLY_LOOK[variant]}
        className="comment-field"
        data-variant={variant}
        data-held={files.attachments.length > 0 || files.reading || box.dictating}
        data-row={
          variant === REPLY_VARIANT.REPLY &&
          words === "" &&
          other === undefined &&
          failure === undefined &&
          box.note === undefined &&
          !(files.attachments.length > 0 || files.reading || box.dictating)
        }
        {...files.drop.target}
        head={
          unsent.length === 0 ? null : (
            <div className="comment-unsent" data-unsent="">
              {unsent.map((each) => (
                <CommentBody
                  key={each.key}
                  chips={attachmentChips(each.attachments)}
                  words={each.words}
                />
              ))}
              <ErrorState
                onRetry={retry}
                failure={failureShown({
                  surface: FAILURE_SURFACE.DESCRIPTION_COMMENT_SEND,
                  cause:
                    failure === undefined ? FAILURE_CONDITION.NOT_KEPT : FAILURE_CONDITION.REFUSED,
                })}
                also={
                  <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={discard.ask}>
                    {COMMENT_WORDS.DISCARD}
                  </TextButton>
                }
              >
                {failure ??
                  (unsent.length === 1 ? COMMENT_WORDS.NOT_SENT : COMMENT_WORDS.NOT_SENT_MANY)}
              </ErrorState>
              <ConfirmDialog
                open
                confirm={discard}
                question={unsent.length === 1 ? DISCARD_QUESTION : DISCARD_MANY_QUESTION}
              />
            </div>
          )
        }
        actions={other}
        send={{
          label: holds
            ? PAGE_REVIEW_WORDS.ADD
            : label === COMMENT_WORDS.ADD
              ? COMMENT_WORDS.COMMENT
              : COMMENT_WORDS.REPLY,
          empty: words.trim() === "",
          held: files.reading || unsent.length > 0,
        }}
        notes={[
          unsent.length === 0 && failure !== undefined
            ? {
                words: failure,
                failure: failureShown({
                  surface: FAILURE_SURFACE.DESCRIPTION_COMMENT_SEND,
                  cause: FAILURE_CONDITION.REFUSED,
                  refused: true,
                }),
              }
            : undefined,
        ]}
      />
    </div>
  );
}

function writtenOn(place: DraftPlace, threadId: string, entryId: string | undefined): boolean {
  if (place.kind !== DRAFT_PLACE.DESCRIPTION_COMMENT || !("threadId" in place.on)) return false;

  if (place.on.threadId !== threadId) return false;

  return entryId === undefined || ("entryId" in place.on && place.on.entryId === entryId);
}

type CommentPlace = DescriptionCommentPlace | BrowserNotePlace;

interface CommentSend {
  readonly words: string;
  readonly attachments: readonly AgentAttachment[];
  readonly key: string;
}

const unsentLines = heldLines<{
  readonly place: CommentPlace;
  readonly send: CommentSend;
}>();

function sameFiles(was: readonly AgentAttachment[], now: readonly AgentAttachment[]): boolean {
  return was.length === now.length && was.every((file, at) => file === now[at]);
}

function GoneQuote({
  thread,
  onShowWords,
}: {
  thread: DescriptionCommentThread;
  onShowWords?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <>
      <div className="comment-gone">
        <TrashIcon />
        {COMMENT_WORDS.GONE}
      </div>
      <ThreadQuote thread={thread} gone onShowWords={onShowWords} />
    </>
  );
}

function QuoteLine({
  words,
  label,
  gone = false,
  onShow,
}: {
  words: string;
  label: string;
  gone?: boolean;
  onShow?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <CommentQuote
      words={words}
      struck={gone}
      show={onShow === undefined ? undefined : { label, onShow }}
    />
  );
}

function ThreadQuote({
  thread,
  gone = false,
  onShowWords,
}: {
  thread: DescriptionCommentThread;
  gone?: boolean;
  onShowWords?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <QuoteLine
      words={thread.quote}
      label={thread.page === undefined ? COMMENT_WORDS.SHOW_WORDS : COMMENT_WORDS.SHOW_ELEMENT}
      gone={gone}
      onShow={onShowWords}
    />
  );
}

function CommentCard({
  place,
  open,
  hover = CARD_HOVER.NONE,
  lit,
  children,
  ...data
}: {
  place: ThreadPlace;
  open: boolean;
  hover?: CardHover;
  lit?: boolean | undefined;
  "data-thread"?: string | undefined;
  "data-status"?: DescriptionCommentThread["status"] | undefined;
  "data-pointed"?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const settled = open && place === THREAD_PLACE.LIST;

  return (
    <Card
      look={open ? CARD_LOOK.WELL : CARD_LOOK.SURFACE}
      shadow={settled ? CARD_SHADOW.NONE : open ? CARD_SHADOW.MENU : CARD_SHADOW.SOFT}
      corner={CARD_CORNER.CARD}
      padding={CARD_PADDING.NONE}
      hover={hover}
      lit={lit}
      className="comment-card text-body text-foreground data-[open=false]:cursor-press"
      data-open={String(open)}
      {...data}
    >
      {children}
    </Card>
  );
}

function ThreadHead({
  replies,
  onClose,
}: {
  replies: number;
  onClose: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <div className="comment-thread-head">
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL}>
        {COMMENT_WORDS.COMMENT}
      </Text>
      {replies === 0 ? null : (
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {countWords(replies, TERM.REPLY)}
        </Text>
      )}
      {onClose === undefined ? null : (
        <span className="ms-auto inline-flex">
          <Tooltip label={COMMENT_WORDS.CLOSE_THREAD} fixedCopy>
            <IconButton
              size={BUTTON_SIZE.COMPACT}
              icon={<GLYPH.CLOSE />}
              label={COMMENT_WORDS.CLOSE_THREAD}
              onClick={onClose}
            />
          </Tooltip>
        </span>
      )}
    </div>
  );
}

function ThreadMessages({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Card
      corner={CARD_CORNER.CARD}
      padding={CARD_PADDING.NONE}
      shadow={CARD_SHADOW.SOFT}
      className="comment-messages"
    >
      {children}
    </Card>
  );
}

function CardHead({ children }: { children: ReactNode }): React.JSX.Element | null {
  if (children === undefined || children === null) return null;

  return (
    <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
      {children}
    </ScrollArea>
  );
}

function CommentsRow({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="comments-row [.comments-row+&]:mt-control-gap">{children}</div>;
}

function useThreadLook(thread: DescriptionCommentThread, open: boolean, doors: ThreadDoors): void {
  const { look } = doors.control;
  const { me } = doors;
  const shown = useRef(thread);
  shown.current = thread;

  const stay = useMemo(
    () =>
      readMarkStay((id, readMark) => {
        if (look === undefined || me === undefined || shown.current.id !== id) return;

        if (threadLookSends(shown.current, me, readMark)) look(id, readMark);
      }),
    [look, me],
  );

  const { id } = thread;
  const newest = threadComments(thread).length;

  useEffect(() => {
    if (!open) return;
    stay.open(id);

    return () => stay.left();
  }, [open, id, stay]);

  useEffect(() => {
    if (open) stay.moved(id, newest);
  }, [open, id, newest, stay]);
}

function ThreadCard({
  thread,
  open,
  place,
  doors,
  onOpen,
  onClose,
  quote = false,
  mediaSrc,
  pointed = false,
  unread = false,
  onShowWords,
}: {
  thread: DescriptionCommentThread;
  open: boolean;
  place: ThreadPlace;
  doors: ThreadDoors;
  onOpen?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  quote?: boolean;
  mediaSrc?: string | undefined;
  pointed?: boolean;
  unread?: boolean;
  onShowWords?: (() => void) | undefined;
}): React.JSX.Element {
  const now = useMinute();
  useThreadLook(thread, open, doors);

  const comments = thread.entries.filter(
    (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT,
  );

  const [first] = comments;

  const isMedia = thread.scope === DESCRIPTION_COMMENT_SCOPE.MEDIA || thread.media !== undefined;

  const gone = !isMedia && thread.anchor === undefined && thread.page === undefined;

  const note = doors.control.notes.get(thread.id);
  const { review } = doors;
  const heldReplies = review?.held.filter((comment) => comment.reply?.threadId === thread.id) ?? [];
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!open) setPressed(false);
  }, [open]);

  const timestampMs = thread.media?.timestampMs;

  const mediaThumb =
    quote && isMedia && mediaSrc !== undefined ? (
      <MediaCommentThumb
        src={mediaSrc}
        region={thread.media?.region}
        show={
          onShowWords === undefined
            ? undefined
            : { label: MEDIA_COMMENT_WORDS.SHOW_ON_IMAGE, onShow: onShowWords }
        }
      />
    ) : undefined;

  const mediaTime =
    timestampMs === undefined ? undefined : (
      <MediaTimestampHead timestampMs={timestampMs} onJump={onShowWords} />
    );

  const mediaHead =
    mediaThumb !== undefined && mediaTime !== undefined ? (
      <div className="flex flex-col items-start gap-tight-gap">
        {mediaThumb}
        {mediaTime}
      </div>
    ) : (
      (mediaThumb ?? mediaTime)
    );

  const head = gone ? (
    <GoneQuote thread={thread} onShowWords={onShowWords} />
  ) : isMedia ? (
    mediaHead
  ) : quote ? (
    <ThreadQuote thread={thread} onShowWords={onShowWords} />
  ) : undefined;

  if (!open) {
    const replies = comments.slice(1);

    const faces = [
      ...new Map(replies.map((entry) => [JSON.stringify(entry.writer), entry.writer])).values(),
    ];

    return (
      <CommentCard
        place={place}
        open={false}
        hover={CARD_HOVER.WASH}
        lit={pointed}
        data-pointed={pointed}
        data-thread={thread.id}
      >
        {head}
        {first === undefined ? null : (
          <WrittenComment writer={first.writer} agents={doors.agents} at={first.at} now={now}>
            <div className="comment-clamp line-clamp-3">
              <PostedComment
                taskId={doors.control.taskId}
                files={first.files ?? NO_FILES}
                words={ownWordsOf(thread, first.words ?? "")}
                folded
              />
            </div>
          </WrittenComment>
        )}
        <CardPress
          reach={CARD_PRESS_REACH.CARD}
          alsoPressedBy={MENTION_REF}
          corner={CARD_PRESS_CORNER.MENU}
          onPress={() => {
            setPressed(true);
            onOpen?.();
          }}
        >
          {replies.length === 0 ? (
            <VisuallyHidden>{COMMENT_WORDS.OPEN_THREAD}</VisuallyHidden>
          ) : (
            <span className="mt-control-gap flex items-center gap-item-gap text-label-inline text-foreground">
              <span className="inline-flex">
                {faces.map((writer) => (
                  <WriterMark key={JSON.stringify(writer)} writer={writer} agents={doors.agents} />
                ))}
              </span>
              {countWords(replies.length, TERM.REPLY)}
              <span className="comment-time">
                {" · "}
                <Time at={replies.at(-1)?.at ?? thread.updatedAt} now={now} />
              </span>
              <ChevronDownIcon
                className="size-menu-chevron text-muted-foreground"
                aria-hidden="true"
              />
            </span>
          )}
        </CardPress>
      </CommentCard>
    );
  }

  return (
    <CommentCard place={place} open data-thread={thread.id} data-status={thread.status}>
      <ThreadHead replies={Math.max(0, comments.length - 1)} onClose={onClose} />
      <ThreadMessages>
        <CardHead>{head}</CardHead>
        <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
          <div className="comment-entries">
            {thread.entries.map((entry) =>
              entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT ? (
                <CommentEntry
                  key={entry.id}
                  thread={thread}
                  entry={entry}
                  first={entry.id === first?.id}
                  doors={doors}
                  now={now}
                  unread={unread && entry.id === first?.id}
                />
              ) : entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED ? null : (
                <EventLine key={entry.id} entry={entry} agents={doors.agents} now={now} />
              ),
            )}
            {review === undefined
              ? null
              : heldReplies.map((comment) => (
                  <PendingPageComment
                    key={comment.clientKey}
                    comment={comment}
                    review={review}
                    busy={review.sending}
                  />
                ))}
          </div>
        </ScrollArea>
      </ThreadMessages>
      {thread.status === DESCRIPTION_COMMENT_STATUS.OPEN ? (
        <ReplyField
          label={COMMENT_WORDS.REPLY}
          place={{
            kind: DRAFT_PLACE.DESCRIPTION_COMMENT,
            taskId: commentHome(doors.control),
            on: { threadId: thread.id },
          }}
          toOf={(words) => (
            <CommentsTo control={doors.control} comments={[{ thread, words }]} belowThread />
          )}
          autoFocus={pressed}
          failure={note}
          review={
            review === undefined || (thread.page === undefined && thread.media === undefined)
              ? undefined
              : {
                  open: review.held.length > 0,
                  onHold: (words, attachments) => review.holdReply(thread, words, attachments),
                }
          }
          onCancel={onClose}
          onSend={(words, clientKey, attachments) =>
            doors.control.act(thread.id, {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey,
              words,
              ...(attachments.length === 0 ? undefined : { attachments }),
            })
          }
        />
      ) : null}
    </CommentCard>
  );
}

interface FirstComment {
  readonly id: string;
  readonly clientKey: string;
  readonly words: string;
  readonly attachments?: readonly AgentAttachment[];
}

export function NewCommentCard({
  draft,
  place = THREAD_PLACE.FLOAT,
  head,
  onSend,
  onCancel,
  review,
  files,
  toOf,
}: {
  draft: CommentPlace;
  place?: ThreadPlace;
  head?: ReactNode;
  onSend: (
    words: string,
    clientKey: string,
    attachments: readonly AgentAttachment[],
  ) => Promise<boolean>;
  onCancel: () => void;
  review?: CommentReview | undefined;
  files?: readonly AgentAttachment[] | undefined;
  toOf: (words: string) => ReactNode;
}): React.JSX.Element {
  return (
    <CommentCard place={place} open data-thread={PENDING_THREAD}>
      <CardHead>{head}</CardHead>
      <ReplyField
        label={COMMENT_WORDS.ADD}
        place={draft}
        files={files}
        toOf={toOf}
        autoFocus
        onCancel={onCancel}
        variant={REPLY_VARIANT.FIRST}
        review={
          review === undefined
            ? undefined
            : {
                open: review.open,
                onHold: (words, attachments) => {
                  if (!review.onHold(words, attachments)) return false;
                  onCancel();

                  return true;
                },
              }
        }
        onSend={onSend}
      />
    </CommentCard>
  );
}

export function NoteQuote({ words }: { words: string }): React.JSX.Element {
  return <QuoteLine words={words} label={COMMENT_WORDS.SHOW_ELEMENT} />;
}

function PendingCard({
  on,
  place = THREAD_PLACE.MARGIN,
  head,
  doors,
  begin,
  onStarted,
  onCancel,
  review,
  files,
}: {
  on: { readonly quote: string; readonly scope: DescriptionCommentThread["scope"] };
  place?: ThreadPlace;
  head?: ReactNode;
  doors: ThreadDoors;
  begin: (first: FirstComment) => DescriptionCommentStart;
  onStarted: (threadId: string) => void;
  onCancel: () => void;
  review?: CommentReview | undefined;
  files?: readonly AgentAttachment[] | undefined;
}): React.JSX.Element {
  return (
    <NewCommentCard
      draft={{ kind: DRAFT_PLACE.DESCRIPTION_COMMENT, taskId: commentHome(doors.control), on }}
      place={place}
      head={head}
      files={files}
      toOf={(words) => <CommentsTo control={doors.control} comments={[{ words }]} />}
      onCancel={onCancel}
      review={review}
      onSend={(words, clientKey, attachments) => {
        const started = doors.control.start(
          begin({
            id: clientKey,
            clientKey,
            words,
            ...(attachments.length === 0 ? undefined : { attachments }),
          }),
        );

        onStarted(clientKey);

        return started.then((answer) => !("note" in answer));
      }}
    />
  );
}

function descriptionBegin(
  pending: PendingThread,
  text: string,
): (first: FirstComment) => DescriptionCommentStart {
  return (first) => {
    const saved = pending.text === undefined ? pending : textChange(pending.text, text)(pending);

    return {
      ...first,
      scope: pending.scope,
      quote: pending.quote,
      ...(saved === undefined
        ? { anchor: { from: pending.from, to: pending.to }, text: pending.text ?? text }
        : { anchor: { from: saved.from, to: saved.to }, text }),
    };
  };
}

function drawnOffset(root: HTMLElement, node: globalThis.Node, offset: number): number {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);

  return range.toString().length;
}

function ownWords(unit: HTMLElement, block: HTMLElement) {
  const from = drawnOffset(unit, block, 0);
  const quote = ownRange(block).toString().trimEnd();

  return { quote, from, to: from + quote.length };
}

function ownRange(block: HTMLElement): Range {
  const nested = [...block.childNodes].findIndex(
    (child) => child instanceof HTMLElement && (child.tagName === "UL" || child.tagName === "OL"),
  );

  const range = document.createRange();
  range.selectNodeContents(block);

  if (nested >= 0) range.setEnd(block, nested);

  return range;
}

function threaded(block: HTMLElement): boolean {
  const own = ownRange(block);

  return [...block.querySelectorAll(`.${COMMENT_MARK_CLASS}[data-threads]`)].some((mark) =>
    own.intersectsNode(mark),
  );
}

function sourceSpan(
  unit: HTMLElement,
  section: DescriptionSection,
  drawn: { readonly from: number; readonly to: number },
): { readonly from: number; readonly to: number } | undefined {
  const span = textChange(unit.textContent, section.text)(drawn);

  return span === undefined
    ? undefined
    : { from: section.from + span.from, to: section.from + span.to };
}

function pendingOf(
  unit: HTMLElement,
  section: DescriptionSection,
  drawn: { readonly from: number; readonly to: number },
  scope: PendingThread["scope"],
  quote: string,
): PendingThread | undefined {
  const span = sourceSpan(unit, section, drawn);

  return span === undefined
    ? undefined
    : { ...span, scope, quote: quote.slice(0, DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS) };
}

function sameTops(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  return a.size === b.size && [...b].every(([id, top]) => a.get(id) === top);
}

function topIn(body: HTMLElement, element: Element): number {
  return element.getBoundingClientRect().top - body.getBoundingClientRect().top;
}

interface LineAt {
  readonly top: number;
  readonly middle: number;
}

function firstLineIn(body: HTMLElement, element: Element): LineAt {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, (node) =>
    (node.textContent ?? "").trim() === "" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  );

  const words = walker.nextNode();
  const range = document.createRange();
  range.selectNodeContents(words ?? element);
  const line = [...range.getClientRects()].find((rect) => rect.height > 0);
  const top = body.getBoundingClientRect().top;

  if (line === undefined) return { top: topIn(body, element), middle: topIn(body, element) };

  return { top: line.top - top, middle: (line.top + line.bottom) / 2 - top };
}

function viewIn(scroller: HTMLElement | null, body: HTMLElement | null): MarginView | undefined {
  if (scroller === null || body === null) return undefined;
  const at = topIn(body, scroller) + scroller.clientTop;

  return { top: at + VIEW_EDGE, bottom: at + scroller.clientHeight - VIEW_EDGE };
}

function levelWith(body: HTMLElement, y: number): Element | undefined {
  const box = body.getBoundingClientRect();

  if (y < box.top || y >= box.bottom) return undefined;

  return document
    .elementsFromPoint(box.left + box.width / 2, y)
    .find((each) => body.contains(each) && each.closest(`.${COMMENT_LAYER_CLASS}`) === null);
}

function blockAt(
  target: EventTarget | null,
  unitClass: string,
): { block: HTMLElement; unit: HTMLElement } | undefined {
  if (!(target instanceof HTMLElement)) return undefined;
  const unit = target.closest<HTMLElement>(`.${unitClass}`);

  if (unit === null) return undefined;

  if (target.tagName === "UL" || target.tagName === "OL") return undefined;
  const item = target.closest<HTMLElement>("li");

  if (item !== null && unit.contains(item)) return { block: item, unit };
  let block: HTMLElement | null = target;

  while (block !== null && block.parentElement !== unit) block = block.parentElement;

  return block === null ? undefined : { block, unit };
}

let litThreadsSheet: CSSStyleSheet | undefined;

function drawLitThreads(threads: readonly string[]): void {
  if (!("CSSStyleSheet" in globalThis) || !("adoptedStyleSheets" in document)) return;

  if (litThreadsSheet === undefined) {
    litThreadsSheet = new CSSStyleSheet();
    writeWithheldSheet(litThreadsSheet, "");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, litThreadsSheet];
  }

  writeWithheldSheet(
    litThreadsSheet,
    threads
      .map(
        (thread) =>
          `.description-document-body .${COMMENT_MARK_CLASS}[data-threads~="${thread}"] { padding-bottom: 1px; border-bottom: 1.5px solid var(--comment-mark-active-edge); background: var(--comment-mark-active); }`,
      )
      .join("\n"),
  );
}

const THREAD_ITSELF = '.comment-card, [role="menu"], [role="dialog"], [role="alertdialog"]';

const KEEPS_THREAD_OPEN = [
  ".comment-card",
  `.${COMMENT_MARK_CLASS}`,
  ".comment-count",
  ".comment-bubble",
  ".comment-block-button",
  '[role="menu"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
].join(", ");

const NO_LAYER: RefObject<HTMLElement | null> = { current: null };

export function DescriptionCommentLayer({
  body,
  scroller,
  shown: descriptionShown,
  unitClass,
  sections,
  text,
  doors,
  editor,
  outlined = false,
}: {
  body: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  shown: boolean;
  unitClass: string;
  sections: readonly DescriptionSection[];
  text: string;
  doors: ThreadDoors;
  editor: RefObject<DescriptionEditorHandle | undefined> | undefined;
  outlined?: boolean | undefined;
}): React.JSX.Element | null {
  const { active, onActive, pending, revealed, listing, onListing } = useCommentFocus();
  const setPending = useContext(PendingSetter);
  const [wide, setWide] = useState(true);
  const [tops, setTops] = useState<ReadonlyMap<string, number>>(new Map());
  const [hung, setHung] = useState<ReadonlyMap<string, number>>(new Map());
  const [cardRoom, setCardRoom] = useState<number | undefined>(undefined);
  const [anchors, setAnchors] = useState<ReadonlyMap<string, number>>(new Map());
  const [lines, setLines] = useState<ReadonlyMap<string, number>>(new Map());

  const [hovered, setHovered] = useState<
    { top: number; middle: number; start: () => void } | undefined
  >(undefined);

  const [onBlocks, setOnBlocks] = useState(false);
  const [pointed, setPointed] = useState<string | undefined>(undefined);
  const [cardPointed, setCardPointed] = useState<string | undefined>(undefined);
  const caretOpened = useRef(false);
  const pressing = useRef(false);
  const touching = useRef(false);

  const [bubble, setBubble] = useState<
    { words: () => DOMRect | undefined; coarse: boolean; start: () => void } | undefined
  >(undefined);

  const cards = useRef(new Map<string, HTMLDivElement>());
  const settled = useRef(new Set<string>());

  const open = doors.control.threads
    .filter(openThread)
    .sort((one, other) => (anchors.get(one.id) ?? 0) - (anchors.get(other.id) ?? 0));

  const marginCards = useMarginCards(
    [
      ...open.map((thread) => ({
        id: thread.id,
        thread,
        pending: undefined,
        top: tops.get(thread.id) ?? 0,
        open: active === thread.id,
      })),
      ...(pending === undefined
        ? []
        : [
            {
              id: PENDING_THREAD,
              thread: undefined,
              pending,
              top: tops.get(PENDING_THREAD) ?? 0,
              open: true,
            },
          ]),
    ],
    wide,
  );

  useEffect(() => {
    const element = scroller.current;

    if (element === null) return;

    const measure = () => {
      setWide(
        element.clientWidth >= READING_WIDTH + 2 * MARGIN_ROOM + (outlined ? OUTLINE_ROOM : 0),
      );
      setCardRoom(Math.max(0, element.clientHeight - 2 * VIEW_EDGE));
      setResized((count) => count + 1);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [scroller, outlined]);

  const anchorOf = useCallback(
    (thread: string, section: string): Element | undefined => {
      const element = body.current;

      if (element === null) return undefined;
      const mark = element.querySelector(`.${COMMENT_MARK_CLASS}[data-threads~="${thread}"]`);

      if (mark !== null) return mark;
      const at = sections.findIndex((each) => each.heading === section);

      return (at < 0 ? undefined : element.querySelectorAll(`.${unitClass}`)[at]) ?? element;
    },
    [body, sections, unitClass],
  );

  const startedOn = useRef<(LineAt & { pending: PendingThread }) | undefined>(undefined);

  const startedLine = useCallback(
    (element: HTMLElement): LineAt => {
      const line = startedOn.current;

      if (line !== undefined && line.pending === pending) return line;
      const selection = window.getSelection();

      const words =
        selection === null || selection.rangeCount === 0 || selection.isCollapsed
          ? undefined
          : selection.getRangeAt(0).getBoundingClientRect();

      if (words === undefined || pending === undefined) return { top: 0, middle: 0 };
      const top = words.top - element.getBoundingClientRect().top;
      startedOn.current = { pending, top, middle: top + words.height / 2 };

      return startedOn.current;
    },
    [pending],
  );

  const anchorAt = useCallback(
    (thread: string, section: string): LineAt | undefined => {
      const element = body.current;
      const anchor = anchorOf(thread, section);

      if (element === null || anchor === undefined) return undefined;

      if (thread === PENDING_THREAD && anchor === element) return startedLine(element);

      return {
        top: anchor === element ? 0 : topIn(element, anchor),
        middle: firstLineIn(element, anchor).middle,
      };
    },
    [body, anchorOf, startedLine],
  );

  const { threads } = doors.control;
  const [resized, setResized] = useState(0);
  const unmeasured = useRef(false);
  useEffect(() => {
    const element = body.current;

    if (element === null) return;

    if (unmeasured.current) {
      unmeasured.current = false;
      setResized((count) => count + 1);
    }

    let frame: number | undefined;

    const observer = new ResizeObserver(() => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        setResized((count) => count + 1);
      });
    });

    observer.observe(element);

    for (const card of cards.current.values()) observer.observe(card);

    return () => {
      observer.disconnect();

      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [body, threads, pending, wide, active]);
  useLayoutEffect(() => {
    unmeasured.current = body.current === null;

    const placed = [
      ...threads.filter(openThread).map((thread) => ({ id: thread.id, section: thread.section })),
      ...(pending === undefined ? [] : [{ id: PENDING_THREAD, section: "" }]),
    ].flatMap(({ id, section }) => {
      const at = anchorAt(id, section);

      return at === undefined
        ? []
        : [{ id, ...at, height: cards.current.get(id)?.offsetHeight ?? 0 }];
    });

    const view = viewIn(scroller.current, body.current);

    const next = marginTops(
      placed,
      active ?? (pending === undefined ? undefined : PENDING_THREAD),
      CARD_GAP,
      view,
    );

    setTops((held) => (sameTops(held, next) ? held : next));

    const nextHung = new Map(
      placed.map((card) => [
        card.id,
        view === undefined
          ? card.top + HUNG_DROP
          : hungTop(card.top, HUNG_DROP, card.height, CARD_GAP, view),
      ]),
    );

    setHung((held) => (sameTops(held, nextHung) ? held : nextHung));
    const nextAnchors = new Map(placed.map((card) => [card.id, card.top]));
    setAnchors((held) => (sameTops(held, nextAnchors) ? held : nextAnchors));
    const nextLines = new Map(placed.map((card) => [card.id, card.middle]));
    setLines((held) => (sameTops(held, nextLines) ? held : nextLines));
  }, [threads, pending, active, anchorAt, text, wide, resized]);

  const scrolled = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const element = scroller.current;
    const room = body.current;

    if (revealed === undefined || element === null || room === null) return;

    if (scrolled.current === revealed.ask) return;
    const asked = doors.control.threads.find((each) => each.id === revealed.thread);

    if (!doors.control.read || asked === undefined) return;

    if (!openThread(asked)) return;
    const at = anchorAt(asked.id, asked.section);

    if (at === undefined) return;
    scrolled.current = revealed.ask;
    element.scrollTop +=
      room.getBoundingClientRect().top + at.top - element.getBoundingClientRect().top - REVEAL_ROOM;
    setResized((count) => count + 1);
  });

  const listedAsk = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (revealed === undefined || listedAsk.current === revealed.ask) return;
    const asked = doors.control.threads.find((each) => each.id === revealed.thread);

    if (asked === undefined || openThread(asked)) return;
    listedAsk.current = revealed.ask;
    onListing(COMMENTS_FILTER.RESOLVED);
  }, [revealed, doors.control.threads, onListing]);
  useEffect(() => {
    if (pending !== undefined && listing !== undefined) onListing(undefined);
  }, [pending, listing, onListing]);
  const [listTop, setListTop] = useState(0);
  useLayoutEffect(() => {
    const room = body.current;
    const toggle = room?.querySelector(`.${COMMENTS_TOGGLE_CLASS}`);

    if (listing === undefined || room === null || toggle == null) return;
    const top = toggle.getBoundingClientRect().bottom - room.getBoundingClientRect().top + CARD_GAP;
    setListTop((held) => (Math.abs(held - top) < 1 ? held : top));
  });

  const activeNow = useEffectEvent(() => active);

  useEffect(() => {
    const element = body.current;
    const room = scroller.current;

    if (element === null) return;

    const pointBlock = (target: EventTarget | null) => {
      if (target instanceof HTMLHRElement) {
        setHovered(undefined);

        return;
      }

      const found = blockAt(target, unitClass);

      if (found === undefined) return;

      if (threaded(found.block)) {
        setHovered(undefined);

        return;
      }

      if (editor !== undefined) {
        setHovered({
          ...firstLineIn(element, found.block),
          start: () => {
            const span = editor.current?.blockSpan(found.block);

            if (span === undefined) return;
            const begun = editorPending(span, DESCRIPTION_COMMENT_SCOPE.BLOCK);
            startedOn.current = { pending: begun, ...firstLineIn(element, found.block) };
            setPending(begun);
          },
        });

        return;
      }

      const index = [...element.querySelectorAll(`.${unitClass}`)].indexOf(found.unit);
      const section = sections[index];

      if (section === undefined) return;
      const { quote, from, to } = ownWords(found.unit, found.block);
      setHovered({
        ...firstLineIn(element, found.block),
        start: () => {
          const begun = pendingOf(
            found.unit,
            section,
            { from, to },
            DESCRIPTION_COMMENT_SCOPE.BLOCK,
            quote,
          );

          if (begun !== undefined) setPending(begun);
        },
      });
    };

    const point = (target: EventTarget | null) => {
      const marked =
        target instanceof Element
          ? target.closest<HTMLElement>(`.${COMMENT_MARK_CLASS}[data-threads]`)
          : null;

      setPointed(marked?.dataset.threads?.split(" ")[0]);
      pointBlock(target);
    };

    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      point(event.target);
      const { target } = event;
      setOnBlocks(
        blockAt(target, unitClass) !== undefined ||
          (target instanceof Element && target.closest(`.${BLOCK_BUTTON_CLASS}`) !== null),
      );
    };

    let beside: Element | undefined;

    const alongside = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;

      if (event.target instanceof Node && element.contains(event.target)) {
        beside = undefined;

        return;
      }

      const found = levelWith(element, event.clientY);

      if (found === beside) return;
      beside = found;
      setPointed(undefined);
      pointBlock(found ?? null);
      setOnBlocks(blockAt(found ?? null, unitClass) !== undefined);
    };

    const leftGutter = () => {
      beside = undefined;
      setOnBlocks(false);
    };

    const tapped = (event: MouseEvent) => {
      if (touching.current) point(event.target);
    };

    const letCaretGo = () => {
      if (!caretOpened.current) return;
      caretOpened.current = false;
      onActive(undefined);
    };

    const caretIn = (selection: Selection) => {
      const active = activeNow();

      if (active === PENDING_THREAD) return;
      const node = selection.anchorNode;
      const at = node instanceof Element ? node : node?.parentElement;

      if (at === null || at === undefined) return;

      if (at.closest(THREAD_ITSELF) !== null) {
        caretOpened.current = false;

        return;
      }

      if (!element.contains(at)) {
        letCaretGo();

        return;
      }

      const threads = (
        at.closest<HTMLElement>(`.${COMMENT_MARK_CLASS}[data-threads]`)?.dataset.threads ?? ""
      )
        .split(" ")
        .filter((thread) => thread !== "" && thread !== PENDING_THREAD);

      if (threads.length > 0) {
        if (active !== undefined && threads.includes(active)) return;
        caretOpened.current = true;
        onActive(threads[0]);

        return;
      }

      letCaretGo();
    };

    const blurred = (event: FocusEvent) => {
      if (editor === undefined) return;
      const next = event.relatedTarget;

      if (next === null) return;

      if (next instanceof Element && next.closest(THREAD_ITSELF) !== null) {
        caretOpened.current = false;

        return;
      }

      if (pressing.current) return;
      const room = element.querySelector(`.${EDITOR_ROOM_CLASS}`);

      if (next instanceof Node && room?.contains(next) === true) return;
      letCaretGo();
    };

    const selected = () => {
      if (element.closest("[hidden]") !== null) {
        setBubble(undefined);

        return;
      }

      const selection = window.getSelection();

      if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
        if (editor !== undefined && selection?.isCollapsed === true) caretIn(selection);
        setBubble(undefined);

        return;
      }

      if (editor !== undefined) {
        setBubble(undefined);

        return;
      }

      const range = selection.getRangeAt(0);
      const start = range.startContainer.parentElement?.closest<HTMLElement>(`.${unitClass}`);
      const end = range.endContainer.parentElement?.closest<HTMLElement>(`.${unitClass}`);

      if (start === null || start === undefined || start !== end || !element.contains(start)) {
        setBubble(undefined);

        return;
      }

      const index = [...element.querySelectorAll(`.${unitClass}`)].indexOf(start);
      const section = sections[index];
      const quote = selection.toString().trim();

      if (section === undefined || quote === "") return;
      const from = drawnOffset(start, range.startContainer, range.startOffset);
      const to = drawnOffset(start, range.endContainer, range.endOffset);
      setBubble({
        words: () => (range.collapsed ? undefined : range.getBoundingClientRect()),
        coarse: coarsePointerNow(),
        start: () => {
          const begun = pendingOf(
            start,
            section,
            { from, to },
            DESCRIPTION_COMMENT_SCOPE.WORDS,
            quote,
          );

          if (begun !== undefined) setPending(begun);
          setBubble(undefined);
          selection.removeAllRanges();
        },
      });
    };

    const pressed = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const mark = event.target.closest<HTMLElement>(`.${COMMENT_MARK_CLASS}[data-threads]`);

      const threads = (mark?.dataset.threads ?? "")
        .split(" ")
        .filter((each) => each !== "" && each !== PENDING_THREAD);

      const thread =
        threads[(threads.indexOf(activeNow() ?? "") + 1) % Math.max(threads.length, 1)];

      if (thread === undefined) return;
      setPending(undefined);
      onActive(thread);
    };

    const left = () => {
      setPointed(undefined);
      setOnBlocks(false);
    };

    const down = (event: PointerEvent) => {
      pressing.current = true;
      touching.current = event.pointerType === "touch";
    };

    const up = () => {
      pressing.current = false;
    };

    element.addEventListener("pointerover", over);
    room?.addEventListener("pointermove", alongside);
    room?.addEventListener("pointerleave", leftGutter);
    element.addEventListener("click", tapped);
    element.addEventListener("pointerleave", left);
    element.addEventListener("focusout", blurred);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("keydown", up, true);

    if (editor === undefined) element.addEventListener("click", pressed);
    document.addEventListener("selectionchange", selected);

    if (window.getSelection()?.isCollapsed === false) selected();

    const hiding = new MutationObserver(() => {
      if (element.closest("[hidden]") !== null) setOnBlocks(false);

      if (element.closest("[hidden]") !== null || window.getSelection()?.isCollapsed === false) {
        selected();
      }
    });

    hiding.observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });

    return () => {
      hiding.disconnect();
      element.removeEventListener("pointerover", over);
      room?.removeEventListener("pointermove", alongside);
      room?.removeEventListener("pointerleave", leftGutter);
      element.removeEventListener("click", tapped);
      element.removeEventListener("pointerleave", left);
      element.removeEventListener("focusout", blurred);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("keydown", up, true);
      element.removeEventListener("click", pressed);
      document.removeEventListener("selectionchange", selected);
    };
  }, [body, scroller, editor, sections, unitClass, setPending, onActive]);

  useAppCommand(APP_COMMAND.COMMENT_ON_SELECTION, bubble?.start);
  useAppCommand(
    APP_COMMAND.COMMENT_ON_SELECTION,
    descriptionShown && onBlocks ? hovered?.start : undefined,
    YIELDS_TO_SELECTION,
  );

  const cardRef = (id: string) => (element: HTMLDivElement | null) => {
    if (element === null) cards.current.delete(id);
    else cards.current.set(id, element);
  };

  useEffect(() => {
    settled.current = new Set(tops.keys());
  });
  const editorActive = editor !== undefined && active !== PENDING_THREAD ? active : undefined;

  const litPointed =
    cardPointed !== undefined &&
    (wide
      ? marginCards.drawn.some((card) => card.id === cardPointed && !card.leaving)
      : active !== undefined && active !== PENDING_THREAD)
      ? cardPointed
      : undefined;

  useEffect(() => {
    drawLitThreads(
      [editorActive, litPointed].filter((thread): thread is string => thread !== undefined),
    );

    return () => drawLitThreads([]);
  }, [editorActive, litPointed]);
  usePressAway(NO_LAYER, () => undefined, {
    onPressAway:
      active === undefined
        ? undefined
        : () => {
            if (
              active === PENDING_THREAD &&
              cards.current.get(PENDING_THREAD)?.querySelector('[data-held="true"]')
            ) {
              return;
            }

            if (active === PENDING_THREAD) setPending(undefined);
            onActive(undefined);
          },
    holds: (target) => target instanceof Element && target.closest(KEEPS_THREAD_OPEN) !== null,
  });

  const close = () => {
    onActive(undefined);
    setPending(undefined);
  };

  const startedFromPending = (threadId: string) => {
    setPending(undefined);
    onActive(threadId);
  };

  const pendingCard =
    pending === undefined ? null : (
      <PendingCard
        on={pending}
        doors={doors}
        begin={descriptionBegin(pending, text)}
        onCancel={close}
        onStarted={startedFromPending}
      />
    );

  const blockButton =
    hovered === undefined ||
    (!wide && [...anchors.values()].some((top) => Math.abs(top - hovered.top) < 4)) ? null : (
      <div
        className={BLOCK_BUTTON_CLASS}
        data-beside-cards={wide ? "" : undefined}
        style={{ top: wide ? hovered.top : hovered.middle }}
      >
        <Tooltip label={COMMENT_WORDS.COMMENT} command={APP_COMMAND.COMMENT_ON_SELECTION} fixedCopy>
          <IconButton
            keepFocus
            icon={<MessageSquarePlusIcon />}
            label={COMMENT_WORDS.COMMENT}
            onClick={hovered.start}
          />
        </Tooltip>
      </div>
    );

  const bubbleDrawn =
    bubble === undefined ? null : (
      <RectFloat
        open
        anchor={() => {
          const box = bubble.words();

          return box === undefined || !bubble.coarse
            ? box
            : {
                left: box.left,
                top: box.top,
                right: box.right,
                bottom: box.bottom + FINGER_SELECTION_GAP,
              };
        }}
        side={bubble.coarse ? POPOVER_SIDE.BELOW : POPOVER_SIDE.ABOVE}
      >
        <MenuSurface flow={MENU_SURFACE_FLOW.TOOLBAR} className="comment-bubble">
          <Tooltip
            label={COMMENT_WORDS.COMMENT}
            command={APP_COMMAND.COMMENT_ON_SELECTION}
            fixedCopy
          >
            <Button keepFocus icon={<MessageSquarePlusIcon />} onClick={bubble.start}>
              {COMMENT_WORDS.COMMENT}
            </Button>
          </Tooltip>
        </MenuSurface>
      </RectFloat>
    );

  const layerStyle =
    cardRoom === undefined
      ? undefined
      : cssCustomProperties({ "--comment-card-room": `${cardRoom}px` });

  if (listing !== undefined) {
    return (
      <div className={COMMENT_LAYER_CLASS} style={layerStyle}>
        {blockButton}
        {bubbleDrawn}
        <DescriptionCommentList
          doors={doors}
          listing={listing}
          onListing={onListing}
          wide={wide}
          top={listTop}
          scroller={scroller}
          shown={descriptionShown}
        />
      </div>
    );
  }

  if (wide) {
    return (
      <div className={COMMENT_LAYER_CLASS} style={layerStyle}>
        {blockButton}
        {bubbleDrawn}
        <div className="comment-margin absolute top-0 left-comment-margin w-comment-card">
          {marginCards.drawn.map((card) => (
            <MarginSlot
              key={card.id}
              card={card}
              moves={settled.current.has(card.id)}
              slotRef={cardRef(card.id)}
              onGone={marginCards.gone}
              onPointed={setCardPointed}
            >
              {card.thread !== undefined ? (
                <ThreadCard
                  thread={card.thread}
                  open={card.open}
                  place={THREAD_PLACE.MARGIN}
                  doors={doors}
                  pointed={!card.leaving && pointed === card.id}
                  onOpen={() => {
                    setPending(undefined);
                    onActive(card.id);
                  }}
                  onClose={close}
                />
              ) : card.pending !== undefined ? (
                <PendingCard
                  on={card.pending}
                  doors={doors}
                  begin={descriptionBegin(card.pending, text)}
                  onCancel={close}
                  onStarted={startedFromPending}
                />
              ) : null}
            </MarginSlot>
          ))}
        </div>
      </div>
    );
  }

  const counts = new Map<number, DescriptionCommentThread[]>();

  for (const thread of open) {
    const top = anchors.get(thread.id);

    if (top === undefined) continue;
    counts.set(top, [...(counts.get(top) ?? []), thread]);
  }

  const shown = open.find((thread) => thread.id === active);
  const shownTop = shown === undefined ? undefined : anchors.get(shown.id);

  return (
    <div className={COMMENT_LAYER_CLASS} style={layerStyle}>
      {blockButton}
      {bubbleDrawn}
      {[...counts].map(([top, threads]) => {
        const comments = threads.reduce(
          (sum, thread) =>
            sum +
            thread.entries.filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT)
              .length,
          0,
        );

        const first = threads[0];
        const middle = first === undefined ? undefined : lines.get(first.id);

        return (
          <span key={top} className="comment-count" style={{ top: middle ?? top }}>
            <IconButton
              icon={
                <CornerCount count={comments}>
                  <MessageSquareIcon />
                </CornerCount>
              }
              label={countWords(comments, TERM.COMMENT)}
              aria-expanded={threads.some((thread) => thread.id === active)}
              onClick={() =>
                onActive(threads.some((thread) => thread.id === active) ? undefined : first?.id)
              }
            />
          </span>
        );
      })}
      {shown === undefined || shownTop === undefined ? null : (
        <div
          className="comment-float comment-float-threads"
          style={{ top: hung.get(shown.id) ?? shownTop + HUNG_DROP }}
          ref={cardRef(shown.id)}
        >
          <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
            <div
              className="comment-float-cards"
              onPointerOver={(event) => {
                if (event.pointerType === "touch" || !(event.target instanceof Element)) return;
                const card = event.target.closest<HTMLElement>(".comment-card[data-thread]");
                setCardPointed(card?.dataset.thread);
              }}
              onPointerLeave={() => setCardPointed(undefined)}
            >
              {(counts.get(shownTop) ?? [shown]).map((thread) => (
                <ThreadCard
                  key={thread.id}
                  thread={thread}
                  open={thread.id === active}
                  place={THREAD_PLACE.FLOAT}
                  doors={doors}
                  onOpen={() => onActive(thread.id)}
                  onClose={close}
                />
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
      {pendingCard === null ? null : (
        <div
          className="comment-float"
          style={{
            top: hung.get(PENDING_THREAD) ?? (anchors.get(PENDING_THREAD) ?? 0) + HUNG_DROP,
          }}
          ref={cardRef(PENDING_THREAD)}
        >
          {pendingCard}
        </div>
      )}
    </div>
  );
}

const COMMENTS_FILTER_WORDS = {
  [COMMENTS_FILTER.OPEN]: "Open",
  [COMMENTS_FILTER.UNREAD]: "Unread",
  [COMMENTS_FILTER.RESOLVED]: "Resolved",
} as const satisfies Record<CommentsFilter, string>;

const RESOLVED_PRESS = {
  SHOW: "Show resolved comments",
  HIDE: "Show open comments",
} as const;

function ResolvedOnly({
  shown,
  onShown,
}: {
  shown: boolean;
  onShown: (shown: boolean) => void;
}): React.JSX.Element {
  return (
    <Tooltip label={shown ? RESOLVED_PRESS.HIDE : RESOLVED_PRESS.SHOW} fixedCopy>
      <IconButton
        icon={<CircleCheckIcon />}
        label={COMMENTS_FILTER_WORDS[COMMENTS_FILTER.RESOLVED]}
        pressed={shown}
        onClick={() => onShown(!shown)}
      />
    </Tooltip>
  );
}

const COMMENTS_SKELETON = [
  { author: "30%", words: ["100%", "70%"] },
  { author: "24%", words: ["100%", "85%", "40%"] },
  { author: "34%", words: ["90%"] },
] as const;

function CommentsSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={loadingWords("the comments")}>
      {COMMENTS_SKELETON.map((card) => (
        <CommentsRow key={card.author}>
          <CommentCard place={THREAD_PLACE.LIST} open={false}>
            <Skeleton width={card.author} />
            {card.words.map((width) => (
              <Skeleton key={width} width={width} />
            ))}
          </CommentCard>
        </CommentsRow>
      ))}
    </SkeletonRegion>
  );
}

const NO_COMMENTS = {
  [COMMENTS_FILTER.OPEN]: {
    title: "No comments",
    line: "Select words in the description, or press a block's comment button, to start a thread.",
  },
  [COMMENTS_FILTER.UNREAD]: {
    title: "No unread comments",
    line: undefined,
  },
  [COMMENTS_FILTER.RESOLVED]: {
    title: "No resolved comments",
    line: undefined,
  },
} as const satisfies Record<CommentsFilter, { title: string; line: string | undefined }>;

function listedRank(card: DrawnCard): number {
  return card.thread?.createdAt ?? Number.POSITIVE_INFINITY;
}

const NO_SLOT = () => undefined;

const NO_FIND_ROWS: readonly FindRow[] = [];

const LISTED_ESTIMATE_PX = 200;

const LISTED_GAP_PX = 8;

function threadFindRow(thread: DescriptionCommentThread): FindRow {
  const entries = thread.entries.flatMap((entry) => [
    entry.words ?? "",
    ...(entry.files ?? []).map((file) => file.name),
  ]);

  return { key: thread.id, words: [thread.quote, ...entries].join("\n") };
}

function ThreadList({
  control,
  listed,
  empty,
  doors,
  mediaSrc,
  onShowWords,
  onPointed,
  flush,
  scroller,
  handle,
}: {
  control: DescriptionCommentsControl;
  listed: readonly DescriptionCommentThread[];
  empty: { readonly title: string; readonly line: string | undefined };
  doors: ThreadDoors;
  mediaSrc?: string | undefined;
  onShowWords: (thread: DescriptionCommentThread) => (() => void) | undefined;
  onPointed?: ((threadId: string | undefined) => void) | undefined;
  flush?: boolean;
  scroller: RefObject<HTMLElement | null>;
  handle: RefObject<VirtualRowsHandle | null>;
}): React.JSX.Element {
  const held = useMarginCards(
    listed.map((thread) => ({ id: thread.id, thread, pending: undefined, top: 0, open: true })),
    true,
  );

  const unreadListed = useHeldUnread(listed, doors.me, true);
  const rows = [...held.drawn].sort((a, b) => listedRank(a) - listedRank(b));
  const keys = rows.map((card) => card.id);
  const none = !control.failed && rows.length === 0 && control.read;
  const { gone } = held;
  useLayoutEffect(() => {
    for (const card of rows) {
      if (card.leaving && handle.current?.rowElement(card.id) === undefined) gone(card.id);
    }
  });

  return (
    <PlaceholderScope surfaces={COMMENTS_SURFACES}>
      <div
        className="comments-list box-border px-ui-16 pt-ui-16 pb-ui-24 data-empty:flex data-empty:min-h-full data-empty:flex-col data-flush:p-0"
        data-empty={none ? "" : undefined}
        data-flush={flush === true ? "" : undefined}
      >
        {control.failed ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.DESCRIPTION_COMMENTS_READ)}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
            onRetry={control.onRetry}
          >
            Couldn't load the comments.
          </ErrorState>
        ) : none ? (
          <EmptyState icon={<CommentsIcon />} title={empty.title}>
            {empty.line}
          </EmptyState>
        ) : !control.read ? (
          <CommentsSkeleton />
        ) : (
          <VirtualRows
            scroller={scroller}
            keys={keys}
            estimate={LISTED_ESTIMATE_PX}
            gap={LISTED_GAP_PX}
            anchor={VIRTUAL_ROWS_ANCHOR.START}
            holdsFocus
            handle={handle}
          >
            {(index) => {
              const card = rows[index];

              return card?.thread === undefined ? null : (
                <MarginSlot
                  card={card}
                  moves={false}
                  slotRef={NO_SLOT}
                  onGone={gone}
                  flows
                  onPointed={onPointed}
                >
                  <CommentsRow>
                    <ThreadCard
                      thread={card.thread}
                      open
                      place={THREAD_PLACE.LIST}
                      quote
                      mediaSrc={mediaSrc}
                      unread={unreadListed.has(card.thread.id)}
                      doors={doors}
                      onShowWords={onShowWords(card.thread)}
                    />
                  </CommentsRow>
                </MarginSlot>
              );
            }}
          </VirtualRows>
        )}
      </div>
    </PlaceholderScope>
  );
}

const LISTING_WORDS = {
  LABEL: "Comments shown",
  [COMMENTS_FILTER.OPEN]: "Open",
  [COMMENTS_FILTER.UNREAD]: "Unread",
  [COMMENTS_FILTER.RESOLVED]: "Resolved",
} as const;

function DescriptionCommentList({
  doors,
  listing,
  onListing,
  wide,
  top,
  scroller,
  shown,
}: {
  doors: ThreadDoors;
  listing: CommentsFilter;
  onListing: (listing: CommentsFilter) => void;
  wide: boolean;
  top: number;
  scroller: RefObject<HTMLDivElement | null>;
  shown: boolean;
}): React.JSX.Element {
  const { reveal, revealed } = useCommentFocus();
  const { control } = doors;
  const { threads: all } = control;
  const open = useMemo(() => all.filter(openThread), [all]);
  const resolved = useMemo(() => all.filter((thread) => !openThread(thread)), [all]);
  const unread = useUnreadListed(all, open, doors.me, listing === COMMENTS_FILTER.UNREAD);
  const unreadGone = listing === COMMENTS_FILTER.UNREAD && unread.count === undefined;
  const shownListing = unreadGone ? COMMENTS_FILTER.OPEN : listing;

  useEffect(() => {
    if (unreadGone) onListing(COMMENTS_FILTER.OPEN);
  }, [unreadGone, onListing]);

  const listed = {
    [COMMENTS_FILTER.OPEN]: open,
    [COMMENTS_FILTER.UNREAD]: unread.listed,
    [COMMENTS_FILTER.RESOLVED]: resolved,
  }[shownListing];

  const list = useRef<HTMLDivElement>(null);
  const run = useRef<VirtualRowsHandle>(null);
  const finding = useFindOpen();

  const findRows = useMemo(
    () => (finding ? listed.map(threadFindRow) : NO_FIND_ROWS),
    [finding, listed],
  );

  useVirtualFind({ root: scroller, rows: findRows, handle: run, findable: shown });
  const scrolledAsk = useRef<number | undefined>(undefined);
  const broughtAsk = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const box = wide ? scroller.current : list.current;

    if (revealed === undefined || box === null || scrolledAsk.current === revealed.ask) return;
    const row = list.current?.querySelector(`.comment-card[data-thread="${revealed.thread}"]`);

    if (row == null) {
      if (broughtAsk.current === revealed.ask) return;
      broughtAsk.current = revealed.ask;
      run.current?.bringIn(revealed.thread);

      return;
    }

    scrolledAsk.current = revealed.ask;
    box.scrollTop +=
      row.getBoundingClientRect().top - box.getBoundingClientRect().top - REVEAL_ROOM;
  });

  const choice = (
    <ChoiceBar<CommentsFilter>
      label={LISTING_WORDS.LABEL}
      items={[
        {
          value: COMMENTS_FILTER.OPEN,
          label: LISTING_WORDS[COMMENTS_FILTER.OPEN],
          count: String(open.length),
        },
        ...(unread.count === undefined
          ? []
          : [
              {
                value: COMMENTS_FILTER.UNREAD,
                label: LISTING_WORDS[COMMENTS_FILTER.UNREAD],
                count: String(unread.count),
              },
            ]),
        {
          value: COMMENTS_FILTER.RESOLVED,
          label: LISTING_WORDS[COMMENTS_FILTER.RESOLVED],
          count: String(resolved.length),
        },
      ]}
      value={shownListing}
      look={CHOICE_BAR_LOOK.SEGMENTED}
      size={CHOICE_BAR_SIZE.COMPACT}
      stretch
      onChange={onListing}
    />
  );

  const threads = (
    <ThreadList
      key={shownListing}
      control={control}
      listed={listed}
      empty={NO_COMMENTS[shownListing]}
      doors={doors}
      onShowWords={(thread) => (openThread(thread) ? () => reveal(thread.id) : undefined)}
      flush
      scroller={wide ? scroller : list}
      handle={run}
    />
  );

  return wide ? (
    <div
      ref={list}
      className="comment-list absolute left-comment-margin w-comment-card"
      style={{ top }}
    >
      {choice}
      {threads}
    </div>
  ) : (
    <div className="comment-float" style={{ top }}>
      <Card
        look={CARD_LOOK.RAISED}
        shadow={CARD_SHADOW.MENU}
        padding={CARD_PADDING.THIN}
        className="comment-list comment-list-float"
      >
        {choice}
        <ScrollArea ref={list} size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
          {threads}
        </ScrollArea>
      </Card>
    </div>
  );
}

function ThreadsPane({
  control,
  doors,
  mediaSrc,
  filter,
  onFilter,
  empty,
  list,
  run,
  className,
  onShowWords,
  onPointed,
}: {
  control: DescriptionCommentsControl;
  doors: ThreadDoors;
  mediaSrc?: string | undefined;
  filter: CommentsFilter;
  onFilter: (filter: CommentsFilter) => void;
  empty: Record<CommentsFilter, { readonly title: string; readonly line: string | undefined }>;
  list: RefObject<HTMLDivElement | null>;
  run: RefObject<VirtualRowsHandle | null>;
  className: string;
  onShowWords: (thread: DescriptionCommentThread) => (() => void) | undefined;
  onPointed?: ((threadId: string | undefined) => void) | undefined;
}): React.JSX.Element {
  const listed = control.threads.filter((thread) =>
    filter === COMMENTS_FILTER.RESOLVED ? !openThread(thread) : openThread(thread),
  );

  return (
    <Fill className={className}>
      <WordsDatePickerRoom>
        <PaneBar
          title={COMMENTS_FILTER_WORDS[filter]}
          detail={listed.length}
          actions={
            <ResolvedOnly
              shown={filter === COMMENTS_FILTER.RESOLVED}
              onShown={(shown) => {
                onFilter(shown ? COMMENTS_FILTER.RESOLVED : COMMENTS_FILTER.OPEN);

                if (list.current !== null) list.current.scrollTop = 0;
              }}
            />
          }
        />
        <ScrollArea ref={list}>
          <ThreadList
            key={filter}
            control={control}
            listed={listed}
            empty={empty[filter]}
            doors={doors}
            mediaSrc={mediaSrc}
            onShowWords={onShowWords}
            onPointed={onPointed}
            scroller={list}
            handle={run}
          />
        </ScrollArea>
      </WordsDatePickerRoom>
    </Fill>
  );
}

function cropFiles(crop: string | undefined): readonly AgentAttachment[] {
  return crop === undefined
    ? NO_ATTACHMENTS
    : [{ name: "element.jpg", mediaType: AGENT_ATTACHMENT_TYPE.JPEG, data: crop }];
}

const NO_PAGE_COMMENTS = {
  [COMMENTS_FILTER.OPEN]: {
    title: "No comments",
    line: "Press Comment, then an element of the page, to start a thread with the agent that wrote it.",
  },
  [COMMENTS_FILTER.UNREAD]: NO_COMMENTS[COMMENTS_FILTER.UNREAD],
  [COMMENTS_FILTER.RESOLVED]: NO_COMMENTS[COMMENTS_FILTER.RESOLVED],
} as const satisfies Record<CommentsFilter, { title: string; line: string | undefined }>;

const KEEPS_PAGE_CARD_OPEN = `${KEEPS_THREAD_OPEN}, .page-comment-pin`;

function keepsPageCardOpen(target: Node): boolean {
  return target instanceof Element && target.closest(KEEPS_PAGE_CARD_OPEN) !== null;
}

export function PageComments({
  control,
  doors,
  open,
  filter,
  onFilter,
  onOpen,
  review,
}: {
  control: DescriptionCommentsControl;
  doors: Omit<ThreadDoors, "control" | "review">;
  review?: PageReviewControl | undefined;
  open: readonly string[] | undefined;
  filter: CommentsFilter;
  onFilter: (filter: CommentsFilter) => void;
  onOpen: (thread: DescriptionCommentThread | undefined) => void;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  const run = useRef<VirtualRowsHandle>(null);
  usePressAway(NO_LAYER, () => undefined, {
    onPressAway: open === undefined ? undefined : () => onOpen(undefined),
    holds: keepsPageCardOpen,
  });
  const first = open?.[0];
  const opened = control.threads.find((thread) => thread.id === first);

  const openedFilter =
    opened === undefined
      ? undefined
      : openThread(opened)
        ? COMMENTS_FILTER.OPEN
        : COMMENTS_FILTER.RESOLVED;

  useEffect(() => {
    if (openedFilter !== undefined) onFilter(openedFilter);
  }, [first, openedFilter, onFilter]);
  useLayoutEffect(() => {
    if (first === undefined || list.current === null) return;
    const card = list.current.querySelector<HTMLElement>(`.comment-card[data-thread="${first}"]`);

    if (card === null) run.current?.bringIn(first);
    else centerWithin(list.current, card);
  }, [first, filter]);

  return (
    <ThreadsPane
      control={control}
      doors={{ ...doors, control, review }}
      filter={filter}
      onFilter={onFilter}
      empty={NO_PAGE_COMMENTS}
      list={list}
      run={run}
      className="page-comments relative h-full"
      onShowWords={(thread) =>
        thread.page?.element === undefined ? undefined : () => onOpen(thread)
      }
    />
  );
}

function inWindow(room: HTMLElement | null, box: FrameBox | undefined): FrameBox | undefined {
  if (room === null || box === undefined) return undefined;
  const at = room.getBoundingClientRect();

  return {
    left: at.left + box.left,
    top: at.top + box.top,
    right: at.left + box.right,
    bottom: at.top + box.bottom,
  };
}

function pinBox(pins: ReadonlyMap<string, HTMLElement>, path: string): FrameBox | undefined {
  return pins.get(path)?.getBoundingClientRect();
}

function underElement(room: HTMLElement | null, box: FrameBox | undefined): FrameBox | undefined {
  if (room === null || box === undefined) return undefined;
  const foot = room.getBoundingClientRect().height;

  return inWindow(room, box.bottom <= foot ? box : { ...box, bottom: Math.max(box.top, 0) });
}

function lowestBox(
  paths: readonly string[],
  marks: ReadonlyMap<string, FrameBox | null>,
): FrameBox | undefined {
  let lowest: FrameBox | undefined;

  for (const path of paths) {
    const box = marks.get(path) ?? undefined;

    if (box !== undefined && (lowest === undefined || box.bottom > lowest.bottom)) lowest = box;
  }

  return lowest;
}

function keptPin(pins: Map<string, HTMLElement>, path: string) {
  return (node: HTMLElement | null) => {
    if (node === null) pins.delete(path);
    else pins.set(path, node);
  };
}

function pinOf(
  pins: readonly ReadonlyMap<string, HTMLElement>[],
  path: string,
): HTMLElement | undefined {
  for (const each of pins) {
    const pin = each.get(path)?.querySelector<HTMLElement>(".ui-comment-pin");

    if (pin !== undefined && pin !== null) return pin;
  }

  return undefined;
}

function usePointedPin(
  over: string | undefined,
  drawn: { readonly held: boolean; readonly posted: boolean },
  held: ReadonlyMap<string, HTMLElement>,
  posted: ReadonlyMap<string, HTMLElement>,
): void {
  const { held: heldDrawn, posted: postedDrawn } = drawn;
  useEffect(() => {
    if (over === undefined || !(heldDrawn || postedDrawn)) return undefined;
    const pin = pinOf([held, posted], over);

    if (pin === undefined) return undefined;
    pointCard(pin, true);

    return () => pointCard(pin, false);
  }, [over, heldDrawn, postedDrawn, held, posted]);
}

const PAGE_TOP: FrameBox = { left: 0, top: 0, right: 0, bottom: 0 };

const NO_PREVIEW_FILES: readonly Pick<FileChip, "name" | "mediaType">[] = [];

interface PreviewEntry {
  readonly head: Pick<
    Parameters<typeof Comment>[0],
    "author" | "nameRef" | "status" | "at" | "now"
  >;
  readonly quote?: string | undefined;
  readonly words: string;
  readonly files?: readonly Pick<FileChip, "name" | "mediaType">[] | undefined;
}

function PinPreview({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <HoverCard>
      <HoverCardScroll>
        <Stack gap={GAP.BLOCK}>{children}</Stack>
      </HoverCardScroll>
    </HoverCard>
  );
}

function PreviewComment({
  head,
  quote,
  words,
  files = NO_PREVIEW_FILES,
}: PreviewEntry): React.JSX.Element {
  const shown = useWordFiles(
    files.map((file) => ({ name: file.name, mediaType: file.mediaType, url: "" })),
    words,
  );

  return (
    <Comment {...head}>
      {quote === undefined ? null : <QuoteLine words={quote} label={COMMENT_WORDS.SHOW_ELEMENT} />}
      <CommentWords words={words} files={shown.named} />
    </Comment>
  );
}

function ThreadPreview({
  thread,
  agents,
  now,
}: {
  thread: DescriptionCommentThread;
  agents: EditAgents | undefined;
  now: number;
}): React.JSX.Element | null {
  const first = thread.entries.find((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);
  const fallback: DescriptionCommentWriter = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER };
  const { author, nameRef } = useWriter(first?.writer ?? fallback, agents);

  if (first === undefined) return null;

  return (
    <PreviewComment
      head={{ author, nameRef, at: first.at, now }}
      quote={thread.scope === DESCRIPTION_COMMENT_SCOPE.WORDS ? thread.quote : undefined}
      words={ownWordsOf(thread, first.words ?? "")}
      files={first.files}
    />
  );
}

function PagePin({
  threads,
  doors,
  open,
  onOpen,
  onHint,
  cardAt,
  stands,
}: {
  threads: readonly DescriptionCommentThread[];
  doors: Omit<ThreadDoors, "control" | "review">;
  open: boolean;
  onOpen: () => void;
  onHint: (over: boolean) => void;
  cardAt: () => FrameBox | undefined;
  stands: CommentPinStands;
}): React.JSX.Element | null {
  const now = useMinute();
  const thread = threads[0];
  const first = thread?.entries.find((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);
  const fallback: DescriptionCommentWriter = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER };
  const { author } = useWriter(first?.writer ?? fallback, doors.agents);
  const comments = threads.length;
  const { me } = doors;
  const unread = me !== undefined && threads.some((each) => threadUnread(each, me) === true);
  const label = countWords(comments, TERM.COMMENT);

  return (
    <CommentPin
      cardAt={cardAt}
      author={author}
      count={comments}
      unread={unread}
      label={unread ? `${label}${COMMENT_WORDS.PIN_UNREAD}` : label}
      open={open}
      stands={stands}
      onPress={onOpen}
      onHover={onHint}
      preview={
        thread === undefined || first === undefined ? null : (
          <PinPreview>
            {threads.map((each) => (
              <ThreadPreview key={each.id} thread={each} agents={doors.agents} now={now} />
            ))}
          </PinPreview>
        )
      }
    />
  );
}

type UseReaderWriterResult = { author: CommentAuthor; nameRef: ReactNode };

function useReaderWriter(): UseReaderWriterResult {
  const { readerId } = useMemberDirectory();
  const reader = usePerson(readerId === undefined ? undefined : { userId: readerId, name: "" });

  return { author: commentAuthor(reader), nameRef: <ActorRef actor={reader} nameOnly /> };
}

function heldWords(comment: PendingComment): string {
  return comment.element === undefined
    ? comment.words
    : leadQuoteDropped(comment.words, comment.element.quote);
}

export function PendingPageComment({
  comment,
  review,
  busy,
  title,
  onShow,
}: {
  comment: PendingComment;
  review: Pick<ReviewControl, "edit" | "remove" | "markEditing">;
  busy: boolean;
  title?: string | undefined;
  onShow?: ((path: string) => void) | undefined;
}): React.JSX.Element {
  const { author, nameRef } = useReaderWriter();
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const words = heldWords(comment);
  const open = editing !== undefined;
  const { markEditing } = review;
  useEffect(() => {
    if (!open) return undefined;
    markEditing(comment.clientKey, true);

    return () => markEditing(comment.clientKey, false);
  }, [open, markEditing, comment.clientKey]);
  const { clientKey, element } = comment;

  const quoted =
    title === undefined
      ? element?.words === true
        ? element.quote
        : undefined
      : (comment.reply?.quote ?? element?.quote ?? title);

  const shownPath = comment.reply === undefined ? element?.path : comment.reply.path;

  const groups: MenuAction[][] =
    busy || comment.landed === true
      ? []
      : [
          [
            {
              label: COMMENT_WORDS.EDIT,
              icon: <GLYPH.RENAME />,
              onSelect: () => setEditing(words),
              chord: MESSAGE_MENU_CHORD.EDIT,
            },
          ],
          [
            {
              label: COMMENT_WORDS.DELETE,
              icon: <TrashIcon />,
              onSelect: () => review.remove(clientKey),
              chord: MESSAGE_MENU_CHORD.DELETE,
            },
          ],
        ];

  const save = ({ added }: EditedFiles) => {
    const next = editing?.trim() ?? "";
    setEditing(undefined);

    if (next === "") review.remove(clientKey);
    else review.edit(clientKey, next, added);
  };

  return (
    <div className="comment-entry" data-pending={clientKey} data-menu-open={menuOpen}>
      <Comment
        author={author}
        nameRef={nameRef}
        status={<PendingWords />}
        trailing={
          editing === undefined ? (
            <CommentTools>
              <CommentMenu groups={groups} onOpenChange={setMenuOpen} />
            </CommentTools>
          ) : undefined
        }
      >
        {quoted === undefined ? null : (
          <QuoteLine
            words={quoted}
            label={COMMENT_WORDS.SHOW_ELEMENT}
            onShow={
              shownPath === undefined || onShow === undefined ? undefined : () => onShow(shownPath)
            }
          />
        )}
        {editing === undefined ? (
          <CommentBody chips={attachmentChips(comment.attachments)} words={words} />
        ) : (
          <CommentEditField
            kept={undefined}
            attached={comment.attachments}
            value={editing}
            onChange={setEditing}
            onSave={save}
            onCancel={() => setEditing(undefined)}
          />
        )}
      </Comment>
    </div>
  );
}

export function HeldComments({
  held,
  review,
}: {
  held: readonly PendingComment[];
  review: Pick<ReviewControl, "edit" | "remove" | "markEditing" | "sending">;
}): React.JSX.Element {
  return (
    <div className="page-comment-float page-comment-threads">
      <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
        <div className="comment-float-cards">
          <CommentCard place={THREAD_PLACE.FLOAT} open>
            <ThreadMessages>
              <div className="comment-entries">
                {held.map((comment) => (
                  <PendingPageComment
                    key={comment.clientKey}
                    comment={comment}
                    review={review}
                    busy={review.sending}
                  />
                ))}
              </div>
            </ThreadMessages>
          </CommentCard>
        </div>
      </ScrollArea>
    </div>
  );
}

const HELD_PIN_STEP = 28;

function pinAt(place: PinPlace): CSSProperties {
  return { left: place.left, top: place.top, translate: `max(-100%, ${-place.left}px) 0` };
}

export function HeldPin({
  held,
  open,
  stands,
  onOpen,
  onHint,
  cardAt,
}: {
  held: readonly PendingComment[];
  open: boolean;
  stands: CommentPinStands;
  onOpen: () => void;
  onHint: (over: boolean) => void;
  cardAt: () => FrameBox | undefined;
}): React.JSX.Element {
  const { author, nameRef } = useReaderWriter();
  const first = held[0];

  return (
    <CommentPin
      cardAt={cardAt}
      author={author}
      count={held.length}
      label={PAGE_REVIEW_WORDS.pin(held.length)}
      open={open}
      look={COMMENT_PIN_LOOK.HELD}
      stands={stands}
      onPress={onOpen}
      onHover={onHint}
      preview={
        first === undefined ? null : (
          <PinPreview>
            {held.map((comment) => (
              <PreviewComment
                key={comment.clientKey}
                head={{ author, nameRef, status: <PendingWords /> }}
                quote={comment.element?.words === true ? comment.element.quote : undefined}
                words={heldWords(comment)}
                files={comment.attachments}
              />
            ))}
          </PinPreview>
        )
      }
    />
  );
}

function DraftWords(): React.JSX.Element {
  return <QuietWords>{DRAFT_WORD}</QuietWords>;
}

function DraftPin({
  words,
  files,
  stands,
  onOpen,
  onHint,
  cardAt,
}: {
  words: string;
  files: readonly AgentAttachment[];
  stands: CommentPinStands;
  onOpen: () => void;
  onHint: (over: boolean) => void;
  cardAt: () => FrameBox | undefined;
}): React.JSX.Element {
  const { author, nameRef } = useReaderWriter();

  return (
    <CommentPin
      cardAt={cardAt}
      look={COMMENT_PIN_LOOK.DRAFT}
      label={PAGE_COMMENT_WORDS.DRAFT}
      open={false}
      stands={stands}
      onPress={onOpen}
      onHover={onHint}
      preview={
        <PinPreview>
          <PreviewComment
            head={{ author, nameRef, status: <DraftWords /> }}
            words={words}
            files={files}
          />
        </PinPreview>
      }
    />
  );
}

function heldByElement(held: readonly HeldComment[]): ReadonlyMap<string, readonly HeldComment[]> {
  const by = new Map<string, HeldComment[]>();

  for (const comment of held) {
    const path = comment.element?.path;

    if (path !== undefined) by.set(path, [...(by.get(path) ?? []), comment]);
  }

  return by;
}

function draftPinAt(
  drafted: { readonly element: DraftPageElement | undefined } | undefined,
  marks: ReadonlyMap<string, FrameBox | null>,
  pinsAt: (path: string) => number,
): { box: FrameBox; step: number; at: FrameBox | undefined } | undefined {
  if (drafted === undefined) return undefined;
  const path = drafted.element?.path;

  if (path === undefined) return { box: PAGE_TOP, step: 0, at: undefined };
  const box = marks.get(path);

  if (box === undefined) return undefined;

  if (box === null) return { box: PAGE_TOP, step: 0, at: undefined };

  if (box.bottom < 0) return undefined;

  return { box, step: pinsAt(path) * HELD_PIN_STEP, at: box };
}

export function PageCommentLayer({
  control,
  doors,
  page,
  room,
  starting,
  marks,
  selected,
  over,
  picking,
  pending,
  open,
  floats,
  pinsHidden,
  onOpen,
  onHint,
  onReply,
  onWholePage,
  onStopPick,
  onStarted,
  onCancel,
  drafted,
  onReopen,
  onCovered,
  review,
}: {
  control: DescriptionCommentsControl;
  doors: Omit<ThreadDoors, "control" | "review">;
  review?: PageReviewControl | undefined;
  page: { readonly id: string; readonly version: number };
  pinsHidden: boolean;
  room: RefObject<HTMLElement | null>;
  starting: RefObject<HTMLDivElement | null>;
  marks: ReadonlyMap<string, FrameBox | null>;
  selected: PagePicked | undefined;
  over: string | undefined;
  picking: boolean;
  pending: PageCommentOn | undefined;
  open: readonly string[] | undefined;
  floats: boolean;
  onOpen: (threads: readonly string[] | undefined) => void;
  onHint: (paths: readonly string[] | undefined) => void;
  onReply: (selected: PagePicked) => void;
  onWholePage: () => void;
  onStopPick: () => void;
  onStarted: (threadId: string) => void;
  onCancel: () => void;
  drafted:
    | {
        readonly words: string;
        readonly attachments: readonly AgentAttachment[];
        readonly element: DraftPageElement | undefined;
      }
    | undefined;
  onReopen: (box: FrameBox | undefined) => void;
  onCovered: (covered: number) => void;
}): React.JSX.Element {
  const full = { ...doors, control, review };
  const byElement = threadsByElement(control.threads);
  const opened = control.threads.filter((thread) => open?.includes(thread.id) === true);

  const openPaths = opened.flatMap((thread) =>
    thread.page?.element === undefined ? [] : [thread.page.element],
  );

  const layer = useRef<HTMLDivElement>(null);
  const sheet = useSheetRoom(layer);
  const sheeted = floats && sheet && opened.length > 0;
  const sheetThreads = useLastSome(opened);

  const closeOpened = () => {
    if (review?.editing !== true) onOpen(undefined);
  };

  const postedPins = useRef(new Map<string, HTMLElement>());
  const heldPins = useRef(new Map<string, HTMLElement>());
  const [heldOpen, setHeldOpen] = useState<string | undefined>(undefined);

  const heldThere =
    heldOpen === undefined ? [] : (heldByElement(review?.held ?? []).get(heldOpen) ?? []);

  useEffect(() => {
    if (heldOpen !== undefined && heldThere.length === 0) setHeldOpen(undefined);
  }, [heldOpen, heldThere.length]);

  const pins = pagePinGroups(
    [...(pinsHidden ? [] : byElement)].flatMap(([path, threads]) => {
      const box = marks.get(path);

      if (box === undefined || box === null || box.bottom < 0) return [];

      return [{ path, threads, box }];
    }),
  );

  const pinned = new Set(pins.flatMap((pin) => pin.paths));

  const heldMarks = [...heldByElement(pinsHidden ? [] : (review?.held ?? []))].flatMap(
    ([path, held]) => {
      const box = marks.get(path);

      if (box === undefined || box === null || box.bottom < 0) return [];

      return [{ path, held, box, step: pinned.has(path) ? HELD_PIN_STEP : 0 }];
    },
  );

  const pointed = heldMarks.some((mark) => mark.path === over)
    ? over
    : pins.find((pin) => over !== undefined && pin.paths.includes(over))?.path;

  usePointedPin(
    pointed,
    {
      held: heldMarks.some((mark) => mark.path === pointed),
      posted: pins.some((pin) => pin.path === pointed),
    },
    heldPins.current,
    postedPins.current,
  );

  const draftMark = draftPinAt(
    drafted,
    marks,
    (path) => Number(pinned.has(path)) + Number(heldMarks.some((mark) => mark.path === path)),
  );

  return (
    <div ref={layer} className="page-comment-layer">
      {review === undefined
        ? null
        : heldMarks.map(({ path, held, box, step }) => (
            <span
              key={path}
              ref={keptPin(heldPins.current, path)}
              className="page-comment-pin"
              style={pinAt(pinPlace(box, step))}
            >
              <HeldPin
                held={held}
                open={heldOpen === path}
                stands={pinPlace(box, step).stands}
                cardAt={() => underElement(room.current, marks.get(path) ?? undefined)}
                onOpen={() => {
                  if (review.editing) return;
                  onOpen(undefined);
                  setHeldOpen(heldOpen === path ? undefined : path);
                }}
                onHint={(over) => onHint(over ? [path] : undefined)}
              />
            </span>
          ))}
      {pins.map(({ path, paths, threads, box }) => (
        <span
          key={path}
          ref={keptPin(postedPins.current, path)}
          className="page-comment-pin"
          style={pinAt(pinPlace(box, 0))}
        >
          <PagePin
            threads={threads}
            doors={doors}
            open={threads.some((thread) => open?.includes(thread.id) === true)}
            onOpen={() => {
              if (review?.editing === true) return;
              setHeldOpen(undefined);
              onOpen(
                threads.some((thread) => open?.includes(thread.id) === true)
                  ? undefined
                  : threads.map((thread) => thread.id),
              );
            }}
            onHint={(over) => onHint(over ? paths : undefined)}
            stands={pinPlace(box, 0).stands}
            cardAt={() => underElement(room.current, lowestBox(paths, marks))}
          />
        </span>
      ))}
      {drafted === undefined || draftMark === undefined ? null : (
        <span className="page-comment-pin" style={pinAt(pinPlace(draftMark.box, draftMark.step))}>
          <DraftPin
            words={drafted.words}
            files={drafted.attachments}
            stands={pinPlace(draftMark.box, draftMark.step).stands}
            cardAt={() => underElement(room.current, draftMark.at ?? PAGE_TOP)}
            onOpen={() => {
              if (review?.editing === true) return;
              setHeldOpen(undefined);
              onOpen(undefined);
              onReopen(draftMark.at);
            }}
            onHint={(over) =>
              onHint(over && drafted.element !== undefined ? [drafted.element.path] : undefined)
            }
          />
        </span>
      )}
      <RectFloat
        open={floats && !sheet && !pinsHidden && opened.length > 0}
        anchor={() =>
          openPaths[0] === undefined
            ? inWindow(room.current, PAGE_TOP)
            : (underElement(room.current, lowestBox(openPaths, marks)) ??
              pinBox(postedPins.current, openPaths[0]))
        }
        side={POPOVER_SIDE.BELOW}
        least={COMMENT_CARD_LEAST}
        onPressAway={closeOpened}
        holds={keepsPageCardOpen}
      >
        <div className="page-comment-float page-comment-threads">
          <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
            <div className="comment-float-cards">
              {opened.map((thread) => (
                <ThreadCard
                  key={thread.id}
                  thread={thread}
                  open
                  place={THREAD_PLACE.FLOAT}
                  doors={full}
                  quote={thread.scope === DESCRIPTION_COMMENT_SCOPE.WORDS}
                />
              ))}
            </div>
          </ScrollArea>
        </div>
      </RectFloat>
      <OverPane
        open={sheeted}
        onClose={closeOpened}
        label={COMMENT_WORDS.THREAD_SHEET}
        edge={OVER_PANE_EDGE.BOTTOM}
        toggle={layer}
      >
        <ThreadSheet
          threads={sheetThreads}
          doors={full}
          onClose={() => onOpen(undefined)}
          onCovered={onCovered}
        />
      </OverPane>
      <RectFloat
        open={!pinsHidden && review !== undefined && heldThere.length > 0}
        anchor={() =>
          heldOpen === undefined
            ? undefined
            : (underElement(room.current, marks.get(heldOpen) ?? undefined) ??
              pinBox(heldPins.current, heldOpen))
        }
        side={POPOVER_SIDE.BELOW}
        least={COMMENT_CARD_LEAST}
        onPressAway={() => {
          if (review?.editing !== true) setHeldOpen(undefined);
        }}
        holds={keepsPageCardOpen}
      >
        {review === undefined ? null : <HeldComments held={heldThere} review={review} />}
      </RectFloat>
      <RectFloat
        open={pending !== undefined}
        anchor={() => underElement(room.current, pending?.box ?? PAGE_TOP)}
        side={POPOVER_SIDE.BELOW}
        least={COMMENT_CARD_LEAST}
        onPressAway={() => {
          if (!holdsFiles(starting)) onCancel();
        }}
        holds={keepsPageCardOpen}
      >
        {pending === undefined ? null : (
          <div ref={starting} className="page-comment-float">
            <PendingCard
              on={pageDraftOn(page.id)}
              place={THREAD_PLACE.FLOAT}
              head={
                pending.element === undefined || pending.element.words === true ? undefined : (
                  <QuoteLine words={pending.element.quote} label={COMMENT_WORDS.SHOW_ELEMENT} />
                )
              }
              doors={full}
              files={cropFiles(pending.crop)}
              begin={(first) => ({
                ...first,
                page: { id: page.id, version: page.version },
                ...(pending.element === undefined ? undefined : { element: pending.element }),
              })}
              onStarted={onStarted}
              onCancel={onCancel}
              review={
                review === undefined
                  ? undefined
                  : {
                      open: review.held.length > 0,
                      onHold: (words, attachments) => {
                        review.hold({
                          clientKey: crypto.randomUUID(),
                          version: page.version,
                          element: pending.element,
                          words,
                          attachments,
                        });

                        return true;
                      },
                    }
              }
            />
          </div>
        )}
      </RectFloat>
      {picking ? (
        <MenuSurface flow={MENU_SURFACE_FLOW.TOOLBAR} className="page-comment-hint">
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
            {PAGE_COMMENT_WORDS.PICKING}
          </Text>
          <Button onClick={onWholePage}>{PAGE_COMMENT_WORDS.WHOLE_PAGE}</Button>
          <Button onClick={onStopPick}>{COMMENT_WORDS.CANCEL}</Button>
        </MenuSurface>
      ) : selected === undefined ? null : (
        <SelectedReply room={room} selected={selected} onReply={onReply} />
      )}
    </div>
  );
}

const SHEET_ROOM = "--page-comment-sheet";

const SHEET_ROOM_ON = "on";

function useSheetRoom(layer: RefObject<HTMLElement | null>): boolean {
  const [sheet, setSheet] = useState(false);
  useLayoutEffect(() => {
    const element = layer.current;

    if (element === null) return undefined;

    const read = () =>
      setSheet(getComputedStyle(element).getPropertyValue(SHEET_ROOM).trim() === SHEET_ROOM_ON);

    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);

    return () => observer.disconnect();
  }, [layer]);

  return sheet;
}

function useLastSome<T>(list: readonly T[]): readonly T[] {
  const last = useRef(list);

  if (list.length > 0) last.current = list;

  return list.length > 0 ? list : last.current;
}

function ThreadSheet({
  threads,
  doors,
  onClose,
  onCovered,
}: {
  threads: readonly DescriptionCommentThread[];
  doors: ThreadDoors;
  onClose: () => void;
  onCovered: (covered: number) => void;
}): React.JSX.Element {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = body.current;

    if (element === null) return undefined;

    const read = () => onCovered(element.offsetHeight);

    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);

    return () => {
      observer.disconnect();
      onCovered(0);
    };
  }, [onCovered]);

  return (
    <div ref={body} className="page-comment-sheet">
      <PaneBar
        title={countWords(threads.length, TERM.COMMENT)}
        actions={
          <Tooltip label={COMMENT_WORDS.CLOSE_THREAD} fixedCopy>
            <IconButton
              size={BUTTON_SIZE.COMPACT}
              icon={<GLYPH.CLOSE />}
              label={COMMENT_WORDS.CLOSE_THREAD}
              onClick={onClose}
            />
          </Tooltip>
        }
      />
      <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CONTAIN}>
        <ReplayPrivate>
          <div className="page-comment-sheet-cards">
            {threads.map((thread) => (
              <ThreadCard
                key={thread.id}
                thread={thread}
                open
                place={THREAD_PLACE.LIST}
                doors={doors}
                quote={thread.scope === DESCRIPTION_COMMENT_SCOPE.WORDS}
              />
            ))}
          </div>
        </ReplayPrivate>
      </ScrollArea>
    </div>
  );
}

function SelectedReply({
  room,
  selected,
  onReply,
}: {
  room: RefObject<HTMLElement | null>;
  selected: PagePicked;
  onReply: (selected: PagePicked) => void;
}): React.JSX.Element | null {
  const box = inWindow(room.current, selected.box);

  if (box === undefined || room.current === null) return null;

  return (
    <ReplyPress
      place={pressPlace(box, roomAround(room.current))}
      onReply={() => onReply(selected)}
    />
  );
}

const VIDEO_TIMESTAMP_WINDOW_MS = 1_500;

const MEDIA_COMMENT_WORDS = {
  PICKING_IMAGE: "Click or drag on the image to comment",
  PICKING_VIDEO: "Click or drag on the video to comment",
  EMPTY_OPEN: "No open comments on this media.",
  EMPTY_RESOLVED: "No resolved comments on this media.",
  JUMP_TIMESTAMP: "Jump to timestamp",
  SHOW_ON_IMAGE: "Show on image",
} as const;

const NO_MEDIA_COMMENTS: Record<
  CommentsFilter,
  { readonly title: string; readonly line: string | undefined }
> = {
  [COMMENTS_FILTER.OPEN]: { title: MEDIA_COMMENT_WORDS.EMPTY_OPEN, line: undefined },
  [COMMENTS_FILTER.UNREAD]: NO_COMMENTS[COMMENTS_FILTER.UNREAD],
  [COMMENTS_FILTER.RESOLVED]: { title: MEDIA_COMMENT_WORDS.EMPTY_RESOLVED, line: undefined },
};

export interface PendingMediaComment {
  readonly region: MediaRegionBox;
  readonly timestampMs?: number | undefined;
}

function MediaTimestampHead({
  timestampMs,
  onJump,
}: {
  timestampMs: number;
  onJump?: (() => void) | undefined;
}): React.JSX.Element {
  const label = playheadText(timestampMs);

  if (onJump === undefined) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
        <span className="tabular-nums">{label}</span>
      </Text>
    );
  }

  return (
    <Tooltip label={MEDIA_COMMENT_WORDS.JUMP_TIMESTAMP} fixedCopy>
      <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={onJump}>
        <span className="tabular-nums">{label}</span>
      </TextButton>
    </Tooltip>
  );
}

export function MediaComments({
  control,
  doors,
  mediaSrc,
  open,
  filter,
  onFilter,
  onOpen,
  onSeek,
  onPointed,
  review,
}: {
  control: DescriptionCommentsControl;
  doors: Omit<ThreadDoors, "control" | "review">;
  mediaSrc?: string | undefined;
  open: string | undefined;
  filter: CommentsFilter;
  onFilter: (filter: CommentsFilter) => void;
  onOpen: (thread: DescriptionCommentThread | undefined) => void;
  onSeek?: ((timeMs: number) => void) | undefined;
  onPointed?: ((threadId: string | undefined) => void) | undefined;
  review?: MediaReviewOn | undefined;
}): React.JSX.Element {
  const reviewing = useMediaReview(control, control.mediaId, review?.fileName ?? "");
  const list = useRef<HTMLDivElement>(null);
  const run = useRef<VirtualRowsHandle>(null);
  const opened = control.threads.find((thread) => thread.id === open);

  const openedFilter =
    opened === undefined
      ? undefined
      : openThread(opened)
        ? COMMENTS_FILTER.OPEN
        : COMMENTS_FILTER.RESOLVED;

  useEffect(() => {
    if (openedFilter !== undefined) onFilter(openedFilter);
  }, [open, openedFilter, onFilter]);
  useLayoutEffect(() => {
    if (open === undefined || list.current === null) return;
    const card = list.current.querySelector<HTMLElement>(`.comment-card[data-thread="${open}"]`);

    if (card === null) run.current?.bringIn(open);
    else centerWithin(list.current, card);
  }, [open, filter]);

  return (
    <ThreadsPane
      control={control}
      doors={{ ...doors, control, review: review === undefined ? undefined : reviewing }}
      mediaSrc={mediaSrc}
      filter={filter}
      onFilter={onFilter}
      empty={NO_MEDIA_COMMENTS}
      list={list}
      run={run}
      className="page-comments relative h-full"
      onPointed={onPointed}
      onShowWords={(thread) => () => {
        onOpen(thread);

        if (thread.media?.timestampMs !== undefined) onSeek?.(thread.media.timestampMs);
      }}
    />
  );
}

export interface MediaReviewOn {
  readonly fileName: string;
}

export function MediaReviewPress({
  control,
  mediaId,
  fileName,
}: {
  control: DescriptionCommentsControl;
  mediaId: string;
  fileName: string;
}): React.JSX.Element | null {
  const review = useMediaReview(control, mediaId, fileName);

  if (review.held.length === 0) return null;

  return (
    <CommentReviewPress
      review={review}
      toOf={(summary) => <ReviewTo control={control} held={review.held} summary={summary} />}
      pendingOf={(held, busy) => <PendingPageComment comment={held} review={review} busy={busy} />}
    />
  );
}

function mediaDraftOn(mediaId: string) {
  return { quote: mediaId, scope: DESCRIPTION_COMMENT_SCOPE.MEDIA } as const;
}

export function MediaCommentLayer({
  control,
  doors,
  media,
  floatRoom,
  mediaId,
  fileName,
  video = false,
  videoTimeMs,
  layoutKey,
  picking,
  pending,
  open,
  pointed,
  allRegions,
  floats,
  onBeforePick,
  onPick,
  onOpen,
  onPointed,
  onStopPick,
  onStarted,
  onCancel,
  onSeek,
  review,
}: {
  control: DescriptionCommentsControl;
  doors: Omit<ThreadDoors, "control" | "review">;
  media: HTMLImageElement | HTMLVideoElement | null;
  floatRoom: HTMLElement | null;
  mediaId: string;
  fileName: string;
  video?: boolean | undefined;
  videoTimeMs?: number | undefined;
  layoutKey?: string | undefined;
  picking: boolean;
  pending: PendingMediaComment | undefined;
  open: string | undefined;
  pointed: string | undefined;
  allRegions: boolean;
  floats: boolean;
  onBeforePick?: (() => void) | undefined;
  onPick: (region: MediaRegionBox) => void;
  onOpen: (threadId: string | undefined) => void;
  onPointed: (threadId: string | undefined) => void;
  onStopPick: () => void;
  onStarted: (threadId: string) => void;
  onCancel: () => void;
  onSeek?: ((timeMs: number) => void) | undefined;
  review?: MediaReviewOn | undefined;
}): React.JSX.Element {
  const reviewing = useMediaReview(control, mediaId, fileName);
  const shownReview = review === undefined ? undefined : reviewing;
  const full = { ...doors, control, review: shownReview };
  const starting = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, HTMLElement>());

  const regionAnchor = (threadId: string, region: MediaRegionBox) =>
    (isBoxRegion(region) ? undefined : pinBox(pins.current, threadId)) ??
    mediaRegionViewportBox(media, region);

  const openThreads = control.threads.filter((thread) => openThread(thread));
  const opened = control.threads.find((thread) => thread.id === open);

  const openThreadById = (thread: DescriptionCommentThread) => {
    const next = open === thread.id ? undefined : thread.id;
    onOpen(next);

    if (next !== undefined && thread.media?.timestampMs !== undefined) {
      onSeek?.(thread.media.timestampMs);
    }
  };

  const regions = openThreads.flatMap((thread) => {
    const region = thread.media?.region;

    if (region === undefined) return [];
    const isOpen = open === thread.id;
    const isPointed = pointed === thread.id;

    const dimmed =
      video &&
      videoTimeMs !== undefined &&
      thread.media?.timestampMs !== undefined &&
      !isOpen &&
      !isPointed &&
      Math.abs(thread.media.timestampMs - videoTimeMs) > VIDEO_TIMESTAMP_WINDOW_MS;

    return [
      {
        id: thread.id,
        region,
        open: isOpen,
        pointed: isPointed,
        dimmed,
        label: COMMENT_WORDS.OPEN_THREAD,
        pin: (
          <span
            ref={keptPin(pins.current, thread.id)}
            className="page-comment-pin"
            data-stands={COMMENT_PIN_STANDS.INSIDE}
          >
            <PagePin
              threads={[thread]}
              doors={doors}
              open={isOpen}
              stands={COMMENT_PIN_STANDS.INSIDE}
              onOpen={() => openThreadById(thread)}
              onHint={(over) => onPointed(over ? thread.id : undefined)}
              cardAt={() => regionAnchor(thread.id, region)}
            />
          </span>
        ),
      },
    ];
  });

  const floatsNode = (
    <>
      <RectFloat
        open={floats && opened !== undefined}
        anchor={() =>
          opened?.media?.region === undefined
            ? mediaRegionViewportBox(media, undefined)
            : regionAnchor(opened.id, opened.media.region)
        }
        side={POPOVER_SIDE.BELOW}
        least={COMMENT_CARD_LEAST}
        onPressAway={() => onOpen(undefined)}
        holds={keepsPageCardOpen}
      >
        {opened === undefined ? null : (
          <div className="page-comment-float page-comment-threads">
            <ScrollArea size={SCROLL_SIZE.CONTENT} overscroll={SCROLL_OVERSCROLL.CHAIN}>
              <div className="comment-float-cards">
                <ThreadCard
                  key={opened.id}
                  thread={opened}
                  open
                  place={THREAD_PLACE.FLOAT}
                  doors={full}
                  onClose={() => onOpen(undefined)}
                  onShowWords={
                    opened.media?.timestampMs === undefined || onSeek === undefined
                      ? undefined
                      : () => onSeek(opened.media?.timestampMs ?? 0)
                  }
                />
              </div>
            </ScrollArea>
          </div>
        )}
      </RectFloat>
      <RectFloat
        open={pending !== undefined}
        anchor={() => mediaRegionViewportBox(media, pending?.region)}
        side={POPOVER_SIDE.BELOW}
        least={COMMENT_CARD_LEAST}
        onPressAway={() => {
          if (!holdsFiles(starting)) onCancel();
        }}
        holds={keepsPageCardOpen}
      >
        {pending === undefined ? null : (
          <div ref={starting} className="page-comment-float">
            <PendingCard
              on={mediaDraftOn(mediaId)}
              place={THREAD_PLACE.FLOAT}
              head={
                pending.timestampMs === undefined ? undefined : (
                  <MediaTimestampHead timestampMs={pending.timestampMs} />
                )
              }
              doors={full}
              begin={(first) => ({
                ...first,
                media: {
                  id: mediaId,
                  region: pending.region,
                  ...(pending.timestampMs === undefined
                    ? undefined
                    : { timestampMs: pending.timestampMs }),
                },
                quote: fileName,
              })}
              onStarted={onStarted}
              onCancel={onCancel}
              review={
                shownReview === undefined
                  ? undefined
                  : {
                      open: shownReview.held.length > 0,
                      onHold: (words, attachments) => {
                        shownReview.hold({
                          region: pending.region,
                          timestampMs: pending.timestampMs,
                          words,
                          attachments,
                        });

                        return true;
                      },
                    }
              }
            />
          </div>
        )}
      </RectFloat>
      {picking ? (
        <MenuSurface flow={MENU_SURFACE_FLOW.TOOLBAR} className="page-comment-hint">
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
            {video ? MEDIA_COMMENT_WORDS.PICKING_VIDEO : MEDIA_COMMENT_WORDS.PICKING_IMAGE}
          </Text>
          <Button onClick={onStopPick}>{COMMENT_WORDS.CANCEL}</Button>
        </MenuSurface>
      ) : null}
    </>
  );

  return (
    <>
      <MediaCommentSurface
        media={media}
        layoutKey={layoutKey}
        picking={picking}
        pending={pending?.region}
        regions={regions}
        allRegions={allRegions}
        onBeforePick={onBeforePick}
        onPick={onPick}
        onRegionPress={(id) => {
          const found = openThreads.find((each) => each.id === id);

          if (found !== undefined) openThreadById(found);
        }}
        onRegionHover={onPointed}
      />
      {floatRoom === null ? floatsNode : createPortal(floatsNode, floatRoom)}
    </>
  );
}
