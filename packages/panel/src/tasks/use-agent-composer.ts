import { goalRefusalWords } from "@repo/features/agent-goal-model";
import { messageRefusalNote } from "@repo/features/agent-refusal-words";
import { newerTurn } from "@repo/features/agent-status";
import {
  AGENT_CALL_FAILURE,
  type AgentMessageParams,
  type SendingMessage,
} from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  type AgentPayer,
  type AgentRuntime,
  type AgentTranscriptMessage,
  type AgentTurn,
  agentAttachmentTypeOf,
  hasWordsOrFiles,
  isUploadedAttachment,
  type MessageAttachment,
  type MessageComment,
  messageAttachmentsSchema,
} from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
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
import { heldUploadNow, keepHeldUpload, keepPictureRead, pictureNow } from "../picture-query.js";
import { STEADY_DOORS, useSteadyDoors } from "../steady-door.js";
import { useToast } from "../toast.js";
import { closesComposer, SENT_LINE_STATE, type SentLine } from "./agent-model.js";
import type { BoxWords } from "./box-words.js";
import { sameNotes, sameSet, useKept } from "./kept-draws.js";
import type { LinkedSendAsk } from "./linked-send-ask.js";
import { type BoxHeld, type HeldUpdate, heldUpdateOver, putBackRefused } from "./refused-send.js";

type OutgoingMessage = Omit<AgentMessageParams, "agentId"> & { readonly showLinked?: true };

export type MessageSender = (agentId: string, message: OutgoingMessage) => Promise<AgentActAnswer>;

export type MessageRewinder = (
  agentId: string,
  messageId: string,
  restoreFiles?: boolean,
) => Promise<AgentActAnswer>;

export type MessageUnsender = (agentId: string, lineId: string) => Promise<void>;

export type ComposerNote = Failure & { readonly cause?: unknown };

export interface UnheardWords {
  readonly text: string;
  readonly attachments: readonly MessageAttachment[];
}

interface ComposerHeld {
  readonly words: BoxWords;
  readonly attachments: readonly MessageAttachment[];
}

export interface AgentComposerControl {
  held: ComposerHeld;
  updateHeld: HeldUpdate;
  sending: boolean;
  note: ComposerNote | undefined;
  closed: string | undefined;
  send: () => void;
  retry: () => void;
  sent: readonly SentLine[];
}

const NOTHING_ASKING: ReadonlySet<string> = new Set();

const NO_FILES: readonly MessageAttachment[] = [];

interface Held {
  agentId: string;
  editing: string | undefined;
  reverting: string | undefined;
  rewoundAt: number | undefined;
  cut: ReadonlySet<string> | undefined;
  revertFailed:
    | { readonly messageId: string; readonly restoreFiles: boolean; readonly note: ComposerNote }
    | undefined;
  turn: AgentTurn | undefined;
  asking: ReadonlySet<string>;
}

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

function cutFrom(
  messages: readonly AgentTranscriptMessage[],
  messageId: string,
): ReadonlySet<string> | undefined {
  const at = messages.findIndex((message) => message.id === messageId);

  return at === -1 ? undefined : new Set(messages.slice(at).map((message) => message.id));
}

export function fileUrl(file: MessageAttachment): string {
  return isUploadedAttachment(file) ? "" : `data:${file.mediaType};base64,${file.data}`;
}

function filesHeld(
  client: QueryClient,
  agentId: string,
  files: SendingMessage["files"],
): readonly MessageAttachment[] {
  const held = (files ?? []).flatMap(({ name, mediaType, id }): MessageAttachment[] => {
    if (id === undefined) return [];
    const uploaded = heldUploadNow(agentId, id);

    if (uploaded !== undefined) return [uploaded];
    const read = pictureNow(client, agentId, id);

    if (read.kind !== PICTURE_STATE.READY) return [];

    return [
      {
        name,
        mediaType: agentAttachmentTypeOf(mediaType),
        data: read.url.slice(read.url.indexOf(",") + 1),
      },
    ];
  });

  return Option.getOrElse(
    Schema.decodeUnknownOption(messageAttachmentsSchema)(held),
    () => [] as const,
  );
}

function lineOf(
  message: SendingMessage,
  attachments: readonly MessageAttachment[],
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

const NOT_DELIVERED_TOAST = "Message not delivered";
const OPEN_WORD = "Open";

export function agentDraftPlace(
  taskId: string | null,
  agentId: string,
  thread: string | undefined,
): DraftPlace {
  return thread === undefined
    ? { kind: DRAFT_PLACE.AGENT, taskId, agentId }
    : { kind: DRAFT_PLACE.AGENT, taskId, agentId, thread };
}

export interface HeldComposer extends AgentComposerControl {
  readonly heldNow: () => BoxHeld;
  readonly unsent: () => {
    readonly words: string;
    readonly attachments: readonly MessageAttachment[];
  };
  readonly retryLine: (id: string) => void;
  readonly dropLine: (id: string) => void;
  readonly takeBackLine: (id: string) => void;
  readonly failedNotes: ReadonlyMap<string, ComposerNote>;
  readonly sendWords: (
    text: string,
    attachments?: readonly MessageAttachment[],
    unheard?: (went: UnheardWords) => void,
    showLinked?: true,
  ) => void;
  readonly editing: string | undefined;
  readonly edit: (messageId: string) => void;
  readonly dropEdit: () => void;
  readonly sendEdit: (
    messageId: string,
    words: string,
    attachments: readonly MessageAttachment[],
    restoreFiles?: boolean,
  ) => void;
  readonly rewindOut: boolean;
  readonly rewinding: boolean;
  readonly unanswered: boolean;
  readonly turn: AgentTurn | undefined;
  readonly rewoundAt: number | undefined;
  readonly revert: (messageId: string, restoreFiles?: boolean) => void;
  readonly cut: ReadonlySet<string> | undefined;
  readonly going: ReadonlySet<string>;
  readonly suggestion: DraftSuggestion | undefined;
  readonly dropSuggestion: () => void;
}

export function useAgentComposer(input: {
  agentId: string;
  taskId: string | null;
  thread?: string | undefined;
  messages: readonly AgentTranscriptMessage[];
  sending: readonly SendingMessage[];
  running?: boolean | undefined;
  send: MessageSender;
  unsend: MessageUnsender;
  rewind?: MessageRewinder | undefined;
  payer?: AgentPayer | undefined;
  runtime?: AgentRuntime | undefined;
  starter?: string | undefined;
  shown?: boolean | undefined;
  onOpen?: (() => void) | undefined;
  sendSuggestion?:
    | ((
        suggestion: DraftSuggestion,
        words: string,
        attachments: readonly MessageAttachment[],
      ) => Promise<SuggestionSendResult>)
    | undefined;
  linkAsk?: LinkedSendAsk | undefined;
}): HeldComposer {
  const { agentId, messages, sending } = input;
  const { thread } = input;

  const place = agentDraftPlace(input.taskId, agentId, thread);

  const kept = useDraftBeside(place);

  const queryClient = useQueryClient();
  const [held, setHeld] = useState<Held>(() => fresh(agentId));

  if (held.agentId !== agentId) setHeld(fresh(agentId));
  const latest = useRef(input);
  latest.current = input;
  const toast = useToast();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const cutStands = held.cut !== undefined && messages.some((message) => held.cut?.has(message.id));
  useEffect(() => {
    if (held.cut === undefined || cutStands) return;
    setHeld((was) => ({ ...was, cut: undefined }));
  }, [held.cut, cutStands]);

  const ours = (change: (was: Held) => Held) =>
    setHeld((was) => (was.agentId === agentId ? change(was) : was));

  const { update } = kept;

  const updateHeld = heldUpdateOver(kept.update);

  const at = latest.current;

  const unkeptUploadWords = (message: SendingMessage): string | undefined => {
    const words = (message.files ?? []).flatMap(({ name, id }) =>
      id !== undefined && heldUploadNow(agentId, id) !== undefined
        ? [ATTACHMENT_REFUSAL.NOT_UPLOADED(name)]
        : [],
    );

    return words.length === 0 ? undefined : words.join(" ");
  };

  const noteOf = (message: SendingMessage): ComposerNote | undefined => {
    const { refused } = message;

    if (refused === undefined) return undefined;

    const invalidWords =
      refused.failure === AGENT_CALL_FAILURE.INVALID_CHOICE
        ? goalRefusalWords(at.runtime, message.text)
        : refused.failure === AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT
          ? unkeptUploadWords(message)
          : undefined;

    return invalidWords === undefined
      ? { ...messageRefusalNote(refused, at.taskId, at.payer, at.starter), cause: refused }
      : { reason: FAILURE_REASON.OTHER, text: invalidWords, cause: refused };
  };

  const ending = sending.findLast(
    (message) => message.refused !== undefined && closesComposer(message.refused.failure),
  );

  const closed = ending === undefined ? undefined : noteOf(ending)?.text;

  const sent = useMemo(
    () =>
      sending.map((message) =>
        lineOf(message, filesHeld(queryClient, agentId, message.files), closed !== undefined),
      ),
    [sending, queryClient, agentId, closed],
  );

  const remedied = sending.findLast((message) => {
    const note = noteOf(message);

    return note !== undefined && remedyLabel(note) !== undefined;
  });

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

  const deliver = (line: {
    readonly clientKey: string;
    readonly text: string;
    readonly attachments: readonly MessageAttachment[];
    readonly steers: boolean;
    readonly rewinds?: { readonly messageId: string; readonly restoreFiles: boolean } | undefined;
    readonly comment?: MessageComment | undefined;
    readonly unheard?: ((went: UnheardWords) => void) | undefined;
    readonly showLinked?: true | undefined;
  }) => {
    const pictures = line.attachments.map((file) => {
      const id = crypto.randomUUID();

      if (isUploadedAttachment(file)) keepHeldUpload(agentId, id, file);
      else keepPictureRead(queryClient, agentId, id, fileUrl(file));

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
        ...(line.showLinked === undefined ? undefined : { showLinked: line.showLinked }),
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

    const answered = (answer: AgentActAnswer) => {
      const letGo = (was: Held) => {
        const asking = new Set(was.asking);
        asking.delete(line.clientKey);

        return asking;
      };

      if ("failure" in answer) {
        ours((was) => ({ ...was, asking: letGo(was) }));

        sayWhereAway(answer);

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

    const linkAsk = latest.current.linkAsk;
    const steers = input.running === true;

    if (linkAsk === undefined || !linkAsk.needed(text)) {
      update(() => EMPTY_DRAFT);
      deliver({ clientKey, text, attachments, steers });

      return;
    }

    void linkAsk.ask(text).then((shown) => {
      if (shown === undefined || !mounted.current) return;
      update((was) => (was.text.trim() === text ? EMPTY_DRAFT : was));
      deliver({
        clientKey,
        text,
        attachments,
        steers,
        ...(shown ? { showLinked: true } : undefined),
      });
    });
  };

  const [suggesting, setSuggesting] = useState(false);

  const sendThroughSuggestion = (suggestion: DraftSuggestion, text: string, sent: Draft) => {
    const sendSuggestion = latest.current.sendSuggestion;

    if (sendSuggestion === undefined || suggesting) return;
    setSuggesting(true);
    void sendSuggestion(suggestion, text, sent.attachments)
      .then((result) => {
        if ("reached" in result) {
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

  const sendEdit = (
    messageId: string,
    words: string,
    attachments: readonly MessageAttachment[],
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
    deliver({
      clientKey: crypto.randomUUID(),
      text,
      attachments,
      steers: false,
      rewinds: { messageId, restoreFiles },
    });
  };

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
          ...messageRefusalNote(answer, latest.current.taskId, latest.current.payer),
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

  const refusedLine = (id: string): SentLine | undefined => {
    const line = sent.find((each) => each.id === id);

    return line?.state === SENT_LINE_STATE.FAILED ? line : undefined;
  };

  const wholeLine = (id: string): SentLine | undefined => {
    const line = refusedLine(id);
    const files = sending.find((message) => message.id === id)?.files ?? [];

    return line?.attachments.length === files.length ? line : undefined;
  };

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

  const handBack = (line: SentLine) =>
    kept.update((draft) => ({
      ...draft,
      text: [line.text, draft.text].filter((text) => text !== "").join("\n\n"),
      attachments: [...line.attachments, ...draft.attachments],
    }));

  const dropLine = (id: string) => {
    const line = refusedLine(id);

    if (line === undefined) return;
    letRefusedLineGo(latest.current.unsend(agentId, id), false, () =>
      putBackRefused({ went: line, most: AGENT_BOUNDS.MAX_MESSAGE_CHARS, update: updateHeld }),
    );
  };

  const takeBackLine = (id: string) => {
    const line = wholeLine(id);

    if (line === undefined) return;
    letRefusedLineGo(latest.current.unsend(agentId, id), true, () => handBack(line));
  };

  const unsent = () => {
    const box = kept.now();
    const carrying = closed === undefined ? box : carried(sent, box);

    return { words: carrying.text, attachments: carrying.attachments };
  };

  const going = sent.filter((line) => line.state === SENT_LINE_STATE.PENDING);
  const remediedNote = remedied === undefined ? undefined : noteOf(remedied);

  const words = useDraftWords(place, closed === undefined);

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
      retryLine: resend,
      dropLine,
      takeBackLine,
      failedNotes,
      sendWords: (text, attachments = NO_FILES, unheard = undefined, showLinked = undefined) => {
        if ((text.trim() === "" && attachments.length === 0) || closed !== undefined) return;
        deliver({
          clientKey: crypto.randomUUID(),
          text: text.trim(),
          attachments,
          steers: input.running === true,
          unheard,
          ...(showLinked === undefined ? undefined : { showLinked }),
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
      unanswered: going.length > 0 || held.asking.size > 0,
      turn: held.turn,
      revert,
      cut: held.cut,
      going: goingIds,
    },
    STEADY_DOORS.OWN_FUNCTIONS,
  );
}
