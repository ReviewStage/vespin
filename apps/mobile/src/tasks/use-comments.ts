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
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { type HeldRead, heldValue } from "@repo/host/held-read";
import { taskCommentsQuery, useHeld, useHostActs, useLiveRead } from "@repo/host/react";
import {
  alertFailure,
  BUZZ,
  buzz,
  type ChatReact,
  type CommentedMedia,
  type LongPressGroup,
  type MarkedWords,
  type PictureRef,
  THREAD_MEDIA,
  type ThreadEvent,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type ReactionOffering, useReactionOffers } from "../agents/use-reaction-offers.js";
import type { PictureOf } from "../member-pictures.js";
import { commentFile, FileGone, type ServiceFile, serviceFile } from "../service-file.js";
import {
  type AttachedPictures,
  type HeldPicture,
  useAttachedPictures,
} from "../use-attached-pictures.js";
import { usePictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  commentMarks,
  commentReactParams,
  taskNamed,
  threadOfComment,
} from "./comment-reactions.js";
import {
  forgetStartDrafts,
  keepStartDraft,
  putBackStartDraft,
  type SentStart,
  type StartDraft,
  type StartSpan,
  scopeOf,
  startDraftGeneration,
  startDraftOf,
} from "./comment-start-drafts.js";
import { mediaCommentStart } from "./media-comments-model.js";
import type { TaskAgentLine } from "./use-tasks.js";

export { forgetStartDrafts, type StartSpan };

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
  readonly pictureOf: (attachmentId: string) => PictureRef | null | undefined;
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

function threadFiles(thread: DescriptionCommentThread): readonly DescriptionCommentFile[] {
  return threadComments(thread).flatMap((entry) => entry.files ?? []);
}

export function useTaskCommentsRead(
  taskId: string | undefined,
  pageId?: string | undefined,
): HeldRead<readonly DescriptionCommentThread[]> {
  return useHeld(taskCommentsQuery(taskId, pageId));
}

export function useTaskComments(
  taskId: string | undefined,
  pageId?: string | undefined,
): readonly DescriptionCommentThread[] {
  return heldValue(useTaskCommentsRead(taskId, pageId)) ?? NO_THREADS;
}

export function useTaskCommentsRetry(taskId: string, pageId?: string | undefined): () => void {
  return useLiveRead(taskCommentsQuery(taskId, pageId, { rests: true })).retry;
}

export function threadOpen(thread: DescriptionCommentThread): boolean {
  return thread.status === DESCRIPTION_COMMENT_STATUS.OPEN;
}

export interface CommentAgent {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

export function commentAgents(
  lines: readonly Pick<TaskAgentLine, "agent">[],
): ReadonlyMap<string, CommentAgent> {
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
  offersOf: ReactionOffering["offersOf"],
): ThreadDrawn {
  const { opening, comments } = commentThreadLines(thread);
  const event = (entry: CommentEvent) => threadEvent(entry, agents, pictureOf);

  return {
    opening: opening.map(event),
    messages: comments.map(({ comment: entry, after }) => {
      const { reactions, groups } = offersOf(entry.id);

      return {
        id: entry.id,
        writer: commentWriter(entry, agents, pictureOf),
        at: entry.at,
        words: markersAsNames(entry.words ?? ""),
        typed: entry.writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER,
        media: commentMedia(entry, media),
        edited: entry.editedAt !== undefined,
        after: after.map(event),
        reactions,
        menu: [...groups, ...menuOf(entry)],
      };
    }),
  };
}

type ReadFile = (file: DescriptionCommentFile) => Promise<ServiceFile>;

function useFilesRead(
  files: readonly DescriptionCommentFile[],
  readFile: ReadFile,
): Pick<CommentMedia, "readOf" | "retry"> {
  const [read, setRead] = useState<CommentFilesRead>(NOTHING_READ);
  const [round, setRound] = useState(0);
  const asked = useRef(new Set<string>());

  useEffect(() => {
    const landed = (id: string, file: CommentFileRead) => {
      setRead((held) => new Map(held).set(id, file));
    };

    for (const file of files) {
      const id = file.attachmentId;

      if (asked.current.has(id)) continue;
      asked.current.add(id);

      readFile(file)
        .then(async (read) => {
          landed(id, { source: read.uri, size: await fileSize(file, read) });
        })
        .catch((cause: unknown) => {
          landed(id, { source: null, size: undefined, gone: cause instanceof FileGone });
        });
    }
  }, [files, readFile, round]);

  return useMemo(
    () => ({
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
    [read],
  );
}

const NO_FILES: readonly DescriptionCommentFile[] = [];

export function useCommentMedia(
  taskId: string | undefined,
  thread: DescriptionCommentThread | undefined,
): CommentMedia {
  const acts = useHostActs();

  const files = useMemo(
    () => (taskId === undefined || thread === undefined ? NO_FILES : threadFiles(thread)),
    [taskId, thread],
  );

  const pictureIds = useMemo(
    () => files.filter(pictured).map((file) => file.attachmentId),
    [files],
  );

  const others = useMemo(() => files.filter((file) => !pictured(file)), [files]);
  const pictures = usePictures(PICTURE_OWNER.TASK, taskId ?? "", pictureIds);

  const readFile = useCallback<ReadFile>(
    ({ attachmentId, name }) =>
      serviceFile(acts, { owner: PICTURE_OWNER.TASK, taskId: taskId ?? "", attachmentId }, name),
    [acts, taskId],
  );

  const { readOf, retry } = useFilesRead(others, readFile);

  return useMemo(
    () => ({ pictureOf: pictures.refOf, retryPicture: pictures.retry, readOf, retry }),
    [pictures, readOf, retry],
  );
}

export function useThreadsMedia(threads: readonly DescriptionCommentThread[]): CommentMedia {
  const acts = useHostActs();
  const files = useMemo(() => threads.flatMap(threadFiles), [threads]);

  const readFile = useCallback<ReadFile>(
    ({ attachmentId, name }) => commentFile(acts, attachmentId, name),
    [acts],
  );

  const { readOf, retry } = useFilesRead(files, readFile);

  return useMemo(
    () => ({
      pictureOf: (attachmentId) => readOf(attachmentId)?.source,
      retryPicture: retry,
      readOf,
      retry,
    }),
    [readOf, retry],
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

interface CommentPost<Answer> {
  readonly post: (
    key: string,
    words: string,
    attachments: readonly AgentAttachment[] | undefined,
  ) => PromiseLike<Answer>;
  readonly refused: (answer: Answer) => string | undefined;
}

function useCommentSend<Answer>({ post, refused }: CommentPost<Answer>): CommentReply {
  const write = useWrite();
  const [words, setWords] = useState("");
  const sent = useRef<SentReply | undefined>(undefined);
  const out = useRef(new Set<string>());
  const [note, setNote] = useState<string | undefined>(undefined);
  const pictures = useAttachedPictures(setNote);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  return useMemo(() => {
    const send = (typed: string): boolean => {
      const kept = typed.trim();

      if (kept === "" || pictures.reading) return false;

      if (pictures.refusal !== undefined) {
        setNote(pictures.refusal);
        buzz(BUZZ.ERROR);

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
      const attachments = carried.length === 0 ? undefined : carried.map(({ file }) => file);

      write(() => post(key, kept, attachments), {
        refused,
        unanswered: COMMENT_NOTE.NOT_POSTED,
        inPlace: (said) => {
          if (!mounted.current) return false;
          setWords((now) => (now.trim() === "" ? kept : `${kept}\n\n${now}`));
          pictures.putBack(carried);
          setNote(said);

          return true;
        },
        went: BUZZ.LIGHT,
      })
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
  }, [write, post, refused, words, note, pictures]);
}

function replyRefusal(answer: CommentActAnswer): string | undefined {
  return "thread" in answer ? undefined : COMMENT_NOTE.NOT_POSTED;
}

export function useCommentReply(taskId: string | undefined, threadId: string): CommentReply {
  const acts = useHostActs();

  const post = useCallback<CommentPost<CommentActAnswer>["post"]>(
    (clientKey, words, attachments) =>
      acts[ACT_KIND.TASKS_COMMENT_ACT]({
        ...taskNamed(taskId),
        threadId,
        action: {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey,
          words,
          ...(attachments === undefined ? undefined : { attachments }),
        },
      }),
    [acts, taskId, threadId],
  );

  return useCommentSend({ post, refused: replyRefusal });
}

export function useMediaCommentStart(media: CommentedMedia): CommentReply {
  const acts = useHostActs();
  const { id, name } = media;

  const post = useCallback<CommentPost<CommentStartAnswer>["post"]>(
    (clientKey, words, attachments) =>
      acts[ACT_KIND.TASKS_COMMENT_START]({
        start: mediaCommentStart({ id, name }, clientKey, words, attachments),
      }),
    [acts, id, name],
  );

  return useCommentSend({ post, refused: startRefusal });
}

export function useCommentSettle(
  taskId: string | undefined,
): (thread: DescriptionCommentThread) => void {
  const acts = useHostActs();
  const write = useWrite();

  return (thread) => {
    const action = threadOpen(thread)
      ? DESCRIPTION_COMMENT_ACTION.RESOLVE
      : DESCRIPTION_COMMENT_ACTION.REOPEN;

    void write(
      () =>
        acts[ACT_KIND.TASKS_COMMENT_ACT]({
          ...taskNamed(taskId),
          threadId: thread.id,
          action: { action },
        }),
      {
        refused: changeRefusal,
        unanswered: COMMENT_NOTE.NOT_CHANGED,
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_COMMENT, id: thread.id },
        went: BUZZ.SUCCESS,
      },
    );
  };
}

export function useCommentReactions(
  taskId: string | undefined,
  threads: readonly DescriptionCommentThread[],
  readerId: string | undefined,
): ReactionOffering {
  const acts = useHostActs();
  const write = useWrite();

  const marksOf = useCallback(
    (entryId: string) => commentMarks(threadOfComment(threads, entryId), entryId, readerId),
    [threads, readerId],
  );

  const react = useCallback<ChatReact>(
    (press) => {
      const thread = threadOfComment(threads, press.messageId);

      if (thread === undefined) return;

      void write(
        () => acts[ACT_KIND.TASKS_COMMENT_ACT](commentReactParams(taskId, thread.id, press)),
        {
          refused: changeRefusal,
          unanswered: COMMENT_NOTE.NOT_CHANGED,
          went: BUZZ.SELECTION,
        },
      );
    },
    [acts, write, taskId, threads],
  );

  return useReactionOffers(marksOf, react);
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

type CommentStartAnswer = Awaited<ReturnType<ActPortClient[typeof ACT_KIND.TASKS_COMMENT_START]>>;

export function startRefusal(answer: CommentStartAnswer): string | undefined {
  if ("thread" in answer) return undefined;

  return "refused" in answer ? commentRefusalNote(answer.refused) : COMMENT_NOTE.NOT_POSTED;
}

export function useCommentActs(
  taskId: string | undefined,
  threadId: string,
  onThreadGone: () => void,
): CommentActs {
  const acts = useHostActs();
  const write = useWrite();
  const [editing, setEditingState] = useState<CommentEditing | undefined>(undefined);
  const [editAsk, setEditAsk] = useState(0);
  const [deleting, setDeleting] = useState<CommentDeleting | undefined>(undefined);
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
            ...taskNamed(taskId),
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
              alertFailure({ message: note });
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

      void write(
        () => acts[ACT_KIND.TASKS_COMMENT_ACT]({ ...taskNamed(taskId), threadId, action }),
        {
          refused: changeRefusal,
          unanswered: COMMENT_NOTE.NOT_CHANGED,
          went: BUZZ.WARNING,
        },
      );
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
  }, [acts, write, taskId, threadId, editing, setEditing, editAsk, deleting, onThreadGone]);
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
        buzz(BUZZ.ERROR);

        return undefined;
      }

      inFlight.current = true;
      const forgotten = startDraftGeneration();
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
          refused: startRefusal,
          unanswered: COMMENT_NOTE.NOT_POSTED,
          inPlace: (why, noticed) => {
            if (forgotten !== startDraftGeneration()) return;

            putBackStartDraft(taskId, block, forgotten, {
              quote,
              words: kept,
              pictures: carried,
              sent: start,
              note: why,
            });

            refused({ ...start, note: why }, noticed);
          },
          went: BUZZ.LIGHT,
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
