import { pendingCommentsWords } from "@repo/features/pull-request-model";
import {
  AnchoredPopover,
  BLOCK_LIST_ELEMENT,
  BlockList,
  BlockListItem,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  COMPOSER_LOOK,
  CornerCount,
  FoldingButton,
  IconButton,
  POPOVER_ALIGN,
  PopoverPanel,
  Tooltip,
} from "@repo/ui";
import { GLYPH, MessageSquarePlusIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { type ReactNode, type RefObject, useId, useMemo, useRef } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { useHandedWords } from "./box-words.js";
import { MessageBox, useMessageBox } from "./message-box.js";
import { PENDING_WORDS } from "./pending-comments.js";

export interface ReviewWords {
  readonly open: string;
  readonly openWith: (count: number) => string;
  readonly title: string;
  readonly lead: (count: number) => string;
  readonly body: string;
  readonly placeholder: string;
  readonly send: string;
  readonly sending: string;
}

export const REVIEW_PANEL_WORDS = {
  TITLE: "Finish your review",
  CLOSE: "Close",
  CANCEL: "Cancel",
  DISCARD: "Discard",
  BODY: "Review comment",
  pending: pendingCommentsWords,
} as const;

export interface PendingItem {
  readonly key: string;
  readonly comment: ReactNode;
}

const PANEL_WIDTH = 480;

function overPanel(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest('[role="alertdialog"], [role="menu"]') !== null
  );
}

interface ReviewDraft {
  readonly body: string;
  readonly setBody: (body: string) => void;
  readonly over: boolean;
  readonly maxLength: number;
  readonly submit: () => void;
}

function ReviewPanel({
  open,
  id,
  words,
  count,
  draft,
  sending,
  pending,
  choices,
  note,
  onDiscard,
  onClose,
  onLeave,
}: {
  open: boolean;
  id: string;
  words: ReviewWords;
  count: number;
  draft: ReviewDraft;
  sending: boolean;
  pending: readonly PendingItem[];
  choices: ReactNode;
  note: ReactNode;
  onDiscard: (() => void) | undefined;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
}): React.JSX.Element {
  const box = useMessageBox({
    draft: useHandedWords(draft.body),
    setDraft: draft.setBody,
    placeholder: words.placeholder,
    label: words.body,
    maxLength: draft.maxLength,
    onSubmit: () => {
      if (!sending) draft.submit();
    },
    onLeave: sending ? undefined : onClose,
    held: sending,
    takesFiles: false,
    focus: true,
    focusedByOwner: true,
  });

  const { room } = box;

  const field = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        return room.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR) ?? null;
      },
    }),
    [room],
  );

  return (
    <PopoverPanel
      open={open}
      id={id}
      title={words.title}
      replayUnmasked
      closeLabel={REVIEW_PANEL_WORDS.CLOSE}
      initialFocus={field}
      onDismiss={onClose}
      onLeave={onLeave}
    >
      <p className="m-0 -mt-ui-8 text-muted-foreground">
        <ReplayUnmask>{words.lead(count)}</ReplayUnmask>
      </p>
      {pending.length === 0 ? null : (
        <BlockList as={BLOCK_LIST_ELEMENT.OL} label={PENDING_WORDS.PENDING}>
          {pending.map((item) => (
            <BlockListItem key={item.key}>{item.comment}</BlockListItem>
          ))}
        </BlockList>
      )}
      {choices}
      <MessageBox
        box={box}
        look={COMPOSER_LOOK.INPUT}
        className="review-summary"
        tools={
          onDiscard === undefined ? undefined : (
            <Tooltip label={REVIEW_PANEL_WORDS.DISCARD}>
              <IconButton
                variant={BUTTON_VARIANT.DANGER_QUIET}
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.DELETE />}
                label={REVIEW_PANEL_WORDS.DISCARD}
                disabled={sending}
                onClick={onDiscard}
              />
            </Tooltip>
          )
        }
        beforeSend={
          <Button variant={BUTTON_VARIANT.QUIET} size={BUTTON_SIZE.COMPACT} onClick={onClose}>
            <ReplayUnmask>{REVIEW_PANEL_WORDS.CANCEL}</ReplayUnmask>
          </Button>
        }
        send={{
          label: words.send,
          inWords: true,
          empty: draft.over,
          busy: sending,
          busyLabel: words.sending,
        }}
      />
      {note}
    </PopoverPanel>
  );
}

export function ReviewPress({
  className,
  words,
  count,
  open,
  onOpen: setOpen,
  draft,
  sending,
  pending = [],
  choices,
  note,
  onDiscard,
  onSent,
}: {
  className: string;
  words: ReviewWords;
  count: number;
  open: boolean;
  onOpen: (open: boolean) => void;
  draft: Omit<ReviewDraft, "submit">;
  sending: boolean;
  pending?: readonly PendingItem[] | undefined;
  choices?: ReactNode;
  note?: ReactNode;
  onDiscard: (() => void) | undefined;
  onSent: (done: () => void) => void;
}): React.JSX.Element {
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const submit = () => {
    if (draft.over) return;
    onSent(() => {
      draft.setBody("");
      close();
    });
  };

  return (
    <div className={`${className} relative flex`} ref={root}>
      <FoldingButton
        ref={trigger}
        label={words.open}
        icon={
          <CornerCount count={count}>
            <MessageSquarePlusIcon aria-hidden="true" />
          </CornerCount>
        }
        name={count === 0 ? undefined : words.openWith(count)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      />
      <AnchoredPopover
        open={open}
        align={POPOVER_ALIGN.END}
        width={PANEL_WIDTH}
        onPressAway={sending ? undefined : () => setOpen(false)}
        holds={overPanel}
      >
        <ReviewPanel
          open={open}
          id={panelId}
          words={words}
          count={count}
          draft={{ ...draft, submit }}
          sending={sending}
          pending={pending}
          choices={choices}
          note={note}
          onDiscard={onDiscard}
          onClose={close}
          onLeave={(left) => {
            if (sending || overPanel(left)) return;

            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        />
      </AnchoredPopover>
    </div>
  );
}
