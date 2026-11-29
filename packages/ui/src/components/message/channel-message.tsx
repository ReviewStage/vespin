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
 * A message whose words were edited since it was sent says so right after
 * its last word (`edited`), in the muted ink, as a channel's do. One that
 * did not go wears its words and files faded (`faded`), while what stands
 * under them, the line saying it was not sent (`MessageNotSent`), keeps
 * its full ink.
 *
 * A reply in a thread posted to the channel too (`repliedTo`) says so over
 * its words, as Slack's does: "replied to a thread:" and the words of the
 * message it answers on one line, in the muted caption, which open that
 * thread. Only the first half is the app's own words; the quote is a
 * person's, so the recording masks it. In its thread, the same reply says
 * under its words that it went to the channel too (`alsoSent`), in the
 * muted caption, pressing nothing.
 *
 * A message others answered in its thread says so under its words
 * (`ThreadReplies`): the faces of who answered and how many replies, in the
 * accent's ink, which opens the thread. Where the thread needs the reader
 * or holds an ask, the summary says why after it (`mark`, a `MetaReason`):
 * in the attention ink while it needs them ("2 replies · Asked you"), so a
 * thread asking them is told from one that does not, and muted once
 * answered or while it waits on someone else. The thread stands in a tab of the
 * side panel beside the channel: the message it answers, then the replies
 * under a rule that counts them (`ThreadRule`). The first message after
 * the reader's mark of the channel stands under a rule in the accent's ink
 * that says New (`NewMessagesRule`), as a channel's New line does.
 *
 * The summary and the rule may say words of their own in the count's place
 * (`label`), as a feed's card folds its earlier replies ("12 earlier
 * replies", "Show fewer replies"). Set at a message's text column (`ps-channel-text`), a summary
 * with no faces starts its words exactly where the message's do.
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
import { ReplayMask, ReplayUnmask } from "../../session-replay-marks.js";
import { type ContextMenuProps, withContextMenu } from "../menu/context-menu.js";
import { MetaReason, type MetaReasonValue } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { TextButton } from "../text-button/text-button.js";
import { MessageActions, MessageFrame } from "./message.js";

/** How many of a thread's repliers' faces its summary shows, the rest counted in its words alone. */
const REPLIER_FACES = 3;

/** The thread a reply posted to the channel too answers: the words of the message it answers, on one line, and the press that opens the thread. */
export interface ChannelRepliedTo {
  readonly excerpt: string;
  readonly onOpen: () => void;
}

/**
 * One message of a channel: `avatar` and `name` over its words with `at`
 * beside the name, or its words alone where it `continues` its sender's
 * run; the thread it answers over its words where it is a reply posted to
 * the channel too (`repliedTo`); `actions` over its top end corner while it
 * is pointed at, and what stands under its words (`under`), such as a
 * thread's summary.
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
  repliedTo,
  alsoSent = false,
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
  /** The thread it answers, where it is a reply posted to the channel too, said over its words; none for any other message. */
  repliedTo?: ChannelRepliedTo | undefined;
  /** Whether it is a reply posted to the channel too, as its thread draws it, which says so under its words. */
  alsoSent?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <MessageFrame
      revealActionsOnTap
      className="ui-channel-message relative -mx-ui-8 flex min-w-0 gap-ui-8 rounded-ui-6 px-ui-8 py-ui-4 hover:bg-muted data-[held]:bg-muted data-[open]:bg-message-open data-[open]:hover:bg-message-open"
      data-continues={continues ? "" : undefined}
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
        {continues ? null : (
          <div className="ui-channel-message-head flex min-w-0 items-baseline gap-ui-6">
            <OneLine className="font-ui-semibold text-body text-foreground">{name}</OneLine>
            {at === undefined ? null : (
              <span className="flex-none text-caption text-muted-foreground">{at}</span>
            )}
          </div>
        )}
        {repliedTo === undefined ? null : (
          <div className="ui-channel-message-replied-to flex min-w-0 text-caption text-muted-foreground">
            <TextButton onClick={repliedTo.onOpen}>
              <ReplayUnmask>{CHAT_THREAD_WORDS.REPLIED_TO}</ReplayUnmask>{" "}
              <ReplayMask>{repliedTo.excerpt}</ReplayMask>
            </TextButton>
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
        {alsoSent ? (
          <span className="ui-channel-message-also-sent text-caption text-muted-foreground">
            <ReplayUnmask>{CHAT_THREAD_WORDS.ALSO_SENT}</ReplayUnmask>
          </span>
        ) : null}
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

/** A thread's summary under the message it answers: up to three of its repliers' faces (`faces`) and how many replies it holds, or its own words (`label`), which opens the thread (`onOpen`). */
export function ThreadReplies({
  count,
  faces,
  open = false,
  label,
  mark,
  onOpen,
}: {
  count: number;
  /** Where the thread's ask stands, as a badge after the summary: its words, in the needs-you tone while it waits on the reader and the neutral one otherwise; none where it asks nothing. */
  mark?: MetaReasonValue | undefined;
  /** Words of its own in the count's place, such as "12 earlier replies"; the count's where none is given. */
  label?: string | undefined;
  /** One face to each replier, the first to answer first. */
  faces: readonly ReactNode[];
  /** Whether the thread stands open in its pane. */
  open?: boolean | undefined;
  onOpen: () => void;
}): React.JSX.Element {
  const summary = (
    <ButtonPrimitive
      type="button"
      className="ui-thread-replies -ms-ui-4 flex [border:0] bg-transparent font-ui w-max max-w-full items-center gap-icon-gap-compact rounded-ui-6 px-ui-4 py-ui-2 text-caption font-ui-semibold text-accent-ink cursor-press hover:bg-fill-strong data-[open]:bg-fill-strong"
      data-open={open ? "" : undefined}
      aria-expanded={open}
      onClick={onOpen}
    >
      {/* Note that no faces draw no span, because an empty one and the gap after it would set the words off the text column. */}
      {faces.length === 0 ? null : (
        <span className="flex items-center gap-ui-2" aria-hidden>
          {faces.slice(0, REPLIER_FACES).map((face, index) => (
            <span key={index} className="inline-flex">
              {face}
            </span>
          ))}
        </span>
      )}
      {label ?? repliesWords(count)}
    </ButtonPrimitive>
  );

  if (mark === undefined) return summary;

  return (
    <span className="ui-thread-replies-marked flex min-w-0 items-center gap-icon-gap-compact">
      {summary}
      <MetaReason reason={mark} />
    </span>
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
