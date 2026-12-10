import type { AgentAttachment } from "@repo/features/agent-wire";
import { ATTACHMENT_VIEW, attachmentView, linesLabel } from "@repo/features/attachment-model";
import type { DescriptionBlock } from "@repo/features/description-blocks";
import {
  COMMENT_ACT,
  COMMENT_EVENT_WORDS,
  type CommentEvent,
  commentThreadLines,
  threadComments,
} from "@repo/features/description-comment-model";
import { COMMENT_NOTE, commentRefusalNote } from "@repo/features/description-comment-notes";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentEntry,
  type DescriptionCommentFile,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { markersAsNames } from "@repo/features/file-marker";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { ActPortClient } from "@repo/host/contract";
import { type HeldRead, heldValue } from "@repo/host/held-read";
import {
  BUZZ,
  buzz,
  type LongPressGroup,
  type MarkedWords,
  NOTICE_KIND,
  type PictureById,
  THREAD_MEDIA,
  type ThreadEvent,
  type ThreadMedia,
  type ThreadMessage,
  useFailureNotices,
} from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import type { PictureOf } from "../member-pictures.js";
import { FileGone, type ServiceFile, serviceFile } from "../service-file.js";
import {
  type AttachedPictures,
  type HeldPicture,
  useAttachedPictures,
} from "../use-attached-pictures.js";
import { usePictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import type { TaskAgentLine } from "./use-tasks.js";

const NO_THREADS: readonly DescriptionCommentThread[] = [];

const SOMEONE = "Someone";

interface CommentFileRead {
  readonly source: string | null;
  readonly size: string | undefined;
  readonly gone?: boolean | undefined;
}

type CommentFilesRead = ReadonlyMap<string, CommentFileRead>;

const NOTHING_READ: CommentFilesRead = new Map();

export interface CommentMedia {
  readonly pictureOf: (attachmentId: string) => PictureById;
  readonly retryPicture: (attachmentId: string) => void;
  readonly readOf: (attachmentId: string) => CommentFileRead | undefined;
  readonly retry: (attachmentId: string) => void;
}

function pictured(file: DescriptionCommentFile): boolean {
  return (
    attachmentView({ name: file.name, mediaType: file.mediaType, url: "" }) ===
    ATTACHMENT_VIEW.IMAGE
  );
}

async function fileSize(file: DescriptionCommentFile, read: ServiceFile): Promise<string> {
  const chip = { name: file.name, mediaType: file.mediaType, url: "" };

  if (attachmentView(chip) !== ATTACHMENT_VIEW.TEXT) return formatBytes(read.bytes);

  return linesLabel(await new File(read.uri).text());
}

function threadFiles(
  thread: DescriptionCommentThread | undefined,
): readonly DescriptionCommentFile[] {
  return thread === undefined ? [] : threadComments(thread).flatMap((entry) => entry.files ?? []);
}

type StartDraft = {
  readonly quote: string | undefined;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
  readonly sent: SentStart | undefined;
  readonly note?: string | undefined;
};

type StartScope = typeof DESCRIPTION_COMMENT_SCOPE.BLOCK | typeof DESCRIPTION_COMMENT_SCOPE.WORDS;

type ScopeDrafts = Map<number, Map<number, StartDraft>>;

const startDrafts = new Map<string, Map<StartScope, ScopeDrafts>>();

function scopeOf(block: StartSpan): StartScope {
  return block.scope ?? DESCRIPTION_COMMENT_SCOPE.BLOCK;
}

let startDraftsForgotten = 0;

export function forgetStartDrafts(): void {
  startDrafts.clear();
  startDraftsForgotten += 1;
}

function heldDraftAt(taskId: string, block: StartSpan | undefined): StartDraft | undefined {
  if (block === undefined) return undefined;

  return startDrafts.get(taskId)?.get(scopeOf(block))?.get(block.from)?.get(block.to);
}

function startDraftOf(taskId: string, block: StartSpan | undefined): StartDraft | undefined {
  const draft = heldDraftAt(taskId, block);

  return draft?.quote === block?.quote ? draft : undefined;
}

function keepStartDraft(taskId: string, block: StartSpan, draft: StartDraft | undefined): void {
  const scopes = startDrafts.get(taskId) ?? new Map<StartScope, ScopeDrafts>();
  const spans = scopes.get(scopeOf(block)) ?? new Map<number, Map<number, StartDraft>>();
  const ends = spans.get(block.from) ?? new Map<number, StartDraft>();

  if (draft === undefined) ends.delete(block.to);
  else ends.set(block.to, draft);

  if (ends.size === 0) spans.delete(block.from);
  else spans.set(block.from, ends);

  if (spans.size === 0) scopes.delete(scopeOf(block));
  else scopes.set(scopeOf(block), spans);

  if (scopes.size === 0) startDrafts.delete(taskId);
  else startDrafts.set(taskId, scopes);
}

function heldComments(
  state: AppStateSnapshot,
  taskId: string | undefined,
  pageId: string | undefined,
) {
  if (taskId === undefined) return undefined;
  const held = state[LIVE_READ.DESCRIPTION_COMMENTS];

  return pageId === undefined
    ? held[COMMENT_SUBJECT.DESCRIPTION][taskId]
    : held[COMMENT_SUBJECT.PAGE][pageId];
}

export function useTaskCommentsRead(
  taskId: string | undefined,
  pageId?: string | undefined,
): HeldRead<readonly DescriptionCommentThread[]> {
  const acts = useHostActs();
  useLiveFollow(taskId === undefined ? undefined : (pageId ?? taskId), () =>
    acts[ACT_KIND.TASKS_COMMENTS_FOLLOW]({
      taskId: taskId ?? "",
      ...(pageId === undefined ? undefined : { pageId }),
    }),
  );

  return useHeld(
    useCallback((state: AppStateSnapshot) => heldComments(state, taskId, pageId), [taskId, pageId]),
  );
}

export function useTaskComments(
  taskId: string | undefined,
  pageId?: string | undefined,
): readonly DescriptionCommentThread[] {
  return heldValue(useTaskCommentsRead(taskId, pageId)) ?? NO_THREADS;
}

function commentsRetryLost(cause: unknown): void {
  console.error("Reading the comments again did not go.", cause);
}

export function useTaskCommentsRetry(taskId: string, pageId?: string | undefined): () => void {
  const acts = useHostActs();

  return useCallback(() => {
    acts[ACT_KIND.TASKS_COMMENTS_RETRY]({
      taskId,
      ...(pageId === undefined ? undefined : { pageId }),
    }).catch(commentsRetryLost);
  }, [taskId, pageId, acts]);
}

export function threadOpen(thread: DescriptionCommentThread): boolean {
  return thread.status === DESCRIPTION_COMMENT_STATUS.OPEN;
}

export interface CommentAgent {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

export function commentAgents(lines: readonly TaskAgentLine[]): ReadonlyMap<string, CommentAgent> {
  return new Map(
    lines.map(
      ({ agent }) =>
        [
          agent.id,
          {
            name: agentName(agent),
            harness: providerOf(agent.model),
            face: agent.face ?? undefined,
          },
        ] as const,
    ),
  );
}

export function commentWriter(
  entry: DescriptionCommentEntry,
  agents: ReadonlyMap<string, CommentAgent>,
  pictureOf: PictureOf,
): ThreadMessage["writer"] {
  const { writer } = entry;

  if (writer.actor === DESCRIPTION_COMMENT_ACTOR.AGENT) {
    const known = writer.agentId === undefined ? undefined : agents.get(writer.agentId);

    return {
      name: known?.name ?? PRODUCT_NAME,
      agent: true,
      id: writer.agentId,
      harness: known?.harness,
      manager: known?.face === undefined ? undefined : { face: known.face, working: false },
    };
  }

  return {
    name: writer.by?.name ?? SOMEONE,
    agent: false,
    id: writer.by?.userId,
    picture: pictureOf(writer.by?.userId),
  };
}

function commentMedia(entry: DescriptionCommentEntry, media: CommentMedia): readonly ThreadMedia[] {
  return (entry.files ?? []).map((file): ThreadMedia => {
    const key = file.attachmentId;

    if (pictured(file)) {
      return {
        kind: THREAD_MEDIA.PICTURE,
        key,
        source: media.pictureOf(key),
        alt: file.name,
        onRetry: () => media.retryPicture(key),
      };
    }

    const read = media.readOf(key);

    const onRetry =
      read?.source === null && read.gone !== true ? () => media.retry(key) : undefined;

    return {
      kind: THREAD_MEDIA.FILE,
      key,
      source: read?.source,
      name: file.name,
      mediaType: file.mediaType,
      size: read?.size,
      onRetry,
    };
  });
}

export interface ThreadDrawn {
  readonly opening: readonly ThreadEvent[];
  readonly messages: readonly ThreadMessage[];
}

function threadEvent(
  entry: CommentEvent,
  agents: ReadonlyMap<string, CommentAgent>,
  pictureOf: PictureOf,
): ThreadEvent {
  const writer = commentWriter(entry, agents, pictureOf);

  return {
    key: entry.id,
    who: writer,
    did: COMMENT_EVENT_WORDS[entry.kind],
    at: entry.at,
  };
}

export function threadMessages(
  thread: DescriptionCommentThread,
  agents: ReadonlyMap<string, CommentAgent>,
  pictureOf: PictureOf,
  media: CommentMedia,
  menuOf: (entry: DescriptionCommentEntry) => readonly LongPressGroup[],
): ThreadDrawn {
  const { opening, comments } = commentThreadLines(thread);
  const event = (entry: CommentEvent) => threadEvent(entry, agents, pictureOf);

  return {
    opening: opening.map(event),
    messages: comments.map(({ comment: entry, after }) => ({
      id: entry.id,
      writer: commentWriter(entry, agents, pictureOf),
      at: entry.at,
      words: markersAsNames(entry.words ?? ""),
      typed: entry.writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER,
      media: commentMedia(entry, media),
      edited: entry.editedAt !== undefined,
      after: after.map(event),
      menu: menuOf(entry),
    })),
  };
}

export function useCommentMedia(
  taskId: string | undefined,
  thread: DescriptionCommentThread | undefined,
): CommentMedia {
  const acts = useHostActs();
  const [read, setRead] = useState<CommentFilesRead>(NOTHING_READ);

  const pictureIds = useMemo(
    () =>
      taskId === undefined
        ? []
        : threadFiles(thread)
            .filter(pictured)
            .map((file) => file.attachmentId),
    [taskId, thread],
  );

  const pictures = usePictures(PICTURE_OWNER.TASK, taskId ?? "", pictureIds);
  const [round, setRound] = useState(0);
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (taskId === undefined || thread === undefined) return;

    const landed = (id: string, file: CommentFileRead) => {
      if (mounted.current) setRead((held) => new Map(held).set(id, file));
    };

    for (const file of threadFiles(thread).filter((each) => !pictured(each))) {
      const id = file.attachmentId;

      if (asked.current.has(id)) continue;
      asked.current.add(id);

      serviceFile(acts, { owner: PICTURE_OWNER.TASK, taskId, attachmentId: id }, file.name)
        .then(async (read) => {
          landed(id, { source: read.uri, size: await fileSize(file, read) });
        })
        .catch((cause: unknown) => {
          landed(id, { source: null, size: undefined, gone: cause instanceof FileGone });
        });
    }
  }, [acts, taskId, thread, round]);

  return useMemo(
    () => ({
      pictureOf: pictures.refOf,
      retryPicture: pictures.retry,
      readOf: (attachmentId) => read.get(attachmentId),
      retry: (attachmentId) => {
        asked.current.delete(attachmentId);
        setRead((held) => {
          const next = new Map(held);
          next.delete(attachmentId);

          return next;
        });
        setRound((at) => at + 1);
      },
    }),
    [pictures, read],
  );
}

export interface CommentReply {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pictures: AttachedPictures;
  readonly sendable: boolean;
  readonly send: (typed: string) => boolean;
  readonly note: string | undefined;
}

export interface SentReply {
  readonly words: string;
  readonly files: readonly AgentAttachment[];
  readonly key: string;
}

export function sameSend(
  sent: SentReply | undefined,
  words: string,
  files: readonly AgentAttachment[],
) {
  return (
    sent !== undefined &&
    sent.words === words &&
    sent.files.length === files.length &&
    sent.files.every(
      (file, at) => file.mediaType === files[at]?.mediaType && file.data === files[at]?.data,
    )
  );
}

export function useCommentReply(taskId: string, threadId: string): CommentReply {
  const acts = useHostActs();
  const write = useWrite();
  const [words, setWords] = useState("");
  const sent = useRef<SentReply | undefined>(undefined);
  const out = useRef(new Set<string>());
  const [note, setNote] = useState<string | undefined>(undefined);
  const pictures = useAttachedPictures(setNote);

  return useMemo(() => {
    const send = (typed: string): boolean => {
      const kept = typed.trim();

      if (kept === "" || pictures.reading) return false;

      if (pictures.refusal !== undefined) {
        setNote(pictures.refusal);
        buzz(BUZZ.WARNING);

        return false;
      }

      const files = pictures.files ?? [];
      const again = sameSend(sent.current, kept, files) ? sent.current : undefined;
      const key = again?.key ?? randomUUID();

      if (out.current.has(key)) return false;
      out.current.add(key);
      sent.current = { words: kept, files, key };
      setNote(undefined);
      const carried = pictures.take();

      write(
        () =>
          acts[ACT_KIND.TASKS_COMMENT_ACT]({
            taskId: taskId,
            threadId,
            action: {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey: key,
              words: kept,
              ...(carried.length === 0
                ? undefined
                : { attachments: carried.map(({ file }) => file) }),
            },
          }),
        {
          refused: (answer) => ("thread" in answer ? undefined : COMMENT_NOTE.NOT_POSTED),
          unanswered: COMMENT_NOTE.NOT_POSTED,
          inPlace: (said) => {
            setWords((now) => (now.trim() === "" ? kept : `${kept}\n\n${now}`));
            pictures.putBack(carried);
            setNote(said);
          },
          went: BUZZ.SUCCESS,
        },
      )
        .then((went) => {
          if (went && sent.current?.key === key) sent.current = undefined;
        })
        .finally(() => out.current.delete(key));

      return true;
    };

    return {
      words,
      onWords: setWords,
      pictures,
      sendable: words.trim() !== "" && !pictures.reading,
      send,
      note,
    };
  }, [acts, write, taskId, threadId, words, note, pictures]);
}

export function useCommentSettle(taskId: string): (thread: DescriptionCommentThread) => void {
  const acts = useHostActs();
  const write = useWrite();

  return (thread) => {
    const action = threadOpen(thread)
      ? DESCRIPTION_COMMENT_ACTION.RESOLVE
      : DESCRIPTION_COMMENT_ACTION.REOPEN;

    void write(
      () =>
        acts[ACT_KIND.TASKS_COMMENT_ACT]({
          taskId,
          threadId: thread.id,
          action: { action },
        }),
      {
        refused: (answer) =>
          "thread" in answer || "deleted" in answer
            ? undefined
            : "refused" in answer
              ? commentRefusalNote(answer.refused)
              : COMMENT_NOTE.NOT_CHANGED,
        unanswered: COMMENT_NOTE.NOT_CHANGED,
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_COMMENT, id: thread.id },
        went: BUZZ.SUCCESS,
      },
    );
  };
}

interface CommentEditing {
  readonly entryId: string;
  readonly was: string;
  readonly words: string;
  readonly files: ReadonlySet<string>;
  readonly note?: string | undefined;
}

interface CommentDeleting {
  readonly act: typeof COMMENT_ACT.DELETE | typeof COMMENT_ACT.DELETE_THREAD;
  readonly entryId: string;
}

export interface CommentActs {
  readonly editing: CommentEditing | undefined;
  readonly editAsk: number;
  readonly startEdit: (entry: DescriptionCommentEntry) => void;
  readonly onEditWords: (words: string) => void;
  readonly cancelEdit: () => void;
  readonly saveEdit: (typed: string) => boolean;
  readonly deleting: CommentDeleting | undefined;
  readonly askDelete: (deleting: CommentDeleting) => void;
  readonly confirmDelete: () => void;
  readonly dismissDelete: () => void;
}

type CommentActAnswer = Awaited<ReturnType<ActPortClient[typeof ACT_KIND.TASKS_COMMENT_ACT]>>;

function changeRefusal(answer: CommentActAnswer): string | undefined {
  if ("thread" in answer || "deleted" in answer) return undefined;

  return "refused" in answer ? commentRefusalNote(answer.refused) : COMMENT_NOTE.NOT_CHANGED;
}

export function useCommentActs(
  taskId: string,
  threadId: string,
  onThreadGone: () => void,
): CommentActs {
  const acts = useHostActs();
  const write = useWrite();
  const [editing, setEditingState] = useState<CommentEditing | undefined>(undefined);
  const [editAsk, setEditAsk] = useState(0);
  const [deleting, setDeleting] = useState<CommentDeleting | undefined>(undefined);
  const notices = useFailureNotices();
  const editingNow = useRef(editing);

  const setEditing = useCallback((next: CommentEditing | undefined) => {
    editingNow.current = next;
    setEditingState(next);
  }, []);

  return useMemo(() => {
    const saveEdit = (typed: string): boolean => {
      const kept = typed.trim();

      if (editing === undefined || kept === "") return false;
      setEditing(undefined);

      if (kept === editing.was.trim()) return true;
      const { entryId, was, files } = editing;

      void write(
        () =>
          acts[ACT_KIND.TASKS_COMMENT_ACT]({
            taskId,
            threadId,
            action: { action: DESCRIPTION_COMMENT_ACTION.EDIT, entry: entryId, words: kept },
          }),
        {
          refused: changeRefusal,
          unanswered: COMMENT_NOTE.NOT_CHANGED,
          inPlace: (note, noticed) => {
            if (editingNow.current === undefined) {
              setEditing({ entryId, was, words: kept, files, note });
            } else if (!noticed) {
              notices.say({ kind: NOTICE_KIND.REFUSED, words: note });
            }
          },
          went: BUZZ.SUCCESS,
        },
      );

      return true;
    };

    const confirmDelete = () => {
      if (deleting === undefined) return;
      setDeleting(undefined);

      const action =
        deleting.act === COMMENT_ACT.DELETE_THREAD
          ? { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD }
          : { action: DESCRIPTION_COMMENT_ACTION.DELETE, entry: deleting.entryId };

      if (deleting.act === COMMENT_ACT.DELETE_THREAD || editing?.entryId === deleting.entryId) {
        setEditing(undefined);
      }

      if (deleting.act === COMMENT_ACT.DELETE_THREAD) onThreadGone();

      void write(() => acts[ACT_KIND.TASKS_COMMENT_ACT]({ taskId, threadId, action }), {
        refused: changeRefusal,
        unanswered: COMMENT_NOTE.NOT_CHANGED,
        went: BUZZ.SUCCESS,
      });
    };

    return {
      editing,
      editAsk,
      startEdit: (entry) => {
        const words = entry.words ?? "";
        const files = new Set((entry.files ?? []).map((file) => file.name));
        setEditing({ entryId: entry.id, was: words, words, files });
        setEditAsk((at) => at + 1);
      },
      onEditWords: (words) => {
        const was = editingNow.current;

        if (was !== undefined) setEditing({ ...was, words });
      },
      cancelEdit: () => setEditing(undefined),
      saveEdit,
      deleting,
      askDelete: setDeleting,
      confirmDelete,
      dismissDelete: () => setDeleting(undefined),
    };
  }, [
    acts,
    write,
    notices,
    taskId,
    threadId,
    editing,
    setEditing,
    editAsk,
    deleting,
    onThreadGone,
  ]);
}

export function threadsOnBlocks(
  threads: readonly DescriptionCommentThread[],
  blocks: readonly DescriptionBlock[],
): ReadonlyMap<number, readonly DescriptionCommentThread[]> {
  const on = new Map<number, DescriptionCommentThread[]>();

  for (const thread of threads.filter(threadOpen)) {
    const { anchor } = thread;

    if (anchor === undefined) continue;
    const block = blocks.find((each) => anchor.from >= each.from && anchor.from < each.to);

    if (block === undefined) continue;
    on.set(block.from, [...(on.get(block.from) ?? []), thread]);
  }

  return on;
}

export type StartSpan = Pick<DescriptionBlock, "from" | "to" | "quote"> & {
  readonly scope?: typeof DESCRIPTION_COMMENT_SCOPE.WORDS;
};

export function wordsMarkedOnBlocks(
  threads: readonly DescriptionCommentThread[],
  blocks: readonly DescriptionBlock[],
): ReadonlyMap<number, readonly MarkedWords[]> {
  const on = new Map<number, MarkedWords[]>();

  for (const thread of threads.filter(threadOpen)) {
    const { anchor } = thread;

    if (anchor === undefined || thread.scope !== DESCRIPTION_COMMENT_SCOPE.WORDS) continue;

    for (const block of blocks) {
      if (anchor.from >= block.to || anchor.to <= block.from) continue;
      const span = { from: anchor.from - block.from, to: anchor.to - block.from, id: thread.id };
      on.set(block.from, [...(on.get(block.from) ?? []), span]);
    }
  }

  return on;
}

export interface CommentStart {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pictures: AttachedPictures;
  readonly sendable: boolean;
  readonly send: (
    typed: string,
    refused: (start: RefusedStart, noticed: boolean) => void,
  ) => string | undefined;
  readonly note: string | undefined;
}

interface SentStart extends SentReply {
  readonly threadId: string;
}

interface RefusedStart extends SentStart {
  readonly note: string;
}

export function useCommentStart(
  taskId: string,
  text: string,
  block: StartSpan | undefined,
): CommentStart {
  const acts = useHostActs();
  const write = useWrite();
  const [words, setLocal] = useState(() => startDraftOf(taskId, block)?.words ?? "");
  const [sent, setSentLocal] = useState(() => startDraftOf(taskId, block)?.sent);
  const [note, setNote] = useState(() => startDraftOf(taskId, block)?.note);
  const inFlight = useRef(false);
  const quote = block?.quote;
  const heldPictures = useRef<readonly HeldPicture[]>(startDraftOf(taskId, block)?.pictures ?? []);

  const pictures = useAttachedPictures(setNote, undefined, undefined, {
    held: startDraftOf(taskId, block)?.pictures ?? [],
    keep: (held) => {
      heldPictures.current = held;

      if (block === undefined) return;
      const was = startDraftOf(taskId, block);

      keepStartDraft(
        taskId,
        block,
        held.length === 0 && (was?.words ?? "") === "" && was?.sent === undefined
          ? undefined
          : {
              quote: block.quote,
              words: was?.words ?? "",
              pictures: held,
              sent: was?.sent,
              note: was?.note,
            },
      );
    },
  });

  const takeUp = useEffectEvent((kept: StartDraft) => {
    setLocal((was) => (was === "" ? kept.words : was));
    setSentLocal((was) => was ?? kept.sent);
    setNote((was) => was ?? kept.note);

    if (pictures.attached.length === 0 && kept.pictures.length > 0) pictures.putBack(kept.pictures);
  });

  useEffect(() => {
    const kept = startDraftOf(taskId, block);

    if (kept !== undefined) takeUp(kept);
  }, [taskId, block]);

  const setWords = useCallback(
    (next: string) => {
      setLocal(next);

      if (block === undefined) return;
      const was = startDraftOf(taskId, block);

      keepStartDraft(
        taskId,
        block,
        next === "" && was?.sent === undefined && (was?.pictures.length ?? 0) === 0
          ? undefined
          : {
              quote: block.quote,
              words: next,
              pictures: was?.pictures ?? [],
              sent: was?.sent,
              note: was?.note,
            },
      );
    },
    [taskId, block],
  );

  return useMemo(() => {
    const send = (
      typed: string,
      refused: (start: RefusedStart, noticed: boolean) => void,
    ): string | undefined => {
      const kept = typed.trim();

      if (
        kept === "" ||
        inFlight.current ||
        pictures.reading ||
        block === undefined ||
        quote === undefined
      ) {
        return undefined;
      }

      if (pictures.refusal !== undefined) {
        setNote(pictures.refusal);
        buzz(BUZZ.WARNING);

        return undefined;
      }

      inFlight.current = true;
      const forgotten = startDraftsForgotten;
      const files = pictures.files ?? [];
      const carried = heldPictures.current;
      const repeated = sameSend(sent, kept, files) ? sent : undefined;

      const start: SentStart = {
        words: kept,
        files,
        key: repeated?.key ?? randomUUID(),
        threadId: repeated?.threadId ?? randomUUID(),
      };

      setSentLocal(start);
      setNote(undefined);

      if (startDraftOf(taskId, block) !== undefined) keepStartDraft(taskId, block, undefined);

      void write(
        () =>
          acts[ACT_KIND.TASKS_COMMENT_START]({
            taskId: taskId,
            start: {
              id: start.threadId,
              clientKey: start.key,
              scope: scopeOf(block),
              quote,
              anchor: { from: block.from, to: block.to },
              text,
              words: kept,
              attachments: [...files],
            },
          }),
        {
          refused: (answer) =>
            "thread" in answer
              ? undefined
              : "refused" in answer
                ? commentRefusalNote(answer.refused)
                : COMMENT_NOTE.NOT_POSTED,
          unanswered: COMMENT_NOTE.NOT_POSTED,
          inPlace: (why, noticed) => {
            if (forgotten !== startDraftsForgotten) return;
            const now = heldDraftAt(taskId, block);

            const ours =
              now === undefined ||
              (now.quote === quote && (now.sent !== undefined || now.words.trim() === ""));

            if (ours) {
              keepStartDraft(taskId, block, {
                quote,
                words: kept,
                pictures: carried,
                sent: start,
                note: why,
              });
            }

            refused({ ...start, note: why }, noticed);
          },
          went: BUZZ.SUCCESS,
        },
      ).finally(() => {
        inFlight.current = false;
      });

      return start.threadId;
    };

    return {
      words,
      onWords: setWords,
      pictures,
      sendable: words.trim() !== "" && quote !== undefined && !pictures.reading,
      send,
      note,
    };
  }, [acts, write, taskId, text, block, quote, words, setWords, sent, note, pictures]);
}
