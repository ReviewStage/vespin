import { fencedBlock } from "@repo/features/markdown-fence";
import { PULL_REQUEST_WRITE_BOUNDS } from "@repo/features/pull-request-write-wire";
import { countWords } from "@repo/features/words";
import { SHORTCUT_KEY, type ShortcutChord } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  BLOCK_MENU_GROUP,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  type BusyProps,
  Button,
  COMPOSER_LOOK,
  ComposerFoot,
  ComposerFrame,
  type ComposerLook,
  type ComposerNote,
  type ComposerSend,
  IconButton,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { FileDiffIcon } from "@repo/ui/icons";
import { markdownClass } from "@repo/ui/markdown-class";
import { type RefObject, useEffect, useRef } from "react";
import {
  type DescriptionEditorHandle,
  EDITOR_ROOT_SELECTOR,
  FINISH,
  type Finish,
  PLACEMENT_END,
} from "../description-editor/contract.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { enterSends } from "../enter-sends.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import type { OwnBlock } from "./block-picker.js";
import { MarkdownEditor } from "./markdown-editor.js";
import { MessageBox, type MessageBoxControl } from "./message-box.js";

export const COMMENT_MODE = { NEW: "new", REPLY: "reply", EDIT: "edit" } as const;

type CommentMode = (typeof COMMENT_MODE)[keyof typeof COMMENT_MODE];

export const COMMENT_FIELD = { MESSAGE: "message", MARKDOWN: "markdown" } as const;

export const COMMENT_REVIEW = {
  NONE: "none",
  CAN_START: "can-start",
  OPEN: "open",
  ADDS: "adds",
} as const;

interface MessageCommentField {
  readonly kind: typeof COMMENT_FIELD.MESSAGE;
  readonly box: MessageBoxControl;
  readonly words: string;
}

interface MarkdownCommentField {
  readonly kind: typeof COMMENT_FIELD.MARKDOWN;
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onLeave?: (() => void) | undefined;
  readonly busy: boolean;
  readonly focus?: boolean | undefined;
  readonly suggestion?: string | undefined;
  readonly fieldRef?: RefObject<HTMLElement | null> | undefined;
}

type CommentReview =
  | { readonly kind: typeof COMMENT_REVIEW.NONE }
  | ({ readonly kind: typeof COMMENT_REVIEW.CAN_START; readonly onStart: () => void } & BusyProps)
  | { readonly kind: typeof COMMENT_REVIEW.OPEN; readonly addLabel: string };

interface AddsToReview {
  readonly kind: typeof COMMENT_REVIEW.ADDS;
  readonly addLabel: string;
  readonly onAdd: () => void;
  readonly nowLabel: string;
  readonly onNow: () => void;
}

type CommentFieldProps =
  | { field: MessageCommentField; review: CommentReview | AddsToReview }
  | { field: MarkdownCommentField; review: CommentReview };

export const NO_REVIEW: CommentReview = { kind: COMMENT_REVIEW.NONE };

type CommentSendPress = {
  readonly label: string;
  readonly empty: boolean;
  readonly held: boolean;
} & BusyProps;

type CommentModeProps =
  | { mode: Exclude<CommentMode, typeof COMMENT_MODE.EDIT>; onCancel?: never }
  | { mode: typeof COMMENT_MODE.EDIT; onCancel: () => void };

const MARKDOWN_LOOK: Record<CommentMode, ComposerLook> = {
  [COMMENT_MODE.NEW]: COMPOSER_LOOK.BARE,
  [COMMENT_MODE.REPLY]: COMPOSER_LOOK.CARD,
  [COMMENT_MODE.EDIT]: COMPOSER_LOOK.BARE,
};

const COMPOSER_CLASS = "comment-composer";

const COMPOSER_WORDS = {
  START_REVIEW: "Start a review",
  MORE_WAYS: "More ways to send",
  CANCEL: "Cancel",
  SUGGESTION: "Suggestion",
  ADD_SUGGESTION: "Add a suggestion",
  room: (label: string) => `${label}, in Markdown`,
  over: (by: number) =>
    `${countWords(by, { one: "character", many: "characters" }, { grouped: true })} over GitHub's limit.`,
} as const;

const NOW_CHORD: ShortcutChord = { key: SHORTCUT_KEY.ENTER };

const SUGGESTION_INFO = "suggestion";

export function overCommentBound(body: string): boolean {
  return body.length > PULL_REQUEST_WRITE_BOUNDS.MAX_BODY_CHARS;
}

function suggestionBlock(lines: string): OwnBlock {
  return {
    group: BLOCK_MENU_GROUP.BLOCKS,
    row: {
      id: SUGGESTION_INFO,
      label: COMPOSER_WORDS.SUGGESTION,
      icon: <FileDiffIcon aria-hidden="true" />,
    },
    aliases: ["suggest"],
    markdown: fencedBlock(lines, SUGGESTION_INFO),
  };
}

interface Opened {
  readonly markdown: string;
  readonly key: number;
}

type UseOpenedResult = { opened: Opened; said: (markdown: string) => void };

function useOpened(value: string): UseOpenedResult {
  const handed = useRef(value);
  const opened = useRef<Opened>({ markdown: value, key: 0 });

  if (value !== handed.current) {
    handed.current = value;
    opened.current = { markdown: value, key: opened.current.key + 1 };
  }

  return {
    opened: opened.current,
    said: (markdown) => {
      handed.current = markdown;
    },
  };
}

export function CommentComposer({
  field,
  review,
  send,
  note,
  mode,
  onCancel,
}: {
  send: CommentSendPress;
  note?: ComposerNote | undefined;
} & CommentFieldProps &
  CommentModeProps): React.JSX.Element {
  const menu = useMenu(review.kind === COMMENT_REVIEW.ADDS);

  const press = review.kind === COMMENT_REVIEW.OPEN ? { ...send, label: review.addLabel } : send;

  const start =
    review.kind === COMMENT_REVIEW.CAN_START ? (
      <Button
        disabled={send.empty || send.held || send.busy === true}
        onClick={review.onStart}
        {...(review.busy === true ? { busy: true, busyLabel: review.busyLabel } : {})}
      >
        {COMPOSER_WORDS.START_REVIEW}
      </Button>
    ) : undefined;

  const cancel =
    onCancel === undefined ? undefined : (
      <Button
        variant={BUTTON_VARIANT.QUIET}
        disabled={field.kind === COMMENT_FIELD.MARKDOWN && field.busy}
        onClick={onCancel}
      >
        {COMPOSER_WORDS.CANCEL}
      </Button>
    );

  if (field.kind === COMMENT_FIELD.MARKDOWN) {
    return (
      <MarkdownBox
        {...field}
        mode={mode}
        actions={
          <>
            {start}
            {cancel}
          </>
        }
        send={press}
        note={note}
      />
    );
  }

  const { box, words } = field;
  const { files } = box;

  const split: ComposerSend =
    review.kind === COMMENT_REVIEW.ADDS
      ? {
          ...send,
          label: review.addLabel,
          onSend: review.onAdd,
          menu: { label: COMPOSER_WORDS.MORE_WAYS, ...menu.trigger() },
        }
      : press;

  const holding =
    mode === COMMENT_MODE.EDIT
      ? undefined
      : {
          "data-held": files.attachments.length > 0 || files.reading || box.dictating,
          "data-words": words !== "",
        };

  return (
    <>
      <MessageBox
        box={box}
        look={COMPOSER_LOOK.BARE}
        className={COMPOSER_CLASS}
        data-mode={mode}
        {...holding}
        {...files.drop.target}
        actions={start}
        beforeSend={cancel}
        send={split}
        notes={[note]}
      />
      {review.kind !== COMMENT_REVIEW.ADDS || menu.drawn === undefined ? null : (
        <ActionMenu
          label={COMPOSER_WORDS.MORE_WAYS}
          menu={menu.drawn}
          groups={[[{ label: review.nowLabel, chord: NOW_CHORD, onSelect: review.onNow }]]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function MarkdownBox({
  mode,
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  onLeave,
  busy,
  focus = false,
  suggestion,
  fieldRef,
  actions,
  send,
  note,
}: MarkdownCommentField & {
  mode: CommentMode;
  actions: React.JSX.Element;
  send: CommentSendPress;
  note: ComposerNote | undefined;
}): React.JSX.Element {
  const { opened, said } = useOpened(value);
  const handle = useRef<DescriptionEditorHandle | undefined>(undefined);
  const room = useRef<HTMLElement>(null);
  const unanswered = useRef(false);
  const block = suggestion === undefined ? undefined : suggestionBlock(suggestion);
  const over = value.length - PULL_REQUEST_WRITE_BOUNDS.MAX_BODY_CHARS;
  useAnnounceShown(ANNOUNCE.ALERT, over > 0 ? COMPOSER_WORDS.over(over) : "");

  useEffect(() => {
    const placed = room.current;

    if (!focus || placed === null || placed.isConnected) return undefined;

    const standing = new MutationObserver(() => {
      if (!placed.isConnected) return;
      standing.disconnect();
      handle.current?.focusAt(PLACEMENT_END);
    });

    standing.observe(document.body, { childList: true, subtree: true });

    return () => standing.disconnect();
  }, [focus]);

  useEffect(() => {
    if (fieldRef !== undefined) {
      fieldRef.current = room.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR) ?? null;
    }
  });

  const finish = (how: Finish) => {
    const answer = how === FINISH.SUBMIT ? onSubmit : onLeave;
    unanswered.current = answer === undefined;
    answer?.();
  };

  return (
    <div className="flex min-w-0 flex-col gap-item-gap">
      <ComposerFrame
        look={MARKDOWN_LOOK[mode]}
        className={COMPOSER_CLASS}
        data-mode={mode}
        aria-busy={busy}
        onKeyDown={(event) => {
          const finishing = event.key === "Escape" || enterSends(event);

          if (!finishing || !event.defaultPrevented) return;

          if (unanswered.current) {
            unanswered.current = false;

            return;
          }

          event.stopPropagation();
        }}
      >
        <MarkdownEditor
          key={opened.key}
          markdown={opened.markdown}
          label={label}
          roomLabel={COMPOSER_WORDS.room(label)}
          placeholder={placeholder}
          className={markdownClass("comment-editor-text text-foreground")}
          focus={focus}
          placement={focus ? PLACEMENT_END : undefined}
          handle={handle}
          room={room}
          onDraft={(markdown) => {
            said(markdown);
            onChange(markdown);
          }}
          onFinish={(_section, how) => finish(how)}
          sendsOnEnter
          ownBlocks={block === undefined ? undefined : [block]}
        />
        <ComposerFoot
          tools={
            block === undefined ? undefined : (
              <Tooltip label={COMPOSER_WORDS.ADD_SUGGESTION} fixedCopy>
                <IconButton
                  size={BUTTON_SIZE.COMPACT}
                  icon={block.row.icon}
                  label={COMPOSER_WORDS.ADD_SUGGESTION}
                  disabled={busy}
                  keepFocus
                  onClick={() => handle.current?.insertBlock({ markdown: block.markdown })}
                />
              </Tooltip>
            )
          }
          counter={{ length: value.length, limit: PULL_REQUEST_WRITE_BOUNDS.MAX_BODY_CHARS }}
          actions={actions}
          send={{ ...send, onSend: onSubmit }}
          notes={[note]}
        />
      </ComposerFrame>
      {over > 0 ? (
        <p className="comment-editor-note m-0 text-caption-inline text-destructive">
          {COMPOSER_WORDS.over(over)}
        </p>
      ) : null}
    </div>
  );
}
