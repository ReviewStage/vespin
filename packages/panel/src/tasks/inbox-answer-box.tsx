import { AGENT_KIND, type AgentSummary } from "@repo/features/agent-wire";
import { INBOX_BOX_WORDS, type InboxMissing, missingWords } from "@repo/features/inbox-ask-words";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { type InboxDraft, inboxMissing, inboxThreadSend } from "@repo/features/inbox-draft";
import {
  acknowledgedOnOpen,
  awaitsNod,
  holderRepository,
  type InboxAnyHolder,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_BOUNDS, type InboxItem, type InboxMessage } from "@repo/features/inbox-wire";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { QUOTE_PLACE } from "@repo/features/message-preview-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type ComposerNote, STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { Equal } from "effect";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useDraftWords } from "../composer-drafts.js";
import { useConnected } from "../connection.js";
import { failureShown } from "../failure-report.js";
import { useToast } from "../toast.js";
import { type AgentBox, threadReplyBox, useAgentBox } from "./agent-box.js";
import { AgentComposer } from "./agent-composer.js";
import type { AgentUsageRead } from "./agent-context.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";
import { ArchivedDock, useSharedUnarchive } from "./archived-dock.js";
import { useWordsOf } from "./box-words.js";
import { useDeckSent } from "./deck-sent.js";
import { dictationKeywords } from "./dictation-keywords.js";
import { useInboxAcknowledger } from "./inbox-acknowledge.js";
import { focusMissing } from "./inbox-ask-controls.js";
import { inboxNoteWords } from "./inbox-model.js";
import { useLinkedSendAsk } from "./linked-send-ask.js";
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
  readers: boolean,
): SendFacts {
  const nod = nodAwaited && emptyBox(draft);
  const sendable = nod || inboxThreadSend(thread, draft, readers, true) !== undefined;

  return { nod, sendable, missing: nod ? undefined : inboxMissing(thread, draft, readers, true) };
}

function sameSendFacts(one: SendFacts, other: SendFacts): boolean {
  return (
    one.nod === other.nod &&
    one.sendable === other.sendable &&
    Equal.equals(one.missing, other.missing)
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
  takesFocus?: boolean | undefined;
  read?: AgentUsageRead | undefined;
  onQuoteDoor?: ((door: ((words: string) => void) | undefined) => void) | undefined;
  onQuoted?: (() => void) | undefined;
  onUnarchiveAgent: () => Promise<ActionResult>;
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
  takesFocus = false,
  read,
  onQuoteDoor,
  onQuoted,
  onUnarchiveAgent,
}: Omit<AnswerBoxProps, "agents"> & { agentBox: AgentBox }): React.JSX.Element {
  const connected = useConnected();
  const toast = useToast();
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const deckSent = useDeckSent();
  const typed = useDraftWords(control.placeOf(item));
  const beside = control.draftOf(item);
  const asks = controls !== undefined;
  const sending = control.sending.has(item.id);
  const acknowledgeHeld = useInboxAcknowledger();
  const row = inboxRowOf(item);
  const nodded = acknowledgedOnOpen(row, readerId) && !control.failed;

  const { nod, sendable, missing } = useWordsOf(
    typed,
    (note) =>
      sendFacts(
        { ...beside, note },
        thread,
        awaitsNod(row) && !nodded,
        readersItem(item, readerId),
      ),
    sameSendFacts,
  );

  const [wanting, setWanting] = useState(false);

  if (wanting && missing === undefined) setWanting(false);
  const box = useRef<HTMLDivElement>(null);

  const refuse = (lacks: InboxMissing) => {
    setWanting(true);
    focusMissing(box.current, lacks);
  };

  const placeholder = asks ? INBOX_BOX_WORDS.NOTE_PLACEHOLDER : CHAT_THREAD_WORDS.BOX;

  const kept = control.notes.get(item.id);
  const noted = kept === undefined ? undefined : inboxNoteWords(kept, agent, connected);
  const archived = agent?.archivedAt !== undefined;

  const unarchive = () =>
    onUnarchiveAgent().then((result) => {
      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) {
        if (kept !== undefined) control.onDropNote(item.id, kept);

        return true;
      }

      toast({
        words: result.reason,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.AGENT_ARCHIVE,
          cause: result,
          about: { inboxItemId: item.id, agentId: item.agentId },
        },
      });

      return false;
    });

  const shared = useSharedUnarchive(archived ? unarchive : undefined);

  const unarchived = (then: () => void) => {
    if (!archived) return then();
    shared.unarchiveThen(then);
  };

  const words = noted ?? refusal;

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
        };

  const linked = useLinkedSendAsk(
    {
      kind: QUOTE_PLACE.THREAD,
      agentId: item.agentId,
      messageIds: new Set((item.thread ?? []).map((each) => each.id)),
    },
    agent,
  );

  const sendMessage = (draft: InboxDraft, showLinked?: true) => {
    setRefusal(undefined);
    control.onMessage(item, draft, deckSent?.(item.id), showLinked);
  };

  const message = () => {
    const asked = control.draftOf(item);

    if (!linked.linkAsk.needed(asked.note)) {
      sendMessage(asked);

      return;
    }

    void linked.linkAsk.ask(asked.note).then((shown) => {
      if (shown === undefined || control.draftOf(item).note !== asked.note) return;
      sendMessage(asked, shown ? true : undefined);
    });
  };

  const acknowledge = () => {
    setRefusal(undefined);
    control.onAcknowledge(item, acknowledgeHeld);
  };

  const composer: AgentComposerControl = {
    held: { words: typed, attachments: beside.attachments },
    updateHeld: (next) => control.onHeld(item, next),
    sending: sending || shared.unarchiving,
    note: undefined,
    closed: undefined,
    send: () => {
      if (nod) acknowledge();
      else if (missing !== undefined) refuse(missing);
      else unarchived(message);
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

  return (
    <div ref={box}>
      <AgentComposer
        {...agentBox}
        stoppable={false}
        onClear={undefined}
        composer={composer}
        usage={read?.usage}
        payer={read?.payer}
        payerSubscriptionId={read?.payerSubscriptionId}
        context={read?.context}
        brief={agent?.brief}
        onStop={neverStops}
        followsUp
        pooledAs={item.id}
        takesWhileSending
        keywords={keywords}
        skills={skills}
        replyDoor={replyDoor}
        wording={{
          placeholder,
          label: placeholder,
          send: nod
            ? INBOX_BOX_WORDS.GOT_IT
            : archived
              ? ARCHIVED_AGENT_WORDS.SEND
              : INBOX_BOX_WORDS.SEND,
        }}
        maxLength={INBOX_BOUNDS.MAX_MESSAGE_CHARS}
        takesFocus={takesFocus}
        over={archived ? <ArchivedDock shared={shared} /> : undefined}
        answer={{
          question: asks ? controls : undefined,
          sendable,
          inWords: nod,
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
      {linked.dialog}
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
