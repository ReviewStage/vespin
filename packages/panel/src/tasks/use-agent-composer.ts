import { goalRefusalWords } from "@repo/features/agent-goal-model";
import { newerTurn } from "@repo/features/agent-status";
import {
  AGENT_CALL_FAILURE,
  type AgentMessageParams,
  type SendingMessage,
} from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  type AgentAttachment,
  type AgentPayer,
  type AgentRuntime,
  type AgentTranscriptMessage,
  type AgentTurn,
  agentAttachmentsSchema,
  agentAttachmentTypeOf,
  hasWordsOrFiles,
  type MessageComment,
} from "@repo/features/agent-wire";
import { FAILURE_REASON, type Failure, remedyLabel } from "@repo/features/failure-remedy";
import { letRefusedLineGo } from "@repo/features/refused-line-unsend";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { DraftSuggestion, SuggestionSendResult } from "@repo/features/suggestion-model";
import { STATUS_TONE } from "@repo/ui";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentActAnswer } from "../act.js";
import {
  DRAFT_PLACE,
  type Draft,
  type DraftPlace,
  EMPTY_DRAFT,
  useDraftBeside,
  useDraftWords,
} from "../composer-drafts.js";
import { keepPictureRead, pictureNow } from "../picture-query.js";
import { STEADY_DOORS, useSteadyDoors } from "../steady-door.js";
import { useToast } from "../toast.js";
import {
  closesComposer,
  messageFailureNote,
  SENT_LINE_STATE,
  type SentLine,
} from "./agent-model.js";
import type { BoxWords } from "./box-words.js";
import { sameNotes, sameSet, useKept } from "./kept-draws.js";
import { type BoxHeld, type HeldUpdate, heldUpdateOver, putBackRefused } from "./refused-send.js";

/**
 * use-agent-composer.ts -- the message box under an agent's transcript as one control: the words being written, and the lines the member sent, drawn from the one record of their messages on their way the host holds.
 *
 * A send takes the words out of the box and hands them to the host, which
 * draws them at once in the transcript as the member's own line, under the
 * id the service writes its row under (`sentLineId`), so the row lands in
 * its place, and lets the line go as it lands (`@repo/host`'s
 * `agent-queue-writes.ts`); the box takes the next message straight away.
 * The host sends a line, a change of the queue, and a rewind one at a time,
 * in the order they were asked, which is the order the service's lock takes
 * them in, so nothing here orders them. Where the service holds a line in the
 * queue while the agent's first launch boots, the host draws it there in the
 * same draw it leaves the transcript, so it never stands in both nor in
 * neither. Every window draws the same record: this one's, another's, and the
 * iPhone's. The agent's status is the task list's, which carries the turn a
 * message opens as it lands, so a message to an agent that had finished turns
 * its status back and starts the transcript reading again.
 *
 * A message the service refused stays where it went, as a chat app keeps
 * one, and never comes back into the box, which holds only words not yet
 * sent: the host keeps it in the record, marked with why, so every window
 * and every tab opened again draws it, and its rows and tabs wear the failed
 * mark meanwhile (`failed-lines.ts`). Its line offers Retry, which sends it
 * again under the same key, so a send whose answer was lost reaches the
 * agent once, as the newest line; Edit, which takes its words and files back
 * into the box ahead of what the box holds; and Delete, whose letting go the
 * host refuses is logged and lays its words and files back in the box, as
 * the iOS app's does (`@repo/features/refused-line-unsend`). A refusal that
 * something elsewhere mends, a token to update or the task to move to the
 * workspace that reaches its repository, is also said under the box with that
 * remedy and Retry (`repository-remedy.tsx`). A refusal for good, the agent's
 * session ended, holds the box, disabled, with its reason under it, every
 * line refused drawn as not delivered, and the words the box held kept for
 * Continue (`unsent`). A refusal that lands while the tab is not on screen is
 * said in a toast too, in the window that sent it.
 *
 * The words and the files not yet sent are the agent's draft, kept apart from
 * the tab (`../composer-drafts.ts`), so they wait while another tab or task is
 * open and come back as the tab does.
 *
 * Edit opens one of the member's lines for writing again where it stands
 * (`rewind-action.tsx`), leaving the box as it is, and its send takes the
 * agent back to just before that line first, which the host does as it sends
 * it, so the words go in its place. Revert takes the agent back to just
 * before a line without sending. Either hides the messages the rewind drops
 * at once, until the transcript reads back without them; an edit refused
 * stands where it went, its Retry rewinding again only where the rewind did
 * not go, and a revert refused says why under the box, its Retry asking
 * again. A line still on its way is no place to rewind to (`going`), because
 * the service may still withdraw its row.
 */

/** A message as the box sends it: the request the service takes, and what the host draws it by while it goes. */
type OutgoingMessage = Omit<AgentMessageParams, "agentId">;

/** How one message is sent to an agent, answered as the view hears it; it fails where the host never heard it, so it drew nothing. */
export type MessageSender = (agentId: string, message: OutgoingMessage) => Promise<AgentActAnswer>;

/** How the agent is taken back to just before one of the developer's lines, by its message id, answered as the view hears it. */
export type MessageRewinder = (
  agentId: string,
  messageId: string,
  restoreFiles?: boolean,
) => Promise<AgentActAnswer>;

/** How a refused message is let go, by the id its line is drawn under. */
export type MessageUnsender = (agentId: string, lineId: string) => Promise<void>;

/** Why a message did not go, with the answer that said so, which the shown failure reports in its place. */
export type ComposerNote = Failure & { readonly cause?: unknown };

/** The words and files of a line the host never heard, handed back to the box they came from. */
export interface UnheardWords {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
}

/** The words and files a composer holds, as `AgentComposerControl.held` hands them. */
export interface ComposerHeld {
  readonly words: BoxWords;
  readonly attachments: readonly AgentAttachment[];
}

/** Everything the composer draws and presses. */
export interface AgentComposerControl {
  /**
   * The words in the box and the files that go with them, in the order
   * attached, as the box's draft keeps them: the words as their source where
   * the owner keeps them in the drafts, so a word typed draws only what reads
   * them (`./box-words.ts`), or as the string an owner keeping them itself
   * draws the box with.
   */
  held: ComposerHeld;
  /**
   * Moves the box's words and files on together from what its draft holds as
   * the change lands (`refused-send.ts`). Every change the box makes goes
   * through it, typed, attached, queued, or put back, so no box writes its
   * words its own way.
   */
  updateHeld: HeldUpdate;
  /** Whether a send holds the box until it answers, during which the box takes nothing: New task's, whose send opens the task; an agent's box never holds. */
  sending: boolean;
  /** Why the last Revert did not go, or the newest message refused where what mends it is elsewhere, said under the box beside that remedy and Retry; nothing while neither waits. Every message refused says so on its own line too. */
  note: ComposerNote | undefined;
  /** Why the agent takes no message any more, in the host's words; nothing while it does. */
  closed: string | undefined;
  /** Sends the words in the box, trimmed, and its files under a fresh key; nothing on an empty box or a closed agent. */
  send: () => void;
  /** Asks the Revert that did not go again, or sends the message whose remedy the note offers again under its key. */
  retry: () => void;
  /** The message the note's remedy is for, as it was sent; none where the note is of no message. */
  notedLine?: SentLine | undefined;
  /** The member's lines the transcript has not read back yet, on their way or refused, in order. */
  sent: readonly SentLine[];
}

const NOTHING_ASKING: ReadonlySet<string> = new Set();

/** No files, as a closed box holds. */
const NO_FILES: readonly AgentAttachment[] = [];

interface Held {
  agentId: string;
  /** The developer's line open for writing again where it stands, by its message id; none while none is. */
  editing: string | undefined;
  /** The line a revert under way takes the agent back to just before, by its message id; none while none is out. */
  reverting: string | undefined;
  /** When the newest edit or revert was pressed, in epoch milliseconds, which the working line counts from while it goes; none before one was. */
  rewoundAt: number | undefined;
  /** The messages a rewind under way or just done drops, by their ids, hidden until the transcript reads back without them. */
  cut: ReadonlySet<string> | undefined;
  /** The Revert that did not go, which the note under the box is of and its Retry asks again, the files back too where it asked them. */
  revertFailed:
    | { readonly messageId: string; readonly restoreFiles: boolean; readonly note: ComposerNote }
    | undefined;
  /** The newest turn a send's answer named, the one its line awaits; none before a send answered. */
  turn: AgentTurn | undefined;
  /** The sends this tab made whose calls have not answered, by their keys, which hold the working line after their rows land and until their answers name the turn. */
  asking: ReadonlySet<string>;
}

/** A tab's composer as it opens on an agent: nothing of its own; what it sent stands in the host's record. */
function fresh(agentId: string): Held {
  return {
    agentId,
    editing: undefined,
    reverting: undefined,
    rewoundAt: undefined,
    cut: undefined,
    revertFailed: undefined,
    turn: undefined,
    asking: NOTHING_ASKING,
  };
}

/** The ids of the message named and every message after it, which a rewind to just before it drops. */
function cutFrom(
  messages: readonly AgentTranscriptMessage[],
  messageId: string,
): ReadonlySet<string> | undefined {
  const at = messages.findIndex((message) => message.id === messageId);

  return at === -1 ? undefined : new Set(messages.slice(at).map((message) => message.id));
}

/** A file the box held, as the window draws it from its own bytes. */
export function fileUrl(file: AgentAttachment): string {
  return `data:${file.mediaType};base64,${file.data}`;
}

/**
 * A message's files whole, from the bytes the window keeps under the ids the
 * host draws them by; those the window holds no bytes of, sent from another
 * window, are drawn by their row once it lands.
 */
function filesHeld(
  client: QueryClient,
  agentId: string,
  files: SendingMessage["files"],
): readonly AgentAttachment[] {
  const held = (files ?? []).flatMap(({ name, mediaType, id }) => {
    const read = id === undefined ? undefined : pictureNow(client, agentId, id);

    if (read?.kind !== PICTURE_STATE.READY) return [];

    return [
      {
        name,
        mediaType: agentAttachmentTypeOf(mediaType),
        data: read.url.slice(read.url.indexOf(",") + 1),
      },
    ];
  });

  return Option.getOrElse(
    Schema.decodeUnknownOption(agentAttachmentsSchema)(held),
    () => [] as const,
  );
}

/** A message in the host's record as the transcript draws its line: on its way, refused, or, where the box closed, not delivered. */
function lineOf(
  message: SendingMessage,
  attachments: readonly AgentAttachment[],
  closed: boolean,
): SentLine {
  const state =
    message.refused === undefined
      ? SENT_LINE_STATE.PENDING
      : closed
        ? SENT_LINE_STATE.UNDELIVERED
        : SENT_LINE_STATE.FAILED;

  return {
    id: message.id,
    clientKey: message.clientKey,
    text: message.text,
    attachments,
    steers: message.steers,
    sentAt: message.sentAt,
    state,
    ...(message.rewinds === undefined ? undefined : { rewinds: message.rewinds }),
    ...(message.restoresFiles === true ? { restoresFiles: true } : undefined),
    ...(message.comment === undefined ? undefined : { comment: message.comment }),
    ...(message.refused !== undefined && "rewound" in message.refused
      ? { rewound: true }
      : undefined),
  };
}

/** What a closed box keeps for Continue, which carries it: the words and files of every line refused, in the order sent, then what the box holds. */
function carried(lines: readonly SentLine[], box: Draft): Draft {
  const refused = lines.filter((line) => line.state !== SENT_LINE_STATE.PENDING);

  return {
    ...EMPTY_DRAFT,
    text: [...refused.map((line) => line.text), box.text]
      .filter((text) => text !== "")
      .join("\n\n"),
    attachments: [...refused.flatMap((line) => line.attachments), ...box.attachments],
  };
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

/** What the toast says of a message not delivered while its tab is not on screen, and its press. */
const NOT_DELIVERED_TOAST = "Message not delivered";
const OPEN_WORD = "Open";

/** Where an agent's box keeps its draft: the agent's own, or one of its Manager's threads' (`thread`, by the message it stands on). */
export function agentDraftPlace(
  taskId: string | null,
  agentId: string,
  thread: string | undefined,
): DraftPlace {
  return thread === undefined
    ? { kind: DRAFT_PLACE.AGENT, taskId, agentId }
    : { kind: DRAFT_PLACE.AGENT, taskId, agentId, thread };
}

/**
 * The composer as an agent's tab holds it: what it draws, its words as their
 * source, the words and files Continue carries, and the presses a refused
 * line offers. Note that the tab never reads the words as it draws, because
 * they change on every key: the box reads what it draws of them where it
 * stands (`./box-words.ts`), and a press reads them as it is pressed
 * (`heldNow`, `unsent`).
 */
export interface HeldComposer extends AgentComposerControl {
  /** The words and files the box holds as they stand at the moment of asking. */
  readonly heldNow: () => BoxHeld;
  /** The words and files Continue carries as they stand at the moment of asking: the box's, after every line refused where the box closed. */
  readonly unsent: () => {
    readonly words: string;
    readonly attachments: readonly AgentAttachment[];
  };
  /** Sends a refused line again under its key, as the newest line. */
  readonly retryLine: (id: string) => void;
  /** Lets a refused line go, sending nothing. */
  readonly dropLine: (id: string) => void;
  /** Takes a refused line back into the box, ahead of what it holds, to be written again. */
  readonly takeBackLine: (id: string) => void;
  /** Why each refused line did not go, by its id. */
  readonly failedNotes: ReadonlyMap<string, ComposerNote>;
  /**
   * Sends the words and files given as a new line of the developer's own,
   * under a fresh key, leaving the box as it is; nothing where both are
   * empty, or on a closed agent. One the host never heard comes back to
   * `unheard` where it is given, the box its words came from, else into
   * this box.
   */
  readonly sendWords: (
    text: string,
    attachments?: readonly AgentAttachment[],
    unheard?: (went: UnheardWords) => void,
  ) => void;
  /** The developer's line open for writing again where it stands, by its message id; none while none is. */
  readonly editing: string | undefined;
  /** Opens one of the developer's lines for writing again where it stands. */
  readonly edit: (messageId: string) => void;
  /** Closes the line open for writing again, sending nothing. */
  readonly dropEdit: () => void;
  /** Sends the words and files in place of the line named, taking the agent back to just before it first, its files back too where `restoreFiles`. */
  readonly sendEdit: (
    messageId: string,
    words: string,
    attachments: readonly AgentAttachment[],
    restoreFiles?: boolean,
  ) => void;
  /** Whether a revert is out, until the service answers it. */
  readonly rewindOut: boolean;
  /** Whether a revert is out, or a line an edit sent in another's place is still on its way. */
  readonly rewinding: boolean;
  /** Whether a line sent is still on its way. */
  readonly unanswered: boolean;
  /** The newest turn a send's answer named, the one its line awaits, which the tab weighs against its summary's (`newerTurn`); none before a send answered. */
  readonly turn: AgentTurn | undefined;
  /** When the newest edit or revert was pressed, in epoch milliseconds, which the working line counts from while it is rewinding; none before one was. */
  readonly rewoundAt: number | undefined;
  /** Takes the agent back to just before one of the developer's lines, sending nothing, its files back too where `restoreFiles`. */
  readonly revert: (messageId: string, restoreFiles?: boolean) => void;
  /** The messages a rewind drops, hidden from the transcript until it reads back without them; none while none does. */
  readonly cut: ReadonlySet<string> | undefined;
  /** The ids of the lines still on their way, whose rows the service may yet withdraw, so no rewind lands on them. */
  readonly going: ReadonlySet<string>;
  /** The suggestion in another agent's reply the box was filled in from, which its send goes through; none for any other draft. */
  readonly suggestion: DraftSuggestion | undefined;
  /** Lets the box's suggestion go, its words kept, so the box sends them as a line of the developer's own. */
  readonly dropSuggestion: () => void;
}

export function useAgentComposer(input: {
  agentId: string;
  /** The agent's task, whose repository a refusal's remedy mends; null for an agent with no task, whose refusal says its words alone. */
  taskId: string | null;
  /** The thread of a Manager's chat the box replies in, by the message it stands on, whose draft it keeps apart from the chat's own box; none for that box. */
  thread?: string | undefined;
  /** The transcript as the tab holds it, which a rewind's cut is read from. */
  messages: readonly AgentTranscriptMessage[];
  /** The member's messages on their way and refused, as the host draws them (`AppTranscript.sending`). */
  sending: readonly SendingMessage[];
  /** Whether a turn runs now, which a line sent now steers rather than opening one; none where none does. */
  running?: boolean | undefined;
  send: MessageSender;
  /** Lets a refused message go. */
  unsend: MessageUnsender;
  /** Takes the agent back to just before one of the developer's lines; none where the box offers no edit and no revert. */
  rewind?: MessageRewinder | undefined;
  /** Who pays for the agent, which a plan's refusal names; none for an agent from before payers. */
  payer?: AgentPayer | undefined;
  /** The harness the agent runs on, whose refusal of a `/goal` line it keeps no goal for says so; none where not known. */
  runtime?: AgentRuntime | undefined;
  /** The teammate who started the agent (`teammateStarter`), whose own credentials a refusal names; none for the reader's own. */
  starter?: string | undefined;
  /** Whether the tab is on screen, which a refusal landing while it is not says in a toast; on screen where unsaid. */
  shown?: boolean | undefined;
  /** Opens the agent's tab, which that toast offers; none offers nothing. */
  onOpen?: (() => void) | undefined;
  /** Sends the box's words through the suggestion it was filled in from, once (`suggestion-send.ts`); none where the box takes none. */
  sendSuggestion?:
    | ((
        suggestion: DraftSuggestion,
        words: string,
        attachments: readonly AgentAttachment[],
      ) => Promise<SuggestionSendResult>)
    | undefined;
}): HeldComposer {
  const { agentId, messages, sending } = input;
  const { thread } = input;

  const place = agentDraftPlace(input.taskId, agentId, thread);

  const kept = useDraftBeside(place);

  const queryClient = useQueryClient();
  const [held, setHeld] = useState<Held>(() => fresh(agentId));

  if (held.agentId !== agentId) setHeld(fresh(agentId));
  // Note that the sender is read through a ref, because the tab hands new closures on every render and an answer lands on whichever render is current.
  const latest = useRef(input);
  latest.current = input;
  const toast = useToast();
  // Whether the tab still stands, since a refusal landing after it closed is said in a toast.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  // A rewind's cut is let go once the transcript reads back without the messages it dropped.
  const cutStands = held.cut !== undefined && messages.some((message) => held.cut?.has(message.id));
  useEffect(() => {
    if (held.cut === undefined || cutStands) return;
    setHeld((was) => ({ ...was, cut: undefined }));
  }, [held.cut, cutStands]);

  // Note that the state is changed only while the tab still shows the agent the line went to.
  const ours = (change: (was: Held) => Held) =>
    setHeld((was) => (was.agentId === agentId ? change(was) : was));

  const { update } = kept;

  const updateHeld = heldUpdateOver(kept.update);

  const at = latest.current;

  /** Why a refused message did not go, in the box's words: a `/goal` line to a harness that keeps no goal, refused as asking what it does not offer, says so. */
  const noteOf = (message: SendingMessage): ComposerNote | undefined => {
    const { refused } = message;

    if (refused === undefined) return undefined;

    const goalWords =
      refused.failure === AGENT_CALL_FAILURE.INVALID_CHOICE
        ? goalRefusalWords(at.runtime, message.text)
        : undefined;

    return goalWords === undefined
      ? { ...messageFailureNote(refused, at.taskId, at.payer, at.starter), cause: refused }
      : { reason: FAILURE_REASON.OTHER, text: goalWords, cause: refused };
  };

  // A refusal for good, the agent's session ended, closes the box, said in the words of the newest one.
  const ending = sending.findLast(
    (message) => message.refused !== undefined && closesComposer(message.refused.failure),
  );

  const closed = ending === undefined ? undefined : noteOf(ending)?.text;

  // Note that the lines are built once for each record the host draws, so a surface keyed on them,
  // as a log asking for older lines as its lines change is, is not handed new ones on every draw.
  const sent = useMemo(
    () =>
      sending.map((message) =>
        lineOf(message, filesHeld(queryClient, agentId, message.files), closed !== undefined),
      ),
    [sending, queryClient, agentId, closed],
  );

  // The newest refusal mended elsewhere is offered under the box too, with its remedy.
  const remedied = sending.findLast((message) => {
    const note = noteOf(message);

    return note !== undefined && remedyLabel(note) !== undefined;
  });

  /** Says a message to the agent was not delivered in a toast, where its tab is not on screen, which offers to open it. */
  const sayWhereAway = (answer: Extract<AgentActAnswer, { readonly failure: unknown }>) => {
    const now = latest.current;

    if (mounted.current && now.agentId === agentId && now.shown !== false) return;
    const { onOpen } = now;
    toast({
      replayUnmasked: true,
      words: NOT_DELIVERED_TOAST,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.AGENT_SEND, cause: answer, about: { agentId } },
      ...(onOpen !== undefined && {
        action: { label: OPEN_WORD, onPress: onOpen, replayUnmasked: true },
      }),
    });
  };

  /**
   * Hands one line to the host, which draws it at once and sends it after
   * every write of the agent's asked before it; its files are kept in the
   * window's pictures under ids of the line's own, which the host draws them
   * by. A refusal is the host's to keep where the line went.
   */
  const deliver = (line: {
    readonly clientKey: string;
    readonly text: string;
    readonly attachments: readonly AgentAttachment[];
    readonly steers: boolean;
    readonly rewinds?: { readonly messageId: string; readonly restoreFiles: boolean } | undefined;
    readonly comment?: MessageComment | undefined;
    /** Where the words of a send the host never heard go back to; none for this box. */
    readonly unheard?: ((went: UnheardWords) => void) | undefined;
  }) => {
    const pictures = line.attachments.map((file) => {
      const id = crypto.randomUUID();
      keepPictureRead(queryClient, agentId, id, fileUrl(file));

      return id;
    });

    const { taskId } = latest.current;
    ours((was) => ({ ...was, asking: new Set(was.asking).add(line.clientKey) }));

    void latest.current
      .send(agentId, {
        text: line.text,
        clientKey: line.clientKey,
        ...(line.attachments.length === 0
          ? undefined
          : { attachments: line.attachments, pictures }),
        steers: line.steers,
        ...(line.comment === undefined ? undefined : { comment: line.comment }),
        ...(taskId === null ? undefined : { taskId }),
        ...(line.rewinds === undefined
          ? undefined
          : {
              rewinds: {
                messageId: line.rewinds.messageId,
                ...(line.rewinds.restoreFiles ? { restoreFiles: true } : undefined),
              },
            }),
      })
      .then(
        (answer) => answered(answer),
        // A send the host never heard drew nothing, so its words come back into the box they came from.
        () => {
          const went = { text: line.text, attachments: line.attachments };

          if (line.unheard === undefined) {
            putBackRefused({ went, most: AGENT_BOUNDS.MAX_MESSAGE_CHARS, update: updateHeld });
          } else {
            line.unheard(went);
          }

          answered(UNANSWERED);
        },
      );

    /** What the send's answer leaves: a refusal said where the tab is away, or the turn it opened. */
    const answered = (answer: AgentActAnswer) => {
      // Note that the call is let go in the same change that keeps the turn it named, so the working line never falls between them.
      const letGo = (was: Held) => {
        const asking = new Set(was.asking);
        asking.delete(line.clientKey);

        return asking;
      };

      if ("failure" in answer) {
        ours((was) => ({ ...was, asking: letGo(was) }));

        sayWhereAway(answer);

        // A rewind that did not go drops nothing, so the messages it would have dropped are drawn again.
        if (line.rewinds !== undefined && !("rewound" in answer)) {
          ours((was) => ({ ...was, cut: undefined }));
        }

        return;
      }

      ours((was) => ({
        ...was,
        turn: newerTurn(answer.agent.turn, was.turn),
        asking: letGo(was),
      }));
    };
  };

  const sendDraft = (clientKey: string = crypto.randomUUID()) => {
    const draft = kept.now();
    const text = draft.text.trim();

    const { attachments, suggestion } = draft;

    if (!hasWordsOrFiles(text, attachments) || closed !== undefined) return;

    if (suggestion !== undefined) {
      sendThroughSuggestion(suggestion, text, draft);

      return;
    }

    update(() => EMPTY_DRAFT);
    deliver({ clientKey, text, attachments, steers: input.running === true });
  };

  // Whether a suggestion's send is out, which holds the box.
  const [suggesting, setSuggesting] = useState(false);

  /**
   * Note that a suggestion's words are sent through it rather than as a
   * line of the box's own, since the service sends them once, under the
   * suggestion's key, and the transcript reads them back as its line. The
   * box holds them until that send answers: a send refused, or one another
   * member landed first, leaves them in the box, saying why in a toast. The
   * host sends it behind the agent's messages still on their way, as every
   * send to the agent goes, so the agent takes them in the order they were sent.
   */
  const sendThroughSuggestion = (suggestion: DraftSuggestion, text: string, sent: Draft) => {
    const sendSuggestion = latest.current.sendSuggestion;

    if (sendSuggestion === undefined || suggesting) return;
    setSuggesting(true);
    void sendSuggestion(suggestion, text, sent.attachments)
      .then((result) => {
        if ("reached" in result) {
          // Note that the box is emptied only while it holds what was sent, since a tab opened
          // again while the send was out may have taken newer words; those stay, as the
          // member's own, because the suggestion they would have gone through is spent.
          update((was) =>
            was.text === sent.text && was.attachments.length === sent.attachments.length
              ? EMPTY_DRAFT
              : was.suggestion?.buttonId === suggestion.buttonId
                ? { ...was, suggestion: undefined }
                : was,
          );

          return;
        }

        toast({
          replayUnmasked: true,
          words: result.failure.text,
          tone: STATUS_TONE.DANGER,
          failure: {
            surface: FAILURE_SURFACE.AGENT_SEND,
            cause: result.failure.cause,
            about: { agentId },
          },
        });
      })
      .finally(() => {
        if (mounted.current) setSuggesting(false);
      });
  };

  /** Sends the words and files in place of the line named, the messages from it on hidden at once; the box is left as it is. */
  const sendEdit = (
    messageId: string,
    words: string,
    attachments: readonly AgentAttachment[],
    restoreFiles = false,
  ) => {
    const text = words.trim();

    if (!hasWordsOrFiles(text, attachments) || closed !== undefined) return;
    setHeld((was) => ({
      ...was,
      revertFailed: undefined,
      editing: undefined,
      rewoundAt: Date.now(),
      cut: cutFrom(messages, messageId),
    }));
    // Note that a line in place of another stops the turn under way rather than steering it.
    deliver({
      clientKey: crypto.randomUUID(),
      text,
      attachments,
      steers: false,
      rewinds: { messageId, restoreFiles },
    });
  };

  /** Takes the agent back to just before the line named, after every write of the agent's asked before it. */
  const revert = (messageId: string, restoreFiles = false) => {
    setHeld((was) => ({
      ...was,
      revertFailed: undefined,
      editing: undefined,
      reverting: messageId,
      rewoundAt: Date.now(),
      cut: cutFrom(messages, messageId),
    }));

    const rewound =
      latest.current.rewind?.(agentId, messageId, restoreFiles) ?? Promise.resolve(UNANSWERED);

    void rewound
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (!("failure" in answer)) {
          ours((was) => ({ ...was, reverting: undefined }));

          return;
        }

        const note: ComposerNote = {
          ...messageFailureNote(answer, latest.current.taskId, latest.current.payer),
          cause: answer,
        };

        ours((was) => ({
          ...was,
          cut: undefined,
          reverting: undefined,
          revertFailed: { messageId, restoreFiles, note },
        }));
      });
  };

  /** The refused line by `id`, where it is one and the box takes messages; none otherwise. */
  const refusedLine = (id: string): SentLine | undefined => {
    const line = sent.find((each) => each.id === id);

    return line?.state === SENT_LINE_STATE.FAILED ? line : undefined;
  };

  /**
   * The refused line by `id` with every one of its files, which a Retry or an
   * Edit carries; none where this window holds no bytes of one, as for a
   * message sent with files from another window, since it would go without
   * them. Its Delete still lets it go.
   */
  const wholeLine = (id: string): SentLine | undefined => {
    const line = refusedLine(id);
    const files = sending.find((message) => message.id === id)?.files ?? [];

    return line?.attachments.length === files.length ? line : undefined;
  };

  /**
   * Sends a refused line again, under its key, as the newest line, as a chat
   * app moves a message tried again to the conversation's end; the host draws
   * it on its way in place of the refusal in the one draw. An edit whose
   * rewind went only sends, since the line it stood in place of is gone.
   */
  const resend = (id: string) => {
    const line = wholeLine(id);

    if (line === undefined) return;

    if (line.rewinds !== undefined && line.rewound !== true) {
      setHeld((was) => ({
        ...was,
        rewoundAt: Date.now(),
        cut: cutFrom(messages, line.rewinds ?? ""),
      }));
    }

    deliver({
      clientKey: line.clientKey,
      text: line.text,
      attachments: line.attachments,
      steers: line.rewinds === undefined && input.running === true,
      comment: line.comment,
      ...(line.rewinds === undefined || line.rewound === true
        ? undefined
        : { rewinds: { messageId: line.rewinds, restoreFiles: line.restoresFiles === true } }),
    });
  };

  /** Lays a refused line's words and files back in the box, ahead of what the box holds, which is newer. */
  const handBack = (line: SentLine) =>
    kept.update((draft) => ({
      ...draft,
      text: [line.text, draft.text].filter((text) => text !== "").join("\n\n"),
      attachments: [...line.attachments, ...draft.attachments],
    }));

  /** Lets a refused line go, its words and files laid back in the box should the host refuse to (`letRefusedLineGo`). */
  const dropLine = (id: string) => {
    const line = refusedLine(id);

    if (line === undefined) return;
    // Note that a Delete the host refused goes back within the box's bound, kept on a toast where it would not fit, since the box may have filled since.
    letRefusedLineGo(latest.current.unsend(agentId, id), false, () =>
      putBackRefused({ went: line, most: AGENT_BOUNDS.MAX_MESSAGE_CHARS, update: updateHeld }),
    );
  };

  /** Takes a refused line back into the box to be written again, ahead of what the box holds, which is newer. */
  const takeBackLine = (id: string) => {
    const line = wholeLine(id);

    if (line === undefined) return;
    letRefusedLineGo(latest.current.unsend(agentId, id), true, () => handBack(line));
  };

  /** What Continue carries now: what the box holds, after every line refused where the box closed. */
  const unsent = () => {
    const box = kept.now();
    const carrying = closed === undefined ? box : carried(sent, box);

    return { words: carrying.text, attachments: carrying.attachments };
  };

  const going = sent.filter((line) => line.state === SENT_LINE_STATE.PENDING);
  const remediedNote = remedied === undefined ? undefined : noteOf(remedied);

  // Note that a closed box draws none of its words, because Continue carries them with every line refused (`unsent`).
  const words = useDraftWords(place, closed === undefined);

  // Note that the notes and the lines going are kept while they say the same, and the composer handed back steady, its presses calling the newest, because the tab draws again on every write to the transcript and every part of the box drawn from a composer made afresh drew again with it.
  const failedNotes = useKept(
    new Map(
      sending.flatMap((message) => {
        const note = noteOf(message);

        return note === undefined ? [] : [[message.id, note] as const];
      }),
    ),
    sameNotes,
  );

  const goingIds = useKept(new Set(going.map((line) => line.id)), sameSet);

  const attachments = closed === undefined ? kept.draft.attachments : NO_FILES;
  const heldDrawn = useMemo(() => ({ words, attachments }), [words, attachments]);

  return useSteadyDoors(
    {
      held: heldDrawn,
      heldNow: () => (closed === undefined ? kept.now() : EMPTY_DRAFT),
      updateHeld,
      sending: suggesting,
      note: closed === undefined ? (held.revertFailed?.note ?? remediedNote) : undefined,
      closed,
      send: () => sendDraft(),
      retry: () => {
        const { revertFailed } = held;

        if (revertFailed !== undefined) {
          return revert(revertFailed.messageId, revertFailed.restoreFiles);
        }

        if (remedied !== undefined) resend(remedied.id);
      },
      notedLine:
        closed === undefined && remedied !== undefined
          ? sent.find((line) => line.id === remedied.id)
          : undefined,
      retryLine: resend,
      dropLine,
      takeBackLine,
      failedNotes,
      sendWords: (text, attachments = NO_FILES, unheard = undefined) => {
        if ((text.trim() === "" && attachments.length === 0) || closed !== undefined) return;
        deliver({
          clientKey: crypto.randomUUID(),
          text: text.trim(),
          attachments,
          steers: input.running === true,
          unheard,
        });
      },
      sent,
      unsent,
      suggestion: closed === undefined ? kept.draft.suggestion : undefined,
      dropSuggestion: () => kept.update((was) => ({ ...was, suggestion: undefined })),
      editing: held.editing,
      edit: (messageId) => setHeld((was) => ({ ...was, editing: messageId })),
      dropEdit: () => setHeld((was) => ({ ...was, editing: undefined })),
      sendEdit,
      rewindOut: held.reverting !== undefined,
      rewoundAt: held.rewoundAt,
      rewinding: held.reverting !== undefined || going.some((line) => line.rewinds !== undefined),
      // Note that a line's row may land before its send answers, which ends it going, so the call's own wait holds the line until the answer names the turn.
      unanswered: going.length > 0 || held.asking.size > 0,
      turn: held.turn,
      revert,
      cut: held.cut,
      going: goingIds,
    },
    STEADY_DOORS.OWN_FUNCTIONS,
  );
}
