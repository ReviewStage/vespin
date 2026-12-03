import { AGENT_KIND, type AgentAttachment, type AgentSummary } from "@repo/features/agent-wire";
import { dictationKeywords } from "@repo/features/dictation-keywords";
import { INBOX_BOX_WORDS, type InboxMissing, missingWords } from "@repo/features/inbox-ask-words";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { type InboxDraft, inboxMissing, inboxThreadSend } from "@repo/features/inbox-draft";
import {
  acknowledgedOnOpen,
  awaitsNod,
  holderRepository,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import { INBOX_BOUNDS, type InboxItem, type InboxMessage } from "@repo/features/inbox-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { Checkbox, type ComposerNote, STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { Equal } from "effect";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useDraftWords } from "../composer-drafts.js";
import { useConnected } from "../connection.js";
import { failureShown } from "../failure-report.js";
import { useToast } from "../toast.js";
import { type AgentBox, threadReplyBox, useAgentBox } from "./agent-box.js";
import { AgentComposer } from "./agent-composer.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";
import { ARCHIVED_DOCK_WORDS, ARCHIVED_LOOK, ArchivedDock, archivedLook } from "./archived-dock.js";
import { useWordsOf } from "./box-words.js";
import { useInboxAcknowledger } from "./inbox-acknowledge.js";
import { focusMissing } from "./inbox-ask-controls.js";
import { inboxNoteReading } from "./inbox-model.js";
import { ReplyToSelection } from "./reply-to-selection.js";
import type { SkillSource } from "./skill-picker.js";
import type { AgentComposerControl } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import type { TaskInboxControl } from "./use-task-inbox.js";

function emptyBox(draft: InboxDraft): boolean {
  return draft.note.trim() === "" && draft.attachments.length === 0;
}

interface SendFacts {
  readonly nod: boolean;
  readonly sendable: boolean;
  readonly missing: InboxMissing | undefined;
}

function sendFacts(
  draft: InboxDraft,
  thread: readonly InboxMessage[],
  nodAwaited: boolean,
  starts: boolean,
): SendFacts {
  const nod = nodAwaited && emptyBox(draft) && !starts;

  const sendable = starts
    ? !emptyBox(draft) && draft.note.trim().length <= INBOX_BOUNDS.MAX_MESSAGE_CHARS
    : nod || inboxThreadSend(thread, draft) !== undefined;

  return { nod, sendable, missing: starts || nod ? undefined : inboxMissing(thread, draft) };
}

function sameSendFacts(one: SendFacts, other: SendFacts): boolean {
  return (
    one.nod === other.nod &&
    one.sendable === other.sendable &&
    Equal.equals(one.missing, other.missing)
  );
}

function NewThreadChoice({
  offer,
  checked,
  held,
  onChange,
}: {
  offer: AnswerNewThread;
  checked: boolean;
  held: boolean;
  onChange: (checked: boolean) => void;
}): React.JSX.Element {
  return (
    <div className="inbox-new-thread flex min-w-0 pt-ui-8 pl-ui-4 text-muted-foreground">
      <Checkbox checked={checked} disabled={held} onChange={onChange}>
        {INBOX_BOX_WORDS.SEND_AS_NEW} {offer.agent}
      </Checkbox>
    </div>
  );
}

function neverStops(): Promise<boolean> {
  return Promise.resolve(false);
}

function noRetry(): void {}

interface AnswerBoxProps {
  item: InboxItem;
  readerId: string | undefined;
  control: TaskInboxControl;
  agent: AgentSummary | undefined;
  agents: AgentsControl;
  thread: readonly InboxMessage[];
  controls: React.ReactNode;
  skills: SkillSource | undefined;
  keywords: readonly string[];
  replyScope: RefObject<HTMLElement | null>;
  onQuoteDoor?: ((door: ((words: string) => void) | undefined) => void) | undefined;
  onQuoted?: (() => void) | undefined;
  onUnarchiveAgent: () => Promise<ActionResult>;
  newThread?: AnswerNewThread | undefined;
  threadReply?: boolean | undefined;
}

/** Where a start drawn at once stands: its item's workspace, and the task whose Inbox it is started in, none for the account's own. */
export interface InstantStartIn {
  readonly workspaceId: string;
  readonly taskId: string | null;
}

export interface NewThreadStart {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly clientKey: string;
  /** Where the item it is started from stands, where its workspace is known, so the host draws it beside that item while it goes and keeps it across a relaunch: the workspace, and the task whose Inbox holds it. */
  readonly instantIn?: InstantStartIn | undefined;
}

export interface AnswerNewThread {
  readonly agent: ReactNode;
  /** Whether the start stands at once as Sending on the thread, so the box takes the next words while it goes (`NewThreadStart.instantIn`). */
  readonly instant: boolean;
  readonly onStart: (start: NewThreadStart) => Promise<string | undefined>;
}

function AnswerCard({
  item,
  readerId,
  control,
  agent,
  agentBox,
  thread,
  controls,
  skills,
  keywords,
  replyScope,
  onQuoteDoor,
  onQuoted,
  onUnarchiveAgent,
  newThread,
  threadReply,
}: Omit<AnswerBoxProps, "agents"> & { agentBox: AgentBox }): React.JSX.Element {
  const connected = useConnected();
  const toast = useToast();
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const typed = useDraftWords(control.placeOf(item));
  const beside = control.draftOf(item);
  const [asNew, setAsNew] = useState(false);
  const [starting, setStarting] = useState(false);
  const starts = newThread !== undefined && asNew;
  const asks = controls !== undefined && !starts;
  const sending = control.sending.has(item.id) || starting;
  const acknowledgeHeld = useInboxAcknowledger();
  const row = inboxRowOf(item);
  const nodded = acknowledgedOnOpen(row, readerId) && !control.failed;

  const { nod, sendable, missing } = useWordsOf(
    typed,
    (note) => sendFacts({ ...beside, note }, thread, awaitsNod(row) && !nodded, starts),
    sameSendFacts,
  );

  const [wanting, setWanting] = useState(false);

  if (wanting && missing === undefined) setWanting(false);
  const box = useRef<HTMLDivElement>(null);

  const refuse = (lacks: InboxMissing) => {
    setWanting(true);
    focusMissing(box.current, lacks);
  };

  const look = archivedLook();
  const docked = agent?.archivedAt !== undefined && look !== ARCHIVED_LOOK.NOW;
  const held = docked && look === ARCHIVED_LOOK.HELD;

  const placeholder = held
    ? ARCHIVED_DOCK_WORDS.HELD_PLACEHOLDER
    : starts
      ? INBOX_BOX_WORDS.NEW_THREAD_PLACEHOLDER
      : asks
        ? INBOX_BOX_WORDS.NOTE_PLACEHOLDER
        : INBOX_BOX_WORDS.REPLY_PLACEHOLDER;

  const kept = control.notes.get(item.id);
  const noted = kept === undefined ? undefined : inboxNoteReading(kept, agent, connected);

  const unarchive = () =>
    void onUnarchiveAgent().then((result) => {
      if (result.status !== ACTION_RESULT_STATUS.ACCEPTED) {
        toast({
          replayUnmasked: true,
          words: result.reason,
          tone: STATUS_TONE.DANGER,
          failure: {
            surface: FAILURE_SURFACE.AGENT_ARCHIVE,
            cause: result,
            about: { inboxItemId: item.id, agentId: item.agentId },
          },
        });
      } else if (kept !== undefined) control.onDropNote(item.id, kept);
    });

  const words = (docked ? undefined : noted?.words) ?? refusal;

  const note: ComposerNote | undefined =
    words === undefined
      ? undefined
      : {
          words,
          failure: failureShown({
            surface: FAILURE_SURFACE.INBOX_ANSWER,
            cause: FAILURE_CONDITION.REFUSED,
            about: { inboxItemId: item.id },
            refused: true,
          }),
          remedy:
            noted?.unarchive === true
              ? { label: ARCHIVED_AGENT_WORDS.UNARCHIVE, onClick: unarchive }
              : undefined,
        };

  const message = () => {
    setRefusal(undefined);
    control.onMessage(item, control.draftOf(item));
  };

  const acknowledge = () => {
    setRefusal(undefined);
    control.onAcknowledge(item, acknowledgeHeld);
  };

  const start = (offer: AnswerNewThread) => {
    const draft = control.draftOf(item);
    const text = draft.note.trim();
    const { attachments } = draft;
    setRefusal(undefined);
    control.onDraft(item, { ...draft, note: "", attachments: [] });

    if (offer.instant) setAsNew(false);
    else setStarting(true);
    void offer.onStart({ text, attachments, clientKey: crypto.randomUUID() }).then((refused) => {
      setStarting(false);

      // Note that an instant start let go of Send as new as it went, so a choice made since stands.
      if (!offer.instant) setAsNew(false);

      if (refused !== undefined) setRefusal(refused);
    });
  };

  const composer: AgentComposerControl = {
    held: { words: typed, attachments: beside.attachments },
    updateHeld: (next) => control.onHeld(item, next),
    sending,
    note: undefined,
    closed: undefined,
    send: () => {
      if (docked && look === ARCHIVED_LOOK.SEND_UNARCHIVES) {
        void onUnarchiveAgent().then((result) => {
          if (result.status === ACTION_RESULT_STATUS.ACCEPTED) message();
        });
        return;
      }

      if (starts) start(newThread);
      else if (nod) acknowledge();
      else if (missing !== undefined) refuse(missing);
      else message();
    },
    retry: noRetry,
    sent: [],
  };

  const replyDoor = useRef<((words: string) => void) | undefined>(undefined);
  const quotes = !sending;
  const quoted = useRef(onQuoted);
  quoted.current = onQuoted;

  const layQuote = useCallback((quote: string) => {
    replyDoor.current?.(quote);
    quoted.current?.();
  }, []);

  useEffect(() => {
    if (onQuoteDoor === undefined || !quotes) return undefined;
    onQuoteDoor(layQuote);

    return () => onQuoteDoor(undefined);
  }, [onQuoteDoor, quotes, layQuote]);

  const dock = docked ? (
    <ArchivedDock flush look={look} onUnarchive={() => onUnarchiveAgent().then(() => undefined)} />
  ) : null;

  if (docked && look === ARCHIVED_LOOK.REPLACES) return <div ref={box}>{dock}</div>;

  return (
    <div ref={box}>
      {dock}
      <AgentComposer
        {...agentBox}
        stoppable={false}
        onClear={undefined}
        composer={composer}
        usage={undefined}
        onStop={neverStops}
        followsUp
        keywords={keywords}
        skills={skills}
        replyDoor={replyDoor}
        wording={{
          placeholder,
          label: placeholder,
          send: docked
            ? look === ARCHIVED_LOOK.SEND_UNARCHIVES
              ? ARCHIVED_DOCK_WORDS.SEND
              : ARCHIVED_DOCK_WORDS.UNARCHIVE
            : nod
              ? INBOX_BOX_WORDS.GOT_IT
              : starts
                ? INBOX_BOX_WORDS.START_THREAD
                : INBOX_BOX_WORDS.SEND,
        }}
        maxLength={INBOX_BOUNDS.MAX_MESSAGE_CHARS}
        takesFocus={false}
        onUnarchive={
          !docked &&
          threadReply === true &&
          agent?.archivedAt !== undefined &&
          noted?.unarchive !== true
            ? unarchive
            : undefined
        }
        answer={{
          question: asks ? controls : undefined,
          under:
            newThread === undefined ? undefined : (
              <NewThreadChoice
                offer={newThread}
                checked={asNew}
                held={sending}
                onChange={setAsNew}
              />
            ),
          sendable: sendable && !held,
          inWords: nod || starts,
          refuses:
            missing === undefined
              ? undefined
              : {
                  onRefused: () => refuse(missing),
                  words: wanting ? missingWords(missing) : undefined,
                },
          note,
        }}
      />
      {quotes ? <ReplyToSelection scope={replyScope} onReply={layQuote} /> : null}
    </div>
  );
}

export function answerKeywords(holder: InboxAnyHolder, item: InboxItem): readonly string[] {
  const repository = holderRepository(holder);
  const body = (item.thread ?? []).map((message) => message.text).join("\n");

  return dictationKeywords({ repository, title: item.title, body });
}

export function InboxAnswerBox(props: AnswerBoxProps): React.JSX.Element {
  return <ItemAnswerBox key={props.item.id} {...props} />;
}

function ItemAnswerBox({ agents, ...props }: AnswerBoxProps): React.JSX.Element {
  const agentBox = useAgentBox({ agentId: props.item.agentId, agent: props.agent, agents });

  return (
    <AnswerCard
      {...props}
      agentBox={props.agent?.kind === AGENT_KIND.MANAGER ? threadReplyBox(agentBox) : agentBox}
    />
  );
}
