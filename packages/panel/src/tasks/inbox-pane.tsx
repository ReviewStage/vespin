import { ENTITY_KIND } from "@repo/features/entity-kind";
import { askHeadWords, NEWER_APP_ASK } from "@repo/features/inbox-ask-words";
import { answerOf, type InboxDraft } from "@repo/features/inbox-draft";
import {
  holderTask,
  holderWorkspaceId,
  INBOX_EARLIER_WORDS,
  INBOX_EVENT_WORDS,
  INBOX_THREAD_EVENT,
  type InboxAnyHolder,
  type InboxThreadEventLine,
  type InboxThreadEventsAfter,
  inboxCloseNotes,
  inboxThreadEvents,
  knownAsk,
  readersItem,
  sentStamp,
} from "@repo/features/inbox-list-model";
import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  UNDELIVERED_WORDS,
  UNHEARD_UNDELIVERED,
  type UndeliveredReply,
} from "@repo/features/inbox-undelivered";
import {
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_BOUNDS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxFormValue,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  inboxAddressedTo,
  inboxThreadWithOlder,
  inboxWaitsOn,
  openAskOf,
} from "@repo/features/inbox-wire";
import { cardTitle } from "@repo/features/plain-words";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskSummary } from "@repo/features/task-wire";
import { VERB } from "@repo/features/words";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BackButton,
  Badge,
  Breadcrumbs,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  CardHead,
  type Crumb,
  ErrorState,
  Fill,
  GAP,
  INLINE_REF_FIT,
  INLINE_REF_LOOK,
  InlineRef,
  LAYOUT_ELEMENT,
  MessageFailedMark,
  MoreButton,
  moreLabel,
  SidePanelIcon,
  STATUS_TONE,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  Toolbar,
  useMenu,
  useMinute,
} from "@repo/ui";
import {
  Conversation,
  ConversationContent,
  ConversationRows,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { VirtualRowPlace, VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { isWireString } from "@repo/wire";

import { CheckIcon } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActorGlyph, ActorLine, ActorRef, commentAuthor } from "../actor-ref.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import {
  AgentCrumbMenu,
  type CrumbHeld,
  NO_CRUMB_KEYS,
  TaskCrumbMenu,
  THREAD_AGENT_COPY_KEYS,
  THREAD_TASK_KEYS,
} from "../desktop/crumb-menus.js";
import { PhoneHead, phoneFindGroups } from "../desktop/phone-head.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { failureShown, unreadShown } from "../failure-report.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { LOG_OVER_COMPOSER_CLASS } from "./agent-composer.js";
import { AgentCard, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { SENDING } from "./held-reply.js";
import {
  type AnswerNewThread,
  answerKeywords,
  InboxAnswerBox,
  type InstantStartIn,
  type NewThreadStart,
} from "./inbox-answer-box.js";
import {
  ANSWERED,
  AnsweredCard,
  AskControls,
  DraftQuestion,
  HeldAsk,
  INBOX_ASK_BOX,
  INBOX_ASK_KIND,
  INBOX_ASK_STANDING,
  QuestionResolve,
  sendFromPane,
  useOptionNumbers,
  WaitingMarker,
  WithdrawnWhy,
} from "./inbox-ask-controls.js";
import type { InboxResolver } from "./inbox-close.js";
import type { InboxCodeDoors } from "./inbox-code-card.js";
import { INBOX_VIEW_ITEMS } from "./inbox-columns.js";
import { COMMENT, INBOX_THREAD, InboxComment } from "./inbox-comment.js";
import type { FormTextDoors } from "./inbox-form-text.js";
import { INBOX_ITEM_KEYS, inboxItemSubject, useInboxItemActions } from "./inbox-item-actions.js";
import { AddressedTo } from "./inbox-item-parts.js";
import {
  AgentName,
  type ItemAgent,
  ItemWords,
  MessageWords,
  SendingReplyWords,
  useMessageWriter,
  useReader,
} from "./inbox-message.js";
import { type InboxPager, InboxPagerControls } from "./inbox-pager.js";
import type { InboxReminder } from "./inbox-remind.js";
import { ResolvedComment } from "./inbox-resolved.js";
import { InboxStamp } from "./inbox-stamp.js";
import { REPLY_SCOPE, ReplyDoorProvider } from "./reply-to-selection.js";
import { SentWords } from "./skill-chip.js";
import { TAB_KIND, tabLook } from "./tab-look.js";
import type { AgentsControl } from "./use-agents.js";
import { usePlainLinkNames } from "./use-link-standing.js";
import {
  type InboxImageReads,
  type PendingInboxReply,
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
} from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";
import { type ThreadOlder, useThreadOlder } from "./use-thread-older.js";

const INBOX_PLACE = "inbox";

export const INBOX_PANE_ACTIONS = {
  BAR: "bar",
  SUBJECT: "subject",
} as const;

export type InboxPaneActions = (typeof INBOX_PANE_ACTIONS)[keyof typeof INBOX_PANE_ACTIONS];

function DraftReply({
  readerId,
  place,
  children,
}: {
  readerId: string | undefined;
  place: VirtualRowPlace;
  children: React.ReactNode;
}): React.JSX.Element {
  const reader = useReader(readerId);

  return (
    <InboxComment
      place={place}
      kind={COMMENT.DRAFT}
      author={commentAuthor(reader)}
      nameRef={<ActorRef actor={reader} nameOnly />}
    >
      {children}
    </InboxComment>
  );
}

function PendingReply({
  readerId,
  reply,
  now,
  place,
}: {
  readerId: string | undefined;
  reply: PendingInboxReply;
  now: number;
  place: VirtualRowPlace;
}): React.JSX.Element {
  const reader = useReader(readerId);

  return (
    <InboxComment
      place={place}
      kind={COMMENT.MESSAGE}
      author={commentAuthor(reader)}
      nameRef={<ActorRef actor={reader} nameOnly />}
      at={reply.at}
      now={now}
      trailing={
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SENDING}
        </Text>
      }
    >
      <SendingReplyWords text={reply.text} attachments={reply.attachments} />
    </InboxComment>
  );
}

interface UndeliveredDoors {
  readonly onRetry: (() => void) | undefined;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}

function UndeliveredReplyRow({
  itemId,
  readerId,
  reply,
  title,
  thread,
  now,
  place,
  doors,
}: {
  itemId: string;
  readerId: string | undefined;
  reply: UndeliveredReply;
  title: string;
  thread: readonly InboxMessage[];
  now: number;
  place: VirtualRowPlace;
  doors: UndeliveredDoors;
}): React.JSX.Element {
  const reader = useReader(readerId);
  const { answers } = reply;
  const answered = answers === undefined ? undefined : answeredAsk(thread, answers);

  return (
    <InboxComment
      place={place}
      kind={COMMENT.MESSAGE}
      author={commentAuthor(reader)}
      nameRef={<ActorRef actor={reader} nameOnly />}
      at={reply.at}
      now={now}
      trailing={
        <>
          {reply.startsThread === true ? (
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {UNDELIVERED_WORDS.NEW_THREAD}
            </Text>
          ) : null}
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.DANGER}>
            {UNDELIVERED_WORDS.NOT_DELIVERED}
          </Text>
          <MessageFailedMark
            label={UNDELIVERED_WORDS.NOT_DELIVERED}
            reason={filesLost(reply) ? UNDELIVERED_FILES_LOST : reply.why}
            replayUnmasked
            groups={[
              [
                ...(doors.onRetry === undefined
                  ? []
                  : [
                      {
                        label: VERB.TRY_AGAIN,
                        icon: <GLYPH.RETRY />,
                        onSelect: doors.onRetry,
                      },
                    ]),
                { label: UNDELIVERED_WORDS.EDIT, icon: <GLYPH.RENAME />, onSelect: doors.onEdit },
              ],
              [
                {
                  label: UNDELIVERED_WORDS.DELETE,
                  icon: <GLYPH.DELETE />,
                  danger: true,
                  onSelect: doors.onDelete,
                },
              ],
            ]}
            failure={failureShown({
              surface: FAILURE_SURFACE.INBOX_ANSWER,
              cause: FAILURE_CONDITION.NOT_KEPT,
              about: { inboxItemId: itemId },
            })}
          />
        </>
      }
    >
      {answers === undefined ? null : answered !== undefined && knownAsk(answered) ? (
        <AnsweredCard ask={answered} title={title} answers={answers} />
      ) : (
        <>
          <InboxStamp stamp={sentStamp(answers, answered)} />
          <AnswerValues values={answers.values ?? []} texts={NO_TEXT_LABELS} />
        </>
      )}
      <SendingReplyWords text={reply.text} attachments={reply.attachments} uploading={false} />
    </InboxComment>
  );
}

const NO_MESSAGES: readonly InboxMessage[] = [];

function AnswerValues({
  values,
  texts,
}: {
  values: readonly InboxFormValue[];
  texts: ReadonlySet<string>;
}): React.JSX.Element | null {
  if (values.length === 0) return null;

  return (
    <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.TIGHT} className="inbox-values" data-inbox-values="">
      {values.map(({ label, value }) => (
        <li
          key={label}
          className="inbox-value flex min-w-0 flex-wrap items-baseline gap-x-control-gap gap-y-list-gap"
        >
          <span className="inbox-value-label min-w-0 max-w-full flex-none text-muted-foreground wrap-anywhere">
            {label}
          </span>
          <div className="inbox-value-words m-0 min-w-0 flex-[1_1_16ch] wrap-anywhere select-text">
            {texts.has(label) && isWireString(value) ? (
              <SentWords text={value} />
            ) : (
              fieldValueWords(value)
            )}
          </div>
        </li>
      ))}
    </Stack>
  );
}

function EarlierMessages({
  by,
  place,
}: {
  by: ItemAgent;
  place: VirtualRowPlace;
}): React.JSX.Element {
  return (
    <li
      {...place}
      className="inbox-thread-earlier relative pb-ui-20 pl-inbox-earlier text-caption-inline text-muted-foreground before:absolute before:top-0 before:-bottom-inbox-face-half before:left-inbox-line before:w-ui-2 before:bg-border before:content-['']"
      data-inbox-earlier=""
    >
      <ActorLine>
        {"Earlier messages are in "}
        <AgentName by={by} />
        {"’s tab"}
      </ActorLine>
    </li>
  );
}

/**
 * The row under a thread's first message where messages older than those
 * the account's items carry stand, under Instant surfaces: read as the
 * reader moves toward the top (`Conversation`'s `onNearTop`), each page
 * landing below this row and above the messages drawn after it, which the
 * log's anchoring holds still; where the last ask failed, that failure with
 * Try again.
 */
function ThreadOlderRow({
  older,
  place,
}: {
  older: ThreadOlder;
  place: VirtualRowPlace;
}): React.JSX.Element {
  return (
    <li
      {...place}
      className="inbox-thread-earlier relative pb-ui-20 pl-inbox-earlier text-caption-inline text-muted-foreground"
      data-inbox-older=""
    >
      {older.failed ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.INBOX_READ)} onRetry={older.retry}>
          {INBOX_EARLIER_WORDS.EARLIER_NOT_READ}
        </ErrorState>
      ) : older.loading ? (
        INBOX_EARLIER_WORDS.READING_EARLIER
      ) : (
        INBOX_EARLIER_WORDS.EARLIER_MESSAGES
      )}
    </li>
  );
}

function Waiting({ on }: { on: InboxItem["startedBy"] }): React.JSX.Element | null {
  const starter = usePerson(on);

  if (on === undefined) return null;

  return (
    <span className="inbox-waiting-on text-muted-foreground" data-inbox-waiting="">
      Waiting on <ActorRef actor={starter} sentence chip />
    </span>
  );
}

function AnsweredMarker(): React.JSX.Element {
  return (
    <span data-inbox-settled="answered">
      <Badge tone={STATUS_TONE.COMPLETE} icon={<CheckIcon aria-hidden="true" />}>
        {ANSWERED}
      </Badge>
    </span>
  );
}

const THREAD_ROW = {
  EVENT: "event",
  MESSAGE: "message",
  EARLIER: "earlier",
  OLDER: "older",
  PENDING: "pending",
  UNDELIVERED: "undelivered",
} as const;

type ThreadRow =
  | {
      readonly kind: typeof THREAD_ROW.EVENT;
      readonly key: string;
      readonly line: InboxThreadEventLine;
    }
  | {
      readonly kind: typeof THREAD_ROW.MESSAGE;
      readonly key: string;
      readonly message: InboxMessage;
    }
  | { readonly kind: typeof THREAD_ROW.EARLIER; readonly key: string }
  | { readonly kind: typeof THREAD_ROW.OLDER; readonly key: string }
  | {
      readonly kind: typeof THREAD_ROW.PENDING;
      readonly key: string;
      readonly reply: PendingInboxReply;
    }
  | {
      readonly kind: typeof THREAD_ROW.UNDELIVERED;
      readonly key: string;
      readonly reply: UndeliveredReply;
    };

const THREAD_ROW_ESTIMATE_PX = 96;

const DRAFT_ROW_KEY = "draft-reply";

/** What stands under a thread's first message where it carries no more than its newest run: a pointer to the agent's tab, or, under Instant surfaces, the row its older pages are read at. */
type ThreadEarlier = typeof THREAD_ROW.EARLIER | typeof THREAD_ROW.OLDER;

function threadRows(
  thread: readonly InboxMessage[],
  events: InboxThreadEventsAfter,
  pending: readonly PendingInboxReply[],
  undelivered: readonly UndeliveredReply[],
  earlier: ThreadEarlier | undefined,
): readonly ThreadRow[] {
  const notes = inboxCloseNotes(events);

  const eventsAt = (after: number): ThreadRow[] =>
    (events.get(after) ?? []).map((line) => ({
      kind: THREAD_ROW.EVENT,
      key: `${line.key}/${line.kind}`,
      line,
    }));

  const rows: ThreadRow[] = eventsAt(-1);

  for (const [at, message] of thread.entries()) {
    if (!notes.has(message.id)) rows.push({ kind: THREAD_ROW.MESSAGE, key: message.id, message });

    if (at === 0 && earlier !== undefined) rows.push({ kind: earlier, key: earlier });

    rows.push(...eventsAt(at));
  }

  for (const reply of undelivered) {
    rows.push({
      kind: THREAD_ROW.UNDELIVERED,
      key: `${THREAD_ROW.UNDELIVERED}/${reply.key}`,
      reply,
    });
  }

  for (const reply of pending) rows.push({ kind: THREAD_ROW.PENDING, key: reply.key, reply });

  return rows;
}

function ThreadEvent({
  itemId,
  line,
  by,
  now,
  images,
  place,
}: {
  itemId: string;
  line: InboxThreadEventLine;
  by: ItemAgent;
  now: number;
  images: InboxImageReads;
  place: VirtualRowPlace;
}): React.JSX.Element {
  if (line.kind === INBOX_THREAD_EVENT.RESOLVED) {
    return (
      <ResolvedComment
        closer={line.closer}
        noteId={line.note?.id}
        at={line.at}
        now={now}
        place={place}
      >
        {line.note === undefined ? undefined : (
          <MessageWords itemId={itemId} message={line.note} images={images} />
        )}
      </ResolvedComment>
    );
  }

  const agent = { author: commentAuthor(by.subject.tile), nameRef: <AgentName by={by} /> };

  if (line.kind === INBOX_THREAD_EVENT.WITHDRAWN) {
    return (
      <InboxComment
        place={place}
        kind={COMMENT.WITHDRAWN}
        {...agent}
        said={INBOX_EVENT_WORDS.WITHDREW}
        at={line.at}
        now={now}
      >
        <WithdrawnWhy reason={line.reason} />
      </InboxComment>
    );
  }

  const said =
    line.by === undefined
      ? INBOX_EVENT_WORDS.REPLACED
      : line.by.ask === undefined
        ? INBOX_EVENT_WORDS.REPLACED_BY_MESSAGE
        : INBOX_EVENT_WORDS.REPLACED_BY_QUESTION;

  return (
    <InboxComment
      place={place}
      kind={COMMENT.REPLACED}
      {...agent}
      said={said}
      at={line.at}
      now={now}
    />
  );
}

function AskMarker({ on }: { on: InboxItem["startedBy"] }): React.JSX.Element | null {
  return on === undefined ? null : <WaitingMarker on={on} />;
}

function AskBox({
  title,
  message,
  ask,
  thread,
  waitingOn,
}: {
  title: string;
  message: InboxMessage;
  ask: InboxReadAsk;
  thread: readonly InboxMessage[];
  waitingOn: InboxItem["startedBy"];
}): React.JSX.Element | null {
  if (!knownAsk(ask)) {
    return (
      <div className={INBOX_ASK_BOX} data-inbox-ask="newer">
        <Card look={CARD_LOOK.RAISED} padding={CARD_PADDING.FLUSH}>
          <CardHead>
            <Text tone={TEXT_TONE.MUTED}>{NEWER_APP_ASK}</Text>
            {ask.status === INBOX_ASK_STATUS.OPEN ? <Waiting on={waitingOn} /> : null}
          </CardHead>
        </Card>
      </div>
    );
  }

  if (ask.status === INBOX_ASK_STATUS.REPLACED || ask.status === INBOX_ASK_STATUS.WITHDRAWN) {
    return <HeldAsk ask={ask} title={title} />;
  }

  if (ask.status === INBOX_ASK_STATUS.OPEN) {
    return <AskMarker on={waitingOn} />;
  }

  const answered = ask.status === INBOX_ASK_STATUS.ANSWERED;

  if (answered && answerOf(thread, message.id)?.answers !== undefined) {
    return ask.type === INBOX_ASK.ANSWER && ask.fields === undefined ? <AnsweredMarker /> : null;
  }

  return (
    <div className={INBOX_ASK_BOX} data-inbox-ask={ask.status}>
      <Card look={CARD_LOOK.RAISED} padding={CARD_PADDING.FLUSH}>
        <CardHead>
          <span className={INBOX_ASK_KIND}>{askHeadWords(ask, undefined)}</span>
          <span className={INBOX_ASK_STANDING}>
            <CheckIcon aria-hidden="true" />
            {ANSWERED}
          </span>
        </CardHead>
      </Card>
    </div>
  );
}

function answeredAsk(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
): InboxReadAsk | undefined {
  return thread.find((message) => message.id === answers.ask)?.ask;
}

const NO_TEXT_LABELS: ReadonlySet<string> = new Set();

const ThreadMessage = memo(function ThreadMessage({
  itemId,
  title,
  threadAddressedTo,
  message,
  thread,
  by,
  now,
  images,
  waitingOn,
  place,
}: {
  itemId: string;
  title: string;
  threadAddressedTo: InboxItem["waitsOn"];
  message: InboxMessage;
  thread: readonly InboxMessage[];
  by: ItemAgent;
  now: number;
  images: InboxImageReads;
  waitingOn: InboxItem["startedBy"];
  place: VirtualRowPlace;
}): React.JSX.Element {
  const writer = useMessageWriter(message, by);
  const answers = message.answers;

  const addressedTo =
    message.addressedTo ??
    (message.ask?.status === INBOX_ASK_STATUS.OPEN ? threadAddressedTo : undefined);

  const answered = answers === undefined ? undefined : answeredAsk(thread, answers);

  return (
    <InboxComment
      place={place}
      kind={COMMENT.MESSAGE}
      messageId={message.id}
      author={writer.author}
      nameRef={writer.nameRef}
      at={message.createdAt}
      now={now}
      trailing={addressedTo === undefined ? undefined : <AddressedTo to={addressedTo} />}
    >
      {answers === undefined ? null : answered !== undefined && knownAsk(answered) ? (
        <AnsweredCard ask={answered} title={title} answers={answers} />
      ) : (
        <>
          <InboxStamp stamp={sentStamp(answers, answered)} />
          <AnswerValues values={answers.values ?? []} texts={NO_TEXT_LABELS} />
        </>
      )}
      <MessageWords itemId={itemId} message={message} images={images} />
      {message.ask === undefined ? null : (
        <AskBox
          title={title}
          message={message}
          ask={message.ask}
          thread={thread}
          waitingOn={waitingOn}
        />
      )}
    </InboxComment>
  );
});

const NO_LEAD: readonly MenuAction[][] = [];

export interface InboxPanePhone {
  readonly onShowPanel: (() => void) | undefined;
  readonly narrowedTask?: string | undefined;
}

function phonePathGroups(
  holder: InboxAnyHolder,
  by: ItemAgent,
  doors: InboxPaneDoors,
): MenuAction[][] {
  const { onOpenHolder } = doors;
  const task = holderTask(holder);

  const holderItem: MenuAction[] =
    task === undefined
      ? []
      : [
          {
            label: OPEN_TASK,
            detail: task.name,
            replayMasked: true,
            icon: tabLook({ kind: TAB_KIND.PLAN, name: task.name, status: task.status }).icon,
            onSelect: onOpenHolder,
            command: APP_COMMAND.OPEN_IN_TASK,
          },
        ];

  const agentItem: MenuAction = {
    label: OPEN_AGENT,
    detail: by.subject.name,
    replayMasked: true,
    icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
    onSelect: by.onOpen,
  };

  return [[...holderItem, agentItem]];
}

function phonePanelGroups(phone: InboxPanePhone): MenuAction[][] {
  return phone.onShowPanel === undefined
    ? []
    : [[{ label: "Show panel", icon: <SidePanelIcon />, onSelect: phone.onShowPanel }]];
}

function phonePath(holder: InboxAnyHolder, by: ItemAgent): string {
  const task = holderTask(holder);

  return task === undefined ? by.subject.name : `${task.name} › ${by.subject.name}`;
}

function PhoneSteps({ pager }: { pager: InboxPager | undefined }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <InboxPagerControls
        pager={{ count: undefined, onPrevious: pager?.onPrevious, onNext: pager?.onNext }}
      />
    </ReplayUnmask>
  );
}

const OPEN_TASK = "Open task";
const OPEN_AGENT = "Open agent";

const ITEM_THING = "Inbox item";

function InboxItemMenu({
  item,
  shown,
  onMark,
  onClose,
  onRemind,
  lead = NO_LEAD,
  trail = NO_LEAD,
  heading,
}: {
  item: InboxItem;
  shown: boolean;
  onMark: InboxPaneDoors["onMark"];
  onRemind?: InboxReminder | undefined;
  onClose: InboxResolver | undefined;
  lead?: readonly MenuAction[][];
  trail?: readonly MenuAction[][];
  heading?: React.ReactNode;
}): React.JSX.Element | null {
  const menu = useMenu(shown);
  useShortcutTarget(shown ? inboxItemSubject(item.id) : undefined, INBOX_ITEM_KEYS);

  const { groups: itemGroups } = useInboxItemActions(item, {
    onMark,
    onResolve: onClose,
    remind: onRemind === undefined ? undefined : { onRemind },
  });

  const groups = itemGroups(lead, lead === NO_LEAD ? trail : [...phoneFindGroups(), ...trail]);

  if (groups.length === 0) return null;

  return (
    <>
      <MoreButton thing={ITEM_THING} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={moreLabel(ITEM_THING)}
          menu={menu.drawn}
          heading={heading}
          groups={groups}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function Subject({
  item,
  heading,
  first,
  actions,
}: {
  item: InboxItem;
  heading: (element: HTMLElement | null) => void;
  first: boolean;
  actions?: React.ReactNode;
}): React.JSX.Element {
  const links = usePlainLinkNames();

  return (
    <header
      className="inbox-subject flex flex-col gap-tight-gap border-b border-border pb-block-gap"
      {...{ [REPLY_SCOPE]: "" }}
    >
      <div className="flex items-start gap-control-gap">
        <Text
          as={first ? TEXT_ELEMENT.H1 : TEXT_ELEMENT.H2}
          variant={TEXT_VARIANT.DIALOG}
          ref={heading}
          className="inbox-subject-title min-w-0 flex-1"
          data-inbox-title=""
        >
          {cardTitle(item.title, links)}
        </Text>
        {actions === undefined ? null : (
          <div className="flex flex-none items-center gap-control-gap">{actions}</div>
        )}
      </div>
    </header>
  );
}

function useHeadingAway(
  board: React.RefObject<HTMLElement | null>,
  heading: HTMLElement | null,
  itemId: string,
): boolean {
  const [away, setAway] = useState<{ readonly itemId: string; readonly away: boolean }>({
    itemId,
    away: false,
  });

  useEffect(() => {
    const scroller = board.current;

    if (scroller === null || heading === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }

    const seen = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);

        if (entry === undefined) return;
        const top = entry.rootBounds?.top ?? 0;
        setAway({
          itemId,
          away: !entry.isIntersecting && entry.boundingClientRect.bottom <= top,
        });
      },
      { root: scroller },
    );

    seen.observe(heading);

    return () => seen.disconnect();
  }, [board, heading, itemId]);

  return away.itemId === itemId && away.away;
}

export interface InboxPaneDoors {
  readonly tasks: TasksControl;
  readonly onOpenHolder: () => void;
  readonly taskCard: React.ReactNode;
  readonly onOpenAgent: (agentId: string) => void;
  readonly code: InboxCodeDoors;
  readonly onMark?: ((item: InboxItem, unread: boolean) => void) | undefined;
  readonly onRemind?: InboxReminder | undefined;
  readonly onClose?: InboxResolver | undefined;
  readonly keys?: boolean | undefined;
}

export interface NewThreadRefused {
  readonly words: string;
  readonly unheard: boolean;
}

export interface InboxNewThread {
  readonly onStart: (
    item: InboxItem,
    start: NewThreadStart,
  ) => Promise<NewThreadRefused | undefined>;
}

// Note that with Instant surfaces on in `instantIn`, the host draws the start at once at the thread's end as Sending, as a reply on its way is, until the service answers, across a relaunch too (`pendingRepliesOn`).
function startThread(
  offer: InboxNewThread,
  control: Pick<TaskInboxControl, "onUndeliveredStart">,
  item: InboxItem,
  start: NewThreadStart,
  instantIn: InstantStartIn | undefined,
): Promise<string | undefined> {
  return offer.onStart(item, { ...start, instantIn }).then((refused) => {
    if (refused === undefined) return undefined;
    control.onUndeliveredStart(item, start, refused.unheard ? UNHEARD_UNDELIVERED : refused.words);

    return refused.unheard ? undefined : refused.words;
  });
}

function answerNewThread(
  offer: InboxNewThread,
  control: Pick<TaskInboxControl, "onUndeliveredStart">,
  item: InboxItem,
  by: ItemAgent,
  instantIn: InstantStartIn | undefined,
): AnswerNewThread {
  const { name, tile } = by.subject;

  return {
    agent: (
      <InlineRef
        look={INLINE_REF_LOOK.PILL}
        fit={INLINE_REF_FIT.FLOW}
        glyph={<ActorGlyph actor={tile} />}
        label={name}
        card={<AgentCard subject={by.subject} models={by.models} />}
        onPress={by.onOpen}
      />
    ),
    instant: instantIn !== undefined,
    onStart: (start) => startThread(offer, control, item, start, instantIn),
  };
}

function Crumbs({
  holder,
  by,
  doors,
  agents,
  title,
  titleShown,
}: {
  holder: InboxAnyHolder;
  by: ItemAgent;
  doors: InboxPaneDoors;
  agents: AgentsControl;
  title: string;
  titleShown: boolean;
}): React.JSX.Element {
  const task = holderTask(holder);

  const path = (held: CrumbHeld | undefined, agent: CrumbHeld | undefined) => {
    const crumbs: Crumb[] = [
      task === undefined ? undefined : taskCrumb(task, doors, held),
      agentCrumb(by, titleShown, agent),
      { label: title, current: true, shown: titleShown },
    ].filter((crumb) => crumb !== undefined);

    return (
      <div className="inbox-crumbs flex min-w-0 flex-initial">
        <Breadcrumbs label="Path" crumbs={crumbs} />
      </div>
    );
  };

  const listed = by.subject.agent;
  const keys = doors.keys === true;
  const agentKeys = keys ? THREAD_AGENT_COPY_KEYS : NO_CRUMB_KEYS;

  const withAgent = (held: CrumbHeld | undefined) =>
    listed === undefined ? (
      path(held, undefined)
    ) : (
      <AgentCrumbMenu tasks={doors.tasks} agents={agents} agent={listed} keys={agentKeys}>
        {(agent) => path(held, agent)}
      </AgentCrumbMenu>
    );

  if (task === undefined) return withAgent(undefined);

  return (
    <TaskCrumbMenu tasks={doors.tasks} task={task} keys={keys ? THREAD_TASK_KEYS : NO_CRUMB_KEYS}>
      {withAgent}
    </TaskCrumbMenu>
  );
}

function taskCrumb(task: TaskSummary, doors: InboxPaneDoors, held?: CrumbHeld | undefined): Crumb {
  const { onOpenHolder } = doors;

  return {
    label: task.name,
    glyph: tabLook({ kind: TAB_KIND.PLAN, name: task.name, status: task.status }).icon,
    hint: task.name,
    card: doors.taskCard,
    onPress: () => onOpenHolder(),
    menu: held?.menu,
    editing: held?.editing,
  };
}

function agentCrumb(by: ItemAgent, fixed = false, held?: CrumbHeld | undefined): Crumb {
  const { name, agent } = by.subject;

  return {
    label: name,
    glyph: tabLook({ kind: TAB_KIND.AGENT, name, agent }).icon,
    hint: name,
    card: <AgentCard subject={by.subject} models={by.models} />,
    onPress: () => by.onOpen(),
    fixed,
    menu: held?.menu,
    editing: held?.editing,
  };
}

export function InboxPane({
  holder,
  item,
  control,
  agents,
  doors,
  hidden,
  onBack,
  pager,
  phone,
  newThread,
  within,
  actionsAt = INBOX_PANE_ACTIONS.BAR,
}: {
  holder: InboxAnyHolder;
  item: InboxItem;
  control: TaskInboxControl;
  agents: AgentsControl;
  doors: InboxPaneDoors;
  hidden: boolean;
  onBack: (() => void) | undefined;
  pager: InboxPager | undefined;
  phone?: InboxPanePhone | undefined;
  newThread?: InboxNewThread | undefined;
  within?: boolean | undefined;
  actionsAt?: InboxPaneActions | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const title = cardTitle(item.title, usePlainLinkNames());
  const askTitle = cardTitle(item.title);
  const board = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLElement>(null);

  const [quoteDoor, setQuoteDoor] = useState<{ readonly lay: (words: string) => void } | undefined>(
    undefined,
  );

  const onQuoteDoor = useCallback(
    (lay: ((words: string) => void) | undefined) =>
      setQuoteDoor(lay === undefined ? undefined : { lay }),
    [],
  );

  const run = useRef<VirtualRowsHandle>(null);
  const onQuoted = useCallback(() => run.current?.scrollToEnd(), []);
  const directory = useMemberDirectory();
  const readerId = directory.readerId ?? agents.me;
  const [heading, setHeading] = useState<HTMLElement | null>(null);
  const headingAway = useHeadingAway(board, heading, item.id);
  const phoneHead = phone !== undefined && onBack !== undefined;
  const docked = usePhoneRoom();
  const waitingOn = readersItem(item, readerId) ? undefined : inboxWaitsOn(item);
  const onOpenAgent = useSteadyDoor(() => doors.onOpenAgent(item.agentId));
  const { agents: listedAgents, archived, models, me, pullRequests } = agents;

  const by: ItemAgent = useMemo(
    () => ({
      subject: agentSubject(
        { agents: listedAgents, archived, models, me, pullRequests },
        item.agentId,
        NOTHING_HELD,
        false,
      ),
      models,
      onOpen: onOpenAgent,
    }),
    [listedAgents, archived, models, me, pullRequests, item.agentId, onOpenAgent],
  );

  const { images } = control;
  const open = item.status === INBOX_STATUS.OPEN;
  const draft = control.draftOf(item);
  const carried = item.thread ?? NO_MESSAGES;
  const workspaceId = holderWorkspaceId(holder);
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const older = useThreadOlder(item.id, workspaceId, carried);

  const thread = useMemo(
    () => inboxThreadWithOlder(carried, older.messages),
    [carried, older.messages],
  );

  const pending = pendingRepliesOn(control.pendingReplies, item);

  const undelivered = useMemo(
    () => undeliveredRepliesOn(control, item),
    [control.undelivered, control.pendingReplies, item],
  );

  const events = useMemo(() => inboxThreadEvents(item, thread), [item, thread]);

  // Note that under Instant surfaces the thread's older pages are read in place, so the pointer to the agent's tab stands only with it off.
  const earlier: ThreadEarlier | undefined = instant
    ? older.load !== undefined || older.failed
      ? THREAD_ROW.OLDER
      : undefined
    : carried.length >= INBOX_BOUNDS.MAX_MESSAGES_READ
      ? THREAD_ROW.EARLIER
      : undefined;

  const rows = useMemo(
    () => threadRows(thread, events, pending, undelivered, earlier),
    [thread, events, pending, undelivered, earlier],
  );

  const rowKeys = useMemo(
    () => [...rows.map((row) => row.key), ...(docked ? [] : [DRAFT_ROW_KEY])],
    [rows, docked],
  );

  const lines = useMemo(
    () =>
      rows
        .filter((row) => row.kind !== THREAD_ROW.PENDING && row.kind !== THREAD_ROW.UNDELIVERED)
        .map((row) => row.key),
    [rows],
  );

  const ownLast = rows.findLast(
    (row) =>
      row.kind === THREAD_ROW.PENDING ||
      row.kind === THREAD_ROW.UNDELIVERED ||
      (row.kind === THREAD_ROW.MESSAGE &&
        row.message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
        readerId !== undefined &&
        row.message.member?.userId === readerId),
  )?.key;

  const hearsNumbers = (event: KeyboardEvent) => {
    const shown = pane.current;
    const from = event.target;

    if (shown === null || shown.hidden) return false;

    return (
      from === document.body ||
      (from instanceof Node && shown.parentElement?.contains(from) === true)
    );
  };

  useOptionNumbers({
    box: pane,
    ask: open ? openAskOf(thread)?.ask : undefined,
    draft,
    onPicks: (picked) => control.onPicks(item, picked),
    hears: hearsNumbers,
  });

  const formText: FormTextDoors = {
    self: item.agentId,
    agent: by.subject.agent,
    skills: agents.readSkills,
    keywords: answerKeywords(holder, item),
    onEnter: () => sendFromPane(pane.current),
  };

  const instantIn =
    instant && workspaceId !== undefined
      ? { workspaceId, taskId: holderTask(holder)?.id ?? null }
      : undefined;

  const onDraft = (next: InboxDraft) => control.onPicks(item, next);
  const asking = openAskOf(thread);
  const openAsk = asking !== undefined && knownAsk(asking.ask) ? asking.ask : undefined;
  const wordsAlone = openAsk?.type === INBOX_ASK.ANSWER && openAsk.fields === undefined;

  const question =
    openAsk === undefined || wordsAlone ? undefined : (
      <DraftQuestion
        pane={pane}
        close={<QuestionResolve key={item.id} item={item} resolver={doors.onClose} />}
      >
        <AskControls
          ask={openAsk}
          title={askTitle}
          doors={{ draft, disabled: !open, text: formText, onDraft }}
          numbered
        />
      </DraftQuestion>
    );

  const retryOf = (reply: UndeliveredReply): (() => void) | undefined => {
    const { key, text, attachments } = reply;

    if (filesLost(reply)) return undefined;

    if (reply.startsThread !== true) return () => control.onRetryUndelivered(item, key);

    if (newThread === undefined) return undefined;

    return () => {
      control.onDropUndelivered(key);
      void startThread(newThread, control, item, { text, attachments, clientKey: key }, instantIn);
    };
  };

  const answerBox = (
    <InboxAnswerBox
      item={item}
      readerId={readerId}
      control={control}
      agent={by.subject.agent}
      agents={agents}
      thread={thread}
      controls={question}
      skills={agents.readSkills}
      keywords={answerKeywords(holder, item)}
      replyScope={board}
      onQuoteDoor={onQuoteDoor}
      onQuoted={onQuoted}
      onUnarchiveAgent={() => agents.onArchive(item.agentId, false)}
      newThread={
        newThread === undefined
          ? undefined
          : answerNewThread(newThread, control, item, by, instantIn)
      }
    />
  );

  const draftReply = (place: VirtualRowPlace) => (
    <DraftReply readerId={readerId} place={place}>
      {answerBox}
    </DraftReply>
  );

  const itemActions = (
    <>
      {pager === undefined ||
      (pager.onPrevious === undefined && pager.onNext === undefined) ? null : (
        <ReplayUnmask>
          <InboxPagerControls pager={pager} />
        </ReplayUnmask>
      )}
      <InboxItemMenu
        key={item.id}
        item={item}
        shown={!hidden}
        onMark={doors.onMark}
        onRemind={doors.onRemind}
        onClose={doors.onClose}
      />
    </>
  );

  const atSubject = actionsAt === INBOX_PANE_ACTIONS.SUBJECT && !phoneHead;
  const barless = atSubject && onBack === undefined;

  return (
    <section ref={pane} className={INBOX_VIEW_ITEMS} aria-label={title} hidden={hidden}>
      {barless ? null : phoneHead ? (
        <PhoneHead
          place="inbox-item"
          corners={TOOLBAR_CORNERS.FIT}
          start={
            <BackButton
              label={phone.narrowedTask === undefined ? "Inbox" : `${phone.narrowedTask} · Inbox`}
              place={INBOX_PLACE}
              onBack={onBack}
            />
          }
          title={title}
          end={
            <>
              <PhoneSteps pager={pager} />
              <InboxItemMenu
                key={item.id}
                item={item}
                shown={!hidden}
                onMark={doors.onMark}
                onRemind={doors.onRemind}
                onClose={doors.onClose}
                lead={phonePathGroups(holder, by, doors)}
                trail={phonePanelGroups(phone)}
                heading={<ReplayMask>{phonePath(holder, by)}</ReplayMask>}
              />
            </>
          }
        />
      ) : (
        <Toolbar
          place="inbox-item"
          start={
            within === true && onBack === undefined ? TOOLBAR_INSET.PAGE : TOOLBAR_INSET.COLUMN
          }
          wrapHeading
          lead={
            onBack === undefined ? undefined : (
              <ReplayUnmask>
                <BackButton label="Inbox" place={INBOX_PLACE} onBack={onBack} />
              </ReplayUnmask>
            )
          }
          title={
            within === true ? undefined : (
              <Crumbs
                holder={holder}
                by={by}
                doors={doors}
                agents={agents}
                title={title}
                titleShown={headingAway}
              />
            )
          }
          pickUp={within === true ? { name: title, shown: headingAway } : undefined}
          actions={atSubject ? undefined : itemActions}
        />
      )}
      <Fill className="desktop-inbox">
        <ItemWords itemId={item.id} workspaceId={workspaceId} images={images} code={doors.code}>
          <Conversation list={board} onNearTop={older.load}>
            <ConversationContent className={`inbox-board ${LOG_OVER_COMPOSER_CLASS}`}>
              <Subject
                item={item}
                heading={setHeading}
                first={phoneHead}
                actions={atSubject ? itemActions : undefined}
              />
              <ReplyDoorProvider value={quoteDoor?.lay}>
                <ConversationRows
                  key={item.id}
                  keys={rowKeys}
                  estimate={THREAD_ROW_ESTIMATE_PX}
                  gap={0}
                  overscan={rowKeys.length}
                  listItems
                  className={INBOX_THREAD}
                  aria-label="Messages"
                  handle={run}
                  ownLast={ownLast}
                  lines={lines}
                >
                  {(at, place) => {
                    const row = rows[at];

                    switch (row?.kind) {
                      case THREAD_ROW.EVENT:
                        return (
                          <ThreadEvent
                            itemId={item.id}
                            line={row.line}
                            by={by}
                            now={now}
                            images={images}
                            place={place}
                          />
                        );
                      case THREAD_ROW.MESSAGE:
                        return (
                          <ThreadMessage
                            itemId={item.id}
                            title={askTitle}
                            threadAddressedTo={inboxAddressedTo(item)}
                            message={row.message}
                            thread={thread}
                            by={by}
                            now={now}
                            images={images}
                            waitingOn={waitingOn}
                            place={place}
                          />
                        );
                      case THREAD_ROW.EARLIER:
                        return <EarlierMessages by={by} place={place} />;
                      case THREAD_ROW.OLDER:
                        return <ThreadOlderRow older={older} place={place} />;
                      case THREAD_ROW.UNDELIVERED: {
                        const { key } = row.reply;

                        return (
                          <UndeliveredReplyRow
                            itemId={item.id}
                            readerId={readerId}
                            reply={row.reply}
                            title={askTitle}
                            thread={thread}
                            now={now}
                            place={place}
                            doors={{
                              onRetry: retryOf(row.reply),
                              onEdit: () => control.onEditUndelivered(item, key),
                              onDelete: () => control.onDropUndelivered(key),
                            }}
                          />
                        );
                      }

                      case THREAD_ROW.PENDING:
                        return (
                          <PendingReply
                            readerId={readerId}
                            reply={row.reply}
                            now={now}
                            place={place}
                          />
                        );
                      default:
                        return at === rows.length ? draftReply(place) : null;
                    }
                  }}
                </ConversationRows>
              </ReplyDoorProvider>
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>
          {docked ? <div className="inbox-answer-dock flex-none">{answerBox}</div> : null}
        </ItemWords>
      </Fill>
    </section>
  );
}
