import {
  type AgentQueue,
  type QueuedMessage,
  queueReordered,
} from "@repo/features/agent-queue-wire";
import { QUEUE_LEFT_WORDS, QUEUE_REFUSED_WORDS } from "@repo/features/agent-queue-words";
import { AGENT_CALL_FAILURE, type AgentQueueAnswerView } from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  type AgentAttachment,
  type AgentQueueChange,
  agentAttachmentTypeOf,
  hasWordsOrFiles,
  isUploadedAttachment,
  type MessageAttachment,
  messageAttachmentsSchema,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  QUEUE_EDIT_SEND,
  type QueueEditSend,
  type QueueEditStash,
  queueEditChange,
  queueEditLeft,
  queueEditStash,
} from "@repo/features/queue-edit-model";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { type AppStateSnapshot, OWN_TRANSCRIPT } from "@repo/host/app-state";
import { STATUS_TONE } from "@repo/ui";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import { sendMutation } from "../act-mutations.js";
import { uploadedAttachment } from "../attachment-upload.js";
import { keepPictureRead, pictureNow, pictureQuery } from "../picture-query.js";
import { useToast } from "../toast.js";
import { drawAhead } from "../use-app-state.js";
import { fittedAttachments } from "../use-attached-files.js";
import type { AgentPictureDoor } from "./agent-pictures.js";
import { putBackRefused } from "./refused-send.js";
import { fileUrl, type HeldComposer } from "./use-agent-composer.js";

const UNANSWERED: AgentQueueAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };

const NO_MESSAGES: readonly QueuedMessage[] = [];

function filesOf(change: AgentQueueChange): readonly MessageAttachment[] {
  if (change.change !== QUEUE_CHANGE.ADD && change.change !== QUEUE_CHANGE.EDIT) return [];

  return change.attachments ?? [];
}

function messageOf(change: AgentQueueChange): string | undefined {
  if (change.change === QUEUE_CHANGE.ADD) return change.id;

  return "messageId" in change ? change.messageId : undefined;
}

function keepLandedFiles(
  client: QueryClient,
  owner: string,
  queue: AgentQueue,
  messageId: string,
  attachments: readonly MessageAttachment[],
): void {
  const landed = queue.messages.find((message) => message.id === messageId);

  for (const [index, file] of (landed?.files ?? []).entries()) {
    const held = attachments[index];

    if (file.id === undefined || held === undefined || isUploadedAttachment(held)) continue;

    if (pictureNow(client, owner, file.id).kind !== PICTURE_STATE.READY) {
      keepPictureRead(client, owner, file.id, fileUrl(held));
    }
  }
}

function withQueueOrder(
  state: AppStateSnapshot,
  agentId: string,
  order: readonly string[],
): AppStateSnapshot {
  const transcripts = state[LIVE_READ.TRANSCRIPT];
  const held = transcripts[agentId];
  const own = held?.[OWN_TRANSCRIPT];
  const word = own?.rows?.word;

  if (held === undefined || own?.rows === undefined || word?.queue === undefined) return state;
  const queue = { ...word.queue, messages: queueReordered(word.queue.messages, order) };
  const rows = { ...own.rows, word: { ...word, queue } };

  return {
    ...state,
    [LIVE_READ.TRANSCRIPT]: {
      ...transcripts,
      [agentId]: { ...held, [OWN_TRANSCRIPT]: { ...own, rows } },
    },
  };
}

export interface AgentQueueControl {
  readonly messages: readonly QueuedMessage[];
  readonly listed: ReadonlySet<string>;
  readonly paused: AgentQueue["paused"];
  readonly change: (change: AgentQueueChange) => Promise<AgentQueueAnswerView>;
  readonly move: (from: number, to: number) => void;
  readonly remove: (message: QueuedMessage) => Promise<ActionResult>;
}

export function useAgentQueue(agentId: string, queue: AgentQueue | undefined): AgentQueueControl {
  const { mutateAsync: sendQueue } = useMutation(
    sendMutation(ACT_KIND.AGENTS_QUEUE, ({ change }) =>
      change.change === QUEUE_CHANGE.ADD || change.change === QUEUE_CHANGE.STEER
        ? SENTRY_SEND_SPAN.AGENT_QUEUE
        : undefined,
    ),
  );

  const queryClient = useQueryClient();
  const toast = useToast();
  const messages = queue?.messages ?? NO_MESSAGES;
  const listed = useMemo(() => new Set(messages.map((message) => message.id)), [messages]);

  const change = (next: AgentQueueChange) => {
    const files = filesOf(next);
    const messageId = messageOf(next);

    const drawnAs = files.map((file) => {
      const id = crypto.randomUUID();

      if (!isUploadedAttachment(file)) keepPictureRead(queryClient, agentId, id, fileUrl(file));

      return id;
    });

    const params = {
      agentId,
      change: next,
      ...(drawnAs.length === 0 ? undefined : { pictures: drawnAs }),
    };

    return sendQueue(params)
      .catch(() => UNANSWERED)
      .then((answer) => {
        if ("queue" in answer && messageId !== undefined && files.length > 0) {
          keepLandedFiles(queryClient, agentId, answer.queue, messageId, files);
        }

        const words = QUEUE_REFUSED_WORDS[next.change];

        if (!("failure" in answer) || words === undefined) return answer;
        toast({
          replayUnmasked: true,
          words,
          ...(answer.failure === AGENT_CALL_FAILURE.NOT_FOUND && messageId !== undefined
            ? { detail: QUEUE_LEFT_WORDS }
            : undefined),
          tone: STATUS_TONE.DANGER,
          failure: {
            surface:
              next.change === QUEUE_CHANGE.DELETE
                ? FAILURE_SURFACE.AGENT_QUEUE_DELETE
                : FAILURE_SURFACE.AGENT_QUEUE_CHANGE,
            cause: answer,
            about: { agentId },
          },
        });

        return answer;
      });
  };

  const move = (from: number, to: number) => {
    const ids = messages.map((message) => message.id);
    const [taken] = ids.splice(from, 1);

    if (taken === undefined) return;
    ids.splice(to, 0, taken);
    const asked = change({ change: QUEUE_CHANGE.REORDER, order: ids });
    drawAhead(queryClient, (state) => withQueueOrder(state, agentId, ids), asked);
  };

  const remove = (message: QueuedMessage) => {
    void change({ change: QUEUE_CHANGE.DELETE, messageId: message.id });

    return Promise.resolve<ActionResult>({ status: ACTION_RESULT_STATUS.ACCEPTED });
  };

  return { messages, listed, paused: queue?.paused, change, move, remove };
}

interface QueuedFilesRead {
  readonly attachments: readonly MessageAttachment[];
  readonly refusal: string | undefined;
}

function readQueuedFile(
  client: QueryClient,
  file: NonNullable<QueuedMessage["files"]>[number],
  door: AgentPictureDoor,
): Promise<AgentAttachment | undefined> {
  const { name, mediaType, id } = file;

  if (id === undefined) return Promise.resolve(undefined);

  return client.fetchQuery(pictureQuery(door.owner, id, door.read)).then(
    (read) =>
      read.kind === PICTURE_STATE.READY
        ? {
            name,
            mediaType: agentAttachmentTypeOf(mediaType),
            data: read.url.slice(read.url.indexOf(",") + 1),
          }
        : undefined,
    () => undefined,
  );
}

async function readQueuedFiles(
  client: QueryClient,
  message: QueuedMessage,
  door: AgentPictureDoor,
): Promise<QueuedFilesRead> {
  const files = message.files ?? [];
  const read = await Promise.all(files.map((file) => readQueuedFile(client, file, door)));
  const unread = files.find((_, at) => read[at] === undefined);

  if (unread !== undefined) {
    return { attachments: [], refusal: ATTACHMENT_REFUSAL.UNREADABLE(unread.name) };
  }

  const fitted = await fittedAttachments(
    read.filter((file) => file !== undefined),
    uploadedAttachment,
  );

  if (fitted.refusal !== undefined) return { attachments: [], refusal: fitted.refusal };

  return Option.match(Schema.decodeUnknownOption(messageAttachmentsSchema)(fitted.attachments), {
    onNone: () => ({ attachments: [], refusal: ATTACHMENT_REFUSAL.TOO_MUCH }),
    onSome: (attachments) => ({ attachments, refusal: undefined }),
  });
}

export interface QueueEditing {
  readonly editing: string | undefined;
  readonly queue: () => void;
  readonly edit: (message: QueuedMessage) => void;
  readonly save: () => void;
  readonly steer: () => void;
  readonly cancel: () => void;
  readonly cancelRow: (message: QueuedMessage) => void;
}

export function useQueueEditing(
  composer: Pick<HeldComposer, "heldNow" | "sentHeld" | "updateHeld">,
  queue: Pick<AgentQueueControl, "change" | "listed">,
  files: AgentPictureDoor,
): QueueEditing {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [stashed, setStashed] = useState<QueueEditStash | undefined>();
  const held = useRef<string | undefined>(undefined);
  held.current = stashed?.id;
  const seen = useRef(false);
  const listed = stashed !== undefined && queue.listed.has(stashed.id);

  if (listed) seen.current = true;

  if (stashed === undefined) seen.current = false;
  const [settling, setSettling] = useState<string | undefined>();
  const left = queueEditLeft(stashed, seen.current, listed, settling);
  useEffect(() => {
    if (left) setStashed(undefined);
  }, [left]);
  const refused = useRef<{ readonly text: string; readonly id: string } | undefined>(undefined);
  const reading = useRef<string | undefined>(undefined);
  const { change } = queue;

  const giveBack = (stash: QueueEditStash) => {
    composer.updateHeld(() => ({ text: stash.text, attachments: stash.attachments }));
    setStashed(undefined);
  };

  const closing = (stash: QueueEditStash, edit: AgentQueueChange) => {
    setSettling(stash.id);
    void change(edit).then((answer) => {
      setSettling((was) => (was === stash.id ? undefined : was));

      if (!("failure" in answer) && held.current === stash.id) giveBack(stash);
    });
  };

  const cancelOf = (stash: QueueEditStash) => {
    void change({ change: QUEUE_CHANGE.HOLD, messageId: stash.id, held: false });
    giveBack(stash);
  };

  const cancel = () => {
    if (stashed !== undefined) cancelOf(stashed);
  };

  const sendEdit = (way: QueueEditSend) => {
    if (stashed === undefined || reading.current === stashed.id) return;
    const edit = queueEditChange(way, stashed.id, composer.heldNow());

    if (edit === undefined) return cancel();
    closing(stashed, edit);
  };

  return {
    editing: stashed?.id,
    queue: () => {
      const held = composer.heldNow();
      const text = held.text.trim();
      const { attachments } = held;

      if (!hasWordsOrFiles(text, attachments)) return;
      const again = refused.current;
      const id = again !== undefined && again.text === text ? again.id : crypto.randomUUID();
      refused.current = undefined;
      const clearsDraft = composer.sentHeld();
      void change({
        change: QUEUE_CHANGE.ADD,
        id,
        text,
        ...(attachments.length === 0 ? undefined : { attachments }),
        ...(clearsDraft === undefined ? undefined : { clearsDraft }),
      }).then((answer) => {
        if (!("failure" in answer)) return;
        putBackRefused({
          went: { text, attachments },
          most: AGENT_BOUNDS.MAX_MESSAGE_CHARS,
          update: (next) =>
            composer.updateHeld((now) => {
              const joined = next(now);

              if (joined !== undefined) refused.current = { text, id };

              return joined;
            }),
        });
      });
    },
    edit: (message) => {
      if (stashed !== undefined)
        void change({ change: QUEUE_CHANGE.HOLD, messageId: stashed.id, held: false });

      const stash = queueEditStash(stashed, message.id, composer.heldNow());
      setStashed(stash);
      composer.updateHeld(() => ({ text: message.text, attachments: [] }));
      void change({ change: QUEUE_CHANGE.HOLD, messageId: message.id, held: true }).then(
        (answer) => {
          if ("failure" in answer && held.current === message.id) giveBack(stash);
        },
      );

      if ((message.files ?? []).length === 0) return;
      reading.current = message.id;
      void readQueuedFiles(queryClient, message, files).then((read) => {
        if (held.current !== message.id) return;
        reading.current = undefined;

        if (read.refusal !== undefined) {
          toast({ words: read.refusal, tone: STATUS_TONE.ATTENTION });

          return cancelOf(stash);
        }

        composer.updateHeld((now) => ({
          ...now,
          attachments: [...read.attachments, ...now.attachments],
        }));
      });
    },
    save: () => sendEdit(QUEUE_EDIT_SEND.SAVE),
    steer: () => sendEdit(QUEUE_EDIT_SEND.STEER),
    cancel,
    cancelRow: (message) => {
      if (message.id === stashed?.id) return cancel();
      void change({ change: QUEUE_CHANGE.HOLD, messageId: message.id, held: false });
    },
  };
}
