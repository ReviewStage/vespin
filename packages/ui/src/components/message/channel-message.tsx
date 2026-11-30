/**
 * channel-message.tsx -- a chat drawn as a team channel: full-width rows of a sender's picture, name, time, and words; a thread's replies summed under the message they answer; and the thread itself in a pane beside the channel.
 *
 * A channel stands every message at the column's left, whoever sent it, as
 * a row: the sender's picture in a gutter, their name in bold and when it
 * was sent in the muted ink over the words. A message that goes on its
 * sender's run (`continues`) draws neither, its words set at the gutter's
 * edge under the one before, so a run reads as one block. The row lights
 * under the pointer, its wash reaching a step past the column's edge on
 * either side, so its picture and words stand on the column's content edge,
 * where the box under the log and the rules between its rows stand. It pads
 * itself alike above and below, so a run's rows part by that padding alone,
 * and its name, words, and what stands under them stand a step apart. Its
 * actions (`actions`) float over its top end corner while the pointer or
 * the keyboard is on it, as a channel's do, so they add nothing to its
 * height; and while its menu stands open (`held`), the row stays lit and
 * its actions stay up, as a channel's do, wherever the pointer goes.
 *
 * A message the reader's reminder stands on, come due (`reminded`), wears
 * the attention tint and says Reminder over its name in the muted ink, as
 * a channel's due reminder marks the message it was set on.
 *
 * A message whose words were edited since it was sent says so right after
 * its last word (`edited`), in the muted ink, as a channel's do. One that
 * did not go wears its words and files faded (`faded`), while what stands
 * under them, the line saying it was not sent (`MessageNotSent`), keeps
 * its full ink.
 *
 * A message others answered in its thread says so under its words
 * (`ThreadReplies`) as Slack's thread bar does: a row across the column,
 * the whole of it one press that opens the thread, quiet at rest (the faces
 * of who answered and how many replies in the accent's ink, as a line), and
 * under the pointer or the keyboard a rounded, bordered bar that also says
 * when the last reply came, with a › at its end. Where the thread needs the reader or holds
 * an ask, the bar says why after the count (`mark`, a `MetaReason`):
 * in the attention ink while it needs them ("2 replies · Asked you"), so a
 * thread asking them is told from one that does not, and muted once
 * answered or while it waits on someone else. The thread stands in a tab of the
 * side panel beside the channel: the message it answers, then the replies
 * under a rule that counts them (`ThreadRule`). The first message after
 * the reader's mark of the channel stands under a rule in the accent's ink
 * that says New (`NewMessagesRule`), as a channel's New line does.
 *
 * The rule may say words of their own in the count's place (`label`), as
 * a feed's card folds its earlier replies ("Show fewer replies").
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import {
  CHAT_EDIT_WORDS,
  CHAT_NEW_WORDS,
  CHAT_THREAD_WORDS,
  repliesWords,
} from "@repo/features/manager-chat-view";
import type { ReactNode } from "react";
import { ChevronRightIcon } from "../../icons/lucide-glyphs.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { type ContextMenuProps, withContextMenu } from "../menu/context-menu.js";
import { MetaReason, type MetaReasonValue } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { MessageActions, MessageFrame } from "./message.js";
import { ReminderMark } from "./reminder-mark.js";

/**
 * What of a thread bar stands only while it is pointed at, focused by the
 * keyboard, or its thread is open: when the last reply came and the ›, as
 * Slack's bar shows them. Note that they fade rather than leave, so the bar
 * keeps its height and a screen reader still hears the last reply's time.
 */
const SHOWN_ON_HOVER =
  "opacity-0 transition-opacity duration-(--ui-duration-hover) group-hover/thread-bar:opacity-100 group-focus-visible/thread-bar:opacity-100 group-data-[open]/thread-bar:opacity-100";

/** How many of a thread's repliers' faces its summary shows, the rest counted in its words alone. */
const REPLIER_FACES = 3;

/**
 * One message of a channel: `avatar` and `name` over its words with `at`
 * beside the name, or its words alone where it `continues` its sender's
 * run; `actions` over its top end corner while it is pointed at, and what
 * stands under its words (`under`), such as a thread's summary.
 */
export function ChannelMessage({
  avatar,
  name,
  at,
  continues = false,
  open = false,
  actions,
  contextMenu,
  held = false,
  under,
  messageId,
  edited = false,
  faded = false,
  reminded = false,
  remindedAt,
  onRemoveReminder,
  children,
}: {
  avatar: ReactNode;
  name: ReactNode;
  /** When it was sent, as a `Time`; none where it is not known. */
  at?: ReactNode;
  /** Whether it goes on its sender's run, drawn with no picture, name, or time. */
  continues?: boolean | undefined;
  /** Whether its thread stands open beside the channel, which holds the row in a steady tint. */
  open?: boolean | undefined;
  actions?: ReactNode;
  /** The menu a right-click or a long press on it opens; none where it has none. */
  contextMenu?: ContextMenuProps | undefined;
  /** Whether its menu stands open, which holds the row lit and its actions up. */
  held?: boolean | undefined;
  under?: ReactNode;
  /** The message's id, which a reader finds its row by. */
  messageId?: string | undefined;
  /** Whether its words were edited since it was sent, which a mark after them says. */
  edited?: boolean | undefined;
  /** Whether it did not go, which fades its words and files but not what stands under them. */
  faded?: boolean | undefined;
  /** Whether the reader's reminder on its thread stands on it and came due, which tints it and says Reminder over it. */
  reminded?: boolean | undefined;
  /** When the reminder that came due on it was for, which its mark says after Reminder; none says Reminder alone. */
  remindedAt?: number | undefined;
  /** Removes that reminder, which a × after its mark presses; none draws no ×. */
  onRemoveReminder?: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <MessageFrame
      revealActionsOnTap
      className="ui-channel-message relative -mx-ui-8 flex min-w-0 gap-ui-8 rounded-ui-6 px-ui-8 py-ui-4 hover:bg-muted data-[held]:bg-muted data-[open]:bg-message-open data-[open]:hover:bg-message-open data-[reminded]:bg-attention-tint"
      data-continues={continues ? "" : undefined}
      data-reminded={reminded ? "" : undefined}
      data-held={held ? "" : undefined}
      data-open={open ? "" : undefined}
      data-message-id={messageId}
    >
      <span className="ui-channel-message-avatar inline-flex w-channel-avatar flex-none items-start justify-center">
        {continues ? null : avatar}
      </span>
      <div
        className="ui-channel-message-body flex min-w-0 flex-1 flex-col gap-ui-4"
        {...withContextMenu<HTMLDivElement>(contextMenu, {})}
      >
        {reminded ? (
          <span className="ui-channel-message-reminder flex">
            <ReminderMark at={remindedAt} onRemove={onRemoveReminder} />
          </span>
        ) : null}
        {continues ? null : (
          <div className="ui-channel-message-head flex min-w-0 items-baseline gap-ui-6">
            <OneLine className="font-ui-semibold text-body text-foreground">{name}</OneLine>
            {at === undefined ? null : (
              <span className="flex-none text-caption text-muted-foreground">{at}</span>
            )}
          </div>
        )}
        {/* Note that an edited message's mark runs on after its last paragraph, as Slack's does: the words' own block and that paragraph stand inline, so the mark follows the last word. */}
        <div
          className={`ui-channel-message-words min-w-0 text-body leading-reading text-foreground data-[faded]:opacity-unsent ${edited ? "[&>:nth-last-child(2)>p:last-child]:inline [&>:nth-last-child(2)]:inline" : ""}`}
          data-faded={faded ? "" : undefined}
        >
          {children}
          {edited ? (
            <span className="ui-channel-message-edited ms-ui-4 text-caption text-muted-foreground">
              <ReplayUnmask>{CHAT_EDIT_WORDS.EDITED}</ReplayUnmask>
            </span>
          ) : null}
        </div>
        {under}
      </div>
      {actions === undefined || actions === null ? null : (
        <div className="ui-channel-message-actions absolute -top-ui-12 end-ui-8 z-1">
          <MessageActions held={held}>
            <span className="flex items-center gap-ui-2 rounded-ui-6 border border-border bg-popover p-ui-2 shadow-menu">
              {actions}
            </span>
          </MessageActions>
        </div>
      )}
    </MessageFrame>
  );
}

/**
 * A thread's summary under the message it answers, drawn as Slack's thread
 * bar: one row across the message's column that opens the thread (`onOpen`)
 * wherever it is pressed, quiet at rest and outlined while pointed at or
 * focused. It holds up to three of the
 * repliers' faces (`faces`), how many replies there are in the accent's ink,
 * or Reply in thread before anyone answered, where the thread's ask stands
 * (`mark`), when it was last answered (`lastAt`), and a › at its end.
 */
export function ThreadReplies({
  count,
  faces,
  open = false,
  mark,
  lastAt,
  onOpen,
}: {
  count: number;
  /** Where the thread's ask stands, said after the count: in the needs-you tone while it waits on the reader and the neutral one otherwise; none where it asks nothing. */
  mark?: MetaReasonValue | undefined;
  /** When the thread was last answered; none before anyone answered. */
  lastAt?: number | undefined;
  /** One face to each replier, the first to answer first. */
  faces: readonly ReactNode[];
  /** Whether the thread stands open in its pane. */
  open?: boolean | undefined;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <ButtonPrimitive
      type="button"
      className="ui-thread-replies group/thread-bar flex w-full min-w-0 items-center gap-ui-8 rounded-ui-8 border border-transparent bg-transparent px-ui-8 py-ui-6 text-start font-ui text-caption text-muted-foreground cursor-press hover:border-border hover:bg-ground focus-visible:border-border focus-visible:bg-ground data-[open]:border-border data-[open]:bg-muted"
      data-open={open ? "" : undefined}
      aria-expanded={open}
      onClick={onOpen}
    >
      {/* Note that no faces draw no span, because an empty one and the gap after it would set the words off the bar's edge. */}
      {faces.length === 0 ? null : (
        <span className="flex flex-none items-center gap-ui-2" aria-hidden>
          {faces.slice(0, REPLIER_FACES).map((face, index) => (
            <span key={index} className="inline-flex">
              {face}
            </span>
          ))}
        </span>
      )}
      {/* Note that what stands between the faces and the › gives way on a narrow column, the last reply's time taking only the room left over, so it is gone before the reason clips, and the › always stays inside the bar. */}
      <span className="flex min-w-0 flex-1 items-center gap-ui-8">
        <span className="flex min-w-0 shrink items-center gap-icon-gap-compact">
          <span className="ui-thread-replies-count flex-none font-ui-semibold text-accent-ink">
            {count === 0 ? CHAT_THREAD_WORDS.REPLY : repliesWords(count)}
          </span>
          {mark === undefined ? null : (
            <span className="min-w-0 overflow-hidden whitespace-nowrap">
              <MetaReason reason={mark} />
            </span>
          )}
        </span>
        {lastAt === undefined ? null : (
          <OneLine className={`ui-thread-replies-last min-w-0 grow basis-0 ${SHOWN_ON_HOVER}`}>
            {CHAT_THREAD_WORDS.LAST_REPLY}{" "}
            <Time at={lastAt} look={TIME_LOOK.REPLIED} hint={false} />
          </OneLine>
        )}
      </span>
      <span className={`flex flex-none items-center ${SHOWN_ON_HOVER}`} aria-hidden>
        <ChevronRightIcon />
      </span>
    </ButtonPrimitive>
  );
}

/** The rule under a thread's message, in its tab, that counts the replies after it, or says its own words (`label`), with where the thread's ask stands after them (`mark`); none before anyone answered. */
export function ThreadRule({
  count,
  label,
  mark,
}: {
  count: number;
  /** Words of its own in the count's place; the count's where none is given. */
  label?: string | undefined;
  /** Where the thread's ask stands, as a badge after the words; none where it asks nothing. */
  mark?: MetaReasonValue | undefined;
}): React.JSX.Element | null {
  if (count === 0) return null;

  return (
    <div className="ui-thread-rule flex items-center gap-ui-8 py-ui-6 text-caption text-muted-foreground">
      <span className="flex-none">{label ?? repliesWords(count)}</span>
      {mark === undefined ? null : <MetaReason reason={mark} />}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** The rule over the first message after the reader's mark of the channel, in the accent's ink, saying New at its end. */
export function NewMessagesRule(): React.JSX.Element {
  return (
    <div className="ui-new-messages-rule flex items-center gap-ui-8 pb-ui-6 text-caption font-ui-semibold text-accent-ink">
      <span className="h-px flex-1 bg-accent-ink" />
      <span className="flex-none">{CHAT_NEW_WORDS}</span>
    </div>
  );
}
