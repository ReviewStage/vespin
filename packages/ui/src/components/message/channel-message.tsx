import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { SETTLED_DID, type SettledSaid } from "@repo/features/inbox-list-model";
import {
  CHAT_NEW_WORDS,
  CHAT_THREAD_WORDS,
  repliesWords,
  threadButtonWords,
} from "@repo/features/manager-chat-view";
import type { ReactNode } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { PencilLineIcon } from "../../icons/icons.js";
import { ChevronRightIcon } from "../../icons/lucide-glyphs.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { type ContextMenuProps, withContextMenu } from "../menu/context-menu.js";
import { MetaReason, type MetaReasonValue, MetaReasonWords } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { EditedMark, type EditHistory } from "./edit-history.js";
import { MessageActions, MessageFrame } from "./message.js";
import { LATER_MARK, type LaterMark, LaterMarkShown, ReminderGlyph } from "./reminder-mark.js";

const SHOWN_ON_HOVER =
  "opacity-0 transition-opacity duration-(--ui-duration-hover) group-hover/thread-bar:opacity-100 group-focus-visible/thread-bar:opacity-100";

const REPLIER_FACES = 3;

const GUTTER_TIME =
  "ui-channel-message-gutter-time whitespace-nowrap text-body leading-reading opacity-0 transition-opacity duration-(--ui-duration-hover) group-hover/message:opacity-100 group-[:is(:where(:root[data-keyboard=true])_:focus-within)]/message:opacity-100 group-data-[held]/message:opacity-100 no-hover:hidden";

function ContinuedGutter({
  later,
  sentAt,
}: {
  later: LaterMark | undefined;
  sentAt: number | undefined;
}): React.JSX.Element | null {
  if (later !== undefined) return <ReminderGlyph />;

  if (sentAt === undefined) return null;

  return (
    <span className={GUTTER_TIME}>
      <Time at={sentAt} look={TIME_LOOK.CLOCK} className="text-caption text-muted-foreground" />
    </span>
  );
}

function PinnedLine({ words, by }: { words: string; by: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-channel-message-pinned flex min-w-0 basis-full items-center gap-icon-gap-compact ps-channel-text text-caption text-muted-foreground [&_svg]:size-ui-12 [&_svg]:flex-none [&_svg]:text-attention">
      <GLYPH.PIN aria-hidden="true" />
      <OneLine>{words}</OneLine>
      {by}
    </span>
  );
}

export function ChannelMessage({
  avatar,
  name,
  via,
  at,
  sentAt,
  mark,
  continues = false,
  open = false,
  actions,
  contextMenu,
  held = false,
  under,
  messageId,
  edited = false,
  editing = false,
  history,
  faded = false,
  later,
  settled,
  pinned,
  pinnedBy,
  children,
}: {
  avatar: ReactNode;
  name: ReactNode;
  via?: ReactNode;
  at?: ReactNode;
  sentAt?: number | undefined;
  mark?: ReactNode;
  continues?: boolean | undefined;
  open?: boolean | undefined;
  actions?: ReactNode;
  contextMenu?: ContextMenuProps | undefined;
  held?: boolean | undefined;
  under?: ReactNode;
  messageId?: string | undefined;
  edited?: boolean | undefined;
  editing?: boolean | undefined;
  history?: EditHistory | undefined;
  faded?: boolean | undefined;
  later?: LaterMark | undefined;
  settled?: SettledSaid | undefined;
  pinned?: string | undefined;
  pinnedBy?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const joined = continues && settled === undefined;
  const marked = edited && !editing;

  return (
    <MessageFrame
      revealActionsOnTap
      className="ui-channel-message relative -mx-ui-8 flex min-w-0 gap-ui-8 rounded-ui-6 px-ui-8 py-ui-4 hover:bg-muted data-[held]:bg-muted data-[open]:bg-message-open data-[open]:hover:bg-message-open data-[reminded]:bg-attention-tint data-[pinned]:not-data-[open]:bg-message-pinned data-[pinned]:flex-wrap data-[pinned]:gap-y-0"
      data-continues={joined ? "" : undefined}
      data-settled={settled}
      data-reminded={later?.standing === LATER_MARK.DUE ? "" : undefined}
      data-held={held ? "" : undefined}
      data-open={open ? "" : undefined}
      data-pinned={pinned === undefined ? undefined : ""}
      data-message-id={messageId}
    >
      {pinned === undefined ? null : <PinnedLine words={pinned} by={pinnedBy} />}
      <span className="ui-channel-message-avatar inline-flex w-channel-avatar flex-none items-start justify-center">
        {joined ? <ContinuedGutter later={later} sentAt={editing ? undefined : sentAt} /> : avatar}
      </span>
      <div
        className="ui-channel-message-body flex min-w-0 flex-1 flex-col gap-ui-4"
        {...withContextMenu<HTMLDivElement>(contextMenu, {})}
      >
        {joined ? null : settled !== undefined ? (
          <p className="ui-channel-message-head ui-channel-message-settled m-0 min-w-0 text-body text-muted-foreground">
            <span className="font-ui-semibold text-foreground">{name}</span>{" "}
            {via === undefined || via === null ? null : (
              <span className="ui-channel-message-via me-ui-6 inline-flex align-middle">{via}</span>
            )}
            <span className="ui-channel-message-did">{SETTLED_DID[settled]}</span>
            {at === undefined ? null : (
              <span className="ms-ui-6 whitespace-nowrap text-caption">{at}</span>
            )}
            {mark === undefined || mark === null ? null : (
              <span className="ui-channel-message-mark ms-ui-6 inline-flex align-middle">
                {mark}
              </span>
            )}
            {later === undefined ? null : (
              <span className="ms-ui-6 inline-flex">
                <LaterMarkShown mark={later} />
              </span>
            )}
          </p>
        ) : (
          <div className="ui-channel-message-head flex min-w-0 items-baseline gap-ui-6">
            <OneLine className="font-ui-semibold text-body text-foreground">{name}</OneLine>
            {via === undefined || via === null ? null : (
              <span className="ui-channel-message-via flex min-w-0 self-center">{via}</span>
            )}
            {at === undefined ? null : (
              <span className="flex-none text-caption text-muted-foreground">{at}</span>
            )}
            {mark === undefined || mark === null ? null : (
              <span className="ui-channel-message-mark flex-none self-center">{mark}</span>
            )}
            {later === undefined ? null : <LaterMarkShown mark={later} />}
          </div>
        )}
        <div
          className={`ui-channel-message-words ${REPLAY_PRIVATE} min-w-0 empty:hidden text-body leading-reading text-foreground data-[faded]:opacity-unsent ${marked ? "[&>:nth-last-child(2)>p:last-child]:inline [&>:nth-last-child(2)]:inline [&>.contents:nth-last-child(2)>:last-child>p:last-child]:inline [&>.contents:nth-last-child(2)>:last-child]:inline" : ""}`}
          data-faded={faded ? "" : undefined}
        >
          {children}
          {marked ? (
            <span className="ui-channel-message-edited ms-ui-4 text-caption text-muted-foreground">
              <EditedMark history={history} />
            </span>
          ) : null}
        </div>
        {under}
      </div>
      {actions === undefined || actions === null ? null : (
        <div className="ui-channel-message-actions pointer-events-none absolute -top-ui-12 end-ui-8 z-1">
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

function ThreadUnread(): React.JSX.Element {
  return (
    <span className="ui-thread-replies-unread flex flex-none items-center gap-icon-gap-compact text-working">
      <span className="size-status-dot flex-none rounded-disc bg-working" aria-hidden="true" />
      {CHAT_THREAD_WORDS.UNREAD}
    </span>
  );
}

export function ThreadReplies({
  count,
  faces,
  open = false,
  mark,
  lastAt,
  drafted = false,
  unread = false,
  onOpen,
}: {
  count: number;
  mark?: MetaReasonValue | undefined;
  drafted?: boolean | undefined;
  unread?: boolean | undefined;
  lastAt?: number | undefined;
  faces: readonly ReactNode[];
  open?: boolean | undefined;
  onOpen: () => void;
}): React.JSX.Element {
  const showDraft = drafted && !open;
  const showUnread = unread && !open;

  return (
    <ButtonPrimitive
      type="button"
      className="ui-thread-replies group/thread-bar -ms-ui-8 flex min-w-0 max-w-thread-replies items-center gap-ui-8 self-stretch rounded-ui-8 border-0 bg-transparent px-ui-8 py-ui-6 text-start font-ui text-caption text-muted-foreground inset-ring inset-ring-transparent cursor-press hover:bg-ground hover:inset-ring-border focus-visible:bg-ground focus-visible:inset-ring-border"
      aria-expanded={open}
      onClick={onOpen}
    >
      {faces.length === 0 ? null : (
        <span className="flex flex-none items-center gap-ui-2" aria-hidden>
          {faces.slice(0, REPLIER_FACES).map((face, index) => (
            <span key={index} className="inline-flex">
              {face}
            </span>
          ))}
        </span>
      )}
      <span className="flex min-w-0 flex-1 items-center gap-ui-8">
        <span className="flex min-w-0 shrink items-center gap-icon-gap-compact">
          {count === 0 && mark !== undefined && !showDraft ? (
            <span className="ui-thread-replies-reason min-w-0 overflow-hidden whitespace-nowrap">
              <span className="sr-only">{`${CHAT_THREAD_WORDS.REPLY}, `}</span>
              <MetaReasonWords reason={mark} />
            </span>
          ) : (
            <>
              <span className="ui-thread-replies-count flex flex-none items-center gap-icon-gap-compact font-ui-semibold text-accent-ink [&_svg]:size-ui-12">
                {showDraft && count === 0 ? (
                  <>
                    <span className="sr-only">{`${CHAT_THREAD_WORDS.REPLY}, `}</span>
                    <PencilLineIcon aria-hidden="true" />
                  </>
                ) : null}
                {threadButtonWords(count, drafted, open)}
              </span>
              {showUnread ? <ThreadUnread /> : null}
              {mark === undefined ? null : (
                <span className="min-w-0 overflow-hidden whitespace-nowrap">
                  <MetaReason reason={mark} />
                </span>
              )}
            </>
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

export function ThreadRule({
  count,
  label,
  mark,
}: {
  count: number;
  label?: string | undefined;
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

export const NEW_MESSAGES_STANDING = {
  UNREAD: "unread",
  READ: "read",
} as const;

export type NewMessagesStanding =
  (typeof NEW_MESSAGES_STANDING)[keyof typeof NEW_MESSAGES_STANDING];

const NEW_MESSAGES_WEIGHT = {
  [NEW_MESSAGES_STANDING.UNREAD]: "font-ui-semibold",
  [NEW_MESSAGES_STANDING.READ]: "font-ui-regular",
} as const satisfies Record<NewMessagesStanding, string>;

const NEW_MESSAGES_LINE = {
  [NEW_MESSAGES_STANDING.UNREAD]: "h-ui-2",
  [NEW_MESSAGES_STANDING.READ]: "h-px",
} as const satisfies Record<NewMessagesStanding, string>;

export function newMessagesStandingOf(unread: boolean): NewMessagesStanding {
  return unread ? NEW_MESSAGES_STANDING.UNREAD : NEW_MESSAGES_STANDING.READ;
}

export function NewMessagesRule({
  standing = NEW_MESSAGES_STANDING.UNREAD,
}: {
  standing?: NewMessagesStanding | undefined;
}): React.JSX.Element {
  return (
    <div
      className={`ui-new-messages-rule flex items-center gap-ui-8 pb-ui-6 text-caption text-accent-ink ${NEW_MESSAGES_WEIGHT[standing]}`}
    >
      <span className={`flex-1 bg-accent-ink ${NEW_MESSAGES_LINE[standing]}`} />
      <span className="flex-none">{CHAT_NEW_WORDS}</span>
    </div>
  );
}
