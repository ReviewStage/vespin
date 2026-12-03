/**
 * repository-file-reads.ts -- a repository's files, folders, and every path, read from GitHub through the service for the windows that hold them and laid on app state.
 *
 * A File tab, an Inbox item's code, and a diff's gap draw a file whole; a
 * file tree lists a folder at a time; ⌘K's Files and a tree's search list
 * every path in one read. Each is a held fetch (`held-fetch.ts`) keyed by
 * where it is read (`repositoryPlaceIds`): asked as a window holds a key no
 * window held, again as a window comes forward and on Try again, and kept
 * among those let go lately, so a file opened again draws at once while it
 * is asked again, and the answer replaces it in place. Behind Instant
 * surfaces in the key's workspace, each read's last answers are kept on the
 * account's disk too (`keptHeld`), its newest keys only and none past its
 * size bound, so a file reopened after a relaunch draws at once while it is
 * asked again; a large file or a large listing is read as before.
 *
 * A file at the head of the default branch is read as two asks of the
 * service, one line, which names the commit the head stands at, then the
 * whole text at that commit, so the text drawn and the commit lines picked
 * from it are pinned to are one. A file read at a commit never changes, so
 * once read it is answered from the content kept under it
 * (`kept-content.ts`). A refusal that may pass, GitHub not answering, is a
 * failed ask: it keeps what a key holds rather than putting a refusal in the
 * place of a file drawn, and fails a key that holds nothing, so its Try again
 * reads it anew.
 */

import type { HostedTaskClient } from "@repo/features";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { LIVE_READ } from "@repo/features/live-wire";
import {
  TASK_FILE_REFUSAL,
  type TaskFileAnswer,
  type TaskFileRequest,
  type TaskTreeAnswer,
  type TaskTreeRequest,
  taskFileRefusalSchema,
  taskFileTextSchema,
  taskTreeAnswerSchema,
} from "@repo/features/task-wire";
import type {
  RepositoryFileAnswer,
  RepositoryFileFollow,
  RepositoryFolderFollow,
} from "@repo/features/tasks-view";
import { Data, Effect, MutableHashSet, Option, Schema, type Scope } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AppState,
  AT_HEAD,
  NO_KEYS_HELD,
  NO_REPOSITORY,
  type RepositoryReadPlace,
  repositoryPlaceIds,
  repositoryPlaceIn,
} from "./app-state.js";
import { type HeldFetch, heldFetch, unfetched } from "./held-fetch.js";
import {
  gatedKept,
  type HeldKeeping,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import { FileAtCommitKey, type KeptContent } from "./kept-content.js";
import type { WindowFocus } from "./window-focus.js";

/** Where a key's files are read: its place's two levels (`repositoryPlaceIds`), and whether the first is a task's, which is read through the task. */
interface KeyPlace {
  readonly task: boolean;
  readonly owner: string;
  readonly repository: string;
}

/** A repository's every path as the windows hold it, by its place. */
export class RepositoryPathsKey extends Data.Class<KeyPlace> {}

/** One folder of a repository as the windows hold it, by its place and its path from the root. */
export class RepositoryFolderKey extends Data.Class<KeyPlace & { readonly path: string }> {}

/** One file of a repository as the windows hold it, by its place, the commit it is read at (`AT_HEAD` for the head), and its path. */
export class RepositoryFileKey extends Data.Class<
  KeyPlace & { readonly ref: string; readonly path: string }
> {}

/**
 * What each read keeps on disk: its newest `entries` keys, each answer at
 * most `characters` of JSON, one past it not kept. Note that a file is kept
 * only to an eighth of the most the service answers (`TASK_FILE_BOUNDS`), and
 * the three at their fullest come to under half the store's whole room
 * (`held-kept.ts`), so the File tab never crowds out another read's answers.
 */
const KEPT_BOUND = {
  FILE: { entries: 30, characters: 128 * 1024 },
  FOLDER: { entries: 60, characters: 32 * 1024 },
  PATHS: { entries: 4, characters: 512 * 1024 },
} as const;

/** The version of what each read keeps, bumped where a build changes it, so a copy kept by an older build is read again. */
const KEPT_VERSION = 1;

const repositoryFileAnswerSchema = Schema.Union([
  Schema.Struct({ text: taskFileTextSchema, commit: Schema.optionalKey(Schema.String) }),
  taskFileRefusalSchema,
]);

/** A key's place as the store names it, apart from every other place. */
function keptPlace(key: KeyPlace): readonly [boolean, string, string] {
  return [key.task, key.owner, key.repository];
}

/** What each of the three reads keeps on disk, or that it keeps nothing, and why. */
interface RepositoryFileKeeping {
  readonly files: HeldKeeping<RepositoryFileKey, RepositoryFileAnswer>;
  readonly folders: HeldKeeping<RepositoryFolderKey, TaskTreeAnswer>;
  readonly paths: HeldKeeping<RepositoryPathsKey, TaskTreeAnswer>;
}

/** The three reads' kept declarations over `store`, each drawn and written only while `keeps` says so for its key's place; none stored where the platform keeps no store. */
function keptReads(
  store: HeldKeptStore | undefined,
  keeps: (place: RepositoryReadPlace) => boolean,
): RepositoryFileKeeping {
  if (store === undefined) return { files: NOT_STORED, folders: NOT_STORED, paths: NOT_STORED };
  const on = (key: KeyPlace) => keeps(placeOf(key));

  return {
    files: gatedKept(
      keptHeld(store, {
        read: "repositoryFile",
        version: KEPT_VERSION,
        ...KEPT_BOUND.FILE,
        keyOf: (key: RepositoryFileKey) => JSON.stringify([...keptPlace(key), key.ref, key.path]),
        schema: repositoryFileAnswerSchema,
        keptOf: (answer: RepositoryFileAnswer) => answer,
        rowsOf: (answer): RepositoryFileAnswer => answer,
      }),
      on,
    ),
    folders: gatedKept(
      keptHeld(store, {
        read: "repositoryFolder",
        version: KEPT_VERSION,
        ...KEPT_BOUND.FOLDER,
        keyOf: (key: RepositoryFolderKey) => JSON.stringify([...keptPlace(key), key.path]),
        schema: taskTreeAnswerSchema,
        keptOf: (answer: TaskTreeAnswer) => answer,
        rowsOf: (answer): TaskTreeAnswer => answer,
      }),
      on,
    ),
    paths: gatedKept(
      keptHeld(store, {
        read: "repositoryPaths",
        version: KEPT_VERSION,
        ...KEPT_BOUND.PATHS,
        keyOf: (key: RepositoryPathsKey) => JSON.stringify(keptPlace(key)),
        schema: taskTreeAnswerSchema,
        keptOf: (answer: TaskTreeAnswer) => answer,
        rowsOf: (answer): TaskTreeAnswer => answer,
      }),
      on,
    ),
  };
}

/** A follow's place as its key holds it. */
function keyPlace(follow: RepositoryReadPlace): KeyPlace {
  const [owner, repository] = repositoryPlaceIds(repositoryPlaceIn(follow));

  return { task: "taskId" in follow, owner, repository };
}

/** The place a key's files are read through: the task, or the workspace and its repository. */
function placeOf(key: KeyPlace): RepositoryReadPlace {
  return key.task ? { taskId: key.owner } : { workspaceId: key.owner, repository: key.repository };
}

/** The key of every path of the repository `place` names. */
export function repositoryPathsKey(place: RepositoryReadPlace): RepositoryPathsKey {
  return new RepositoryPathsKey(keyPlace(place));
}

/** The key of the folder a follow names. */
export function repositoryFolderKey(folder: RepositoryFolderFollow): RepositoryFolderKey {
  return new RepositoryFolderKey({ ...keyPlace(folder), path: folder.path });
}

/** The key of the file a follow names, at its commit, or the head where it names none. */
export function repositoryFileKey(file: RepositoryFileFollow): RepositoryFileKey {
  return new RepositoryFileKey({ ...keyPlace(file), ref: file.ref ?? AT_HEAD, path: file.path });
}

/** The service's side of a repository's files, as these reads ask it. */
type RepositoryFilesClient = Pick<
  HostedTaskClient,
  "readFile" | "readRepositoryFile" | "readTree" | "readRepositoryTree"
>;

export interface RepositoryFileReadsDependencies {
  readonly client: RepositoryFilesClient;
  /** One ask of the service, over the host's own HTTP client. */
  readonly served: <Answer>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ) => Effect.Effect<Answer>;
  /** Whether the account gate stands open, so a key may be asked. */
  readonly gate: () => boolean;
  readonly focus: WindowFocus;
  /** The account signed in now, which a file kept at a commit is kept for. */
  readonly accountId: () => string | undefined;
  /** The content kept under keys it never changes under, a file read at a commit among it. */
  readonly kept: KeptContent;
  /** Where the account keeps its held reads' last answers; none keeps them only in memory. */
  readonly held?: HeldKeptStore | undefined;
  /** Whether a place's reads are kept on disk, as Instant surfaces in its workspace says. */
  readonly keeps: (place: RepositoryReadPlace) => boolean;
  readonly tellFiles: (slice: AppState[typeof LIVE_READ.REPOSITORY_FILE]) => void;
  readonly tellFolders: (slice: AppState[typeof LIVE_READ.REPOSITORY_FOLDER]) => void;
  readonly tellPaths: (slice: AppState[typeof LIVE_READ.REPOSITORY_PATHS]) => void;
}

/** The three held reads of a repository's files. */
export interface RepositoryFileReads {
  readonly files: HeldFetch<RepositoryFileKey, RepositoryFileAnswer>;
  readonly folders: HeldFetch<RepositoryFolderKey, TaskTreeAnswer>;
  readonly paths: HeldFetch<RepositoryPathsKey, TaskTreeAnswer>;
  /** Lets go of every file, folder, and path list read through the task this session, held and kept, as a task deleted or moved out of the account's reach asks. */
  readonly forgetTask: (taskId: string) => Effect.Effect<void>;
}

/** Whether an answer is a refusal that may pass with time, GitHub not answering. */
function passes(answer: RepositoryFileAnswer | TaskTreeAnswer): boolean {
  return "refusal" in answer && answer.refusal === TASK_FILE_REFUSAL.UNAVAILABLE;
}

/** The repository an answer was read from, where it names one. */
function repositoryOf(answer: RepositoryFileAnswer | TaskTreeAnswer): string | undefined {
  if ("folder" in answer) return answer.folder.repository;

  return "text" in answer ? answer.text.repository : undefined;
}

/**
 * Whether an answer was read from another repository than the one its key
 * names, as a task's read is that races the task's move to another: the
 * service reads the repository the task names as it answers, which may
 * still be the last one, so its files are never laid under the next one's
 * key. Note that GitHub spells a repository's name in any case.
 */
function readElsewhere(
  answer: RepositoryFileAnswer | TaskTreeAnswer,
  key: Pick<KeyPlace, "repository">,
): boolean {
  if (key.repository === NO_REPOSITORY) return false;

  if ("refusal" in answer) return answer.refusal === TASK_FILE_REFUSAL.NO_REPOSITORY;
  const read = repositoryOf(answer);

  return read !== undefined && read.toLowerCase() !== key.repository.toLowerCase();
}

/**
 * One ask's answer as a held fetch lays it for `key`: none where the service
 * did not answer, where it answered a refusal that may pass, or where it
 * read another repository than the key's, each of which keeps what the key
 * holds and fails one that holds nothing, so its Try again reads it anew
 * rather than standing on it; the answer otherwise.
 */
function laid(key: Pick<KeyPlace, "repository">) {
  return <Answer extends RepositoryFileAnswer | TaskTreeAnswer>(
    answer: Answer | undefined,
  ): Effect.Effect<Option.Option<Answer>, FailureFacts> => {
    if (answer === undefined || passes(answer) || readElsewhere(answer, key)) {
      return unfetched(undefined);
    }

    return Effect.succeed(Option.some(answer));
  };
}

/** The held reads of the repositories' files, folders, and every path the windows hold. */
export function repositoryFileReads(
  dependencies: RepositoryFileReadsDependencies,
): Effect.Effect<RepositoryFileReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, served, gate, focus, kept, accountId } = dependencies;

    /** One window of a file, read through the task or the workspace's repository. */
    const readWindow = (place: RepositoryReadPlace, window: TaskFileRequest) =>
      served(
        "taskId" in place
          ? client.readFile(place.taskId, window)
          : client.readRepositoryFile(place, window),
      );

    /** One folder, or every path under it, listed through the task or the workspace's repository. */
    const readFolder = (place: RepositoryReadPlace, folder: TaskTreeRequest) =>
      served(
        "taskId" in place
          ? client.readTree(place.taskId, folder)
          : client.readRepositoryTree(place, folder),
      );

    /** The commit the head of the default branch stands at, which its first line names, or why the file is not read; none where the service did not answer. */
    const headOf = (place: RepositoryReadPlace, path: string) =>
      Effect.map(
        readWindow(place, { path, firstLine: 1, lastLine: 1 }),
        (answer: TaskFileAnswer | undefined) => {
          if (answer === undefined || "refusal" in answer) return answer;

          return "file" in answer
            ? { commit: answer.file.commit, repository: answer.file.repository }
            : { commit: undefined, repository: undefined };
        },
      );

    /** The file's whole text at `commit`, or at the head where GitHub named none; a commit's read answered from what is kept once read. */
    const textAt = (
      key: RepositoryFileKey,
      commit: string | undefined,
    ): Effect.Effect<RepositoryFileAnswer | undefined> => {
      const place = placeOf(key);
      const { path } = key;

      const ask = Effect.map(
        readWindow(place, {
          path,
          firstLine: 1,
          lastLine: 1,
          raw: true,
          ...(commit === undefined ? undefined : { ref: commit }),
        }),
        (answer): RepositoryFileAnswer | undefined => {
          if (answer === undefined || "refusal" in answer) return answer;

          if (!("text" in answer)) return undefined;

          return commit === undefined ? { text: answer.text } : { text: answer.text, commit };
        },
      );

      if (commit === undefined) return ask;

      // Note that the text is kept under the repository its key names, a task's too, and only where it was read from that one, so a fork at the same commit never answers another repository's text.
      return kept.answer(
        new FileAtCommitKey({
          taskId: key.task ? key.owner : undefined,
          workspaceId: key.task ? undefined : key.owner,
          repository: key.repository === NO_REPOSITORY ? undefined : key.repository,
          path,
          ref: commit,
        }),
        accountId,
        ask,
        (answer) =>
          answer !== undefined && "text" in answer && !readElsewhere(answer, key)
            ? answer
            : undefined,
      );
    };

    /** The file a key names whole: at its commit, or at the commit the head stands at. */
    const fileOf = (key: RepositoryFileKey) =>
      Effect.gen(function* () {
        const place = placeOf(key);

        if (key.ref !== AT_HEAD) return yield* textAt(key, key.ref);
        const head = yield* headOf(place, key.path);

        if (head === undefined || "refusal" in head) return head;

        // Note that a head another repository named is no commit of the key's, so the file is not read at it.
        if (
          key.repository !== NO_REPOSITORY &&
          head.repository !== undefined &&
          head.repository.toLowerCase() !== key.repository.toLowerCase()
        ) {
          return undefined;
        }

        return yield* textAt(key, head.commit);
      });

    const keeping = keptReads(dependencies.held, dependencies.keeps);

    // Note that every key held this session is noted as it is held, before its kept copy is read or its ask goes out, so a task gone lets go of each of its keys, kept copies among them, though the keys are its paths, which nothing else lists.
    const asked = {
      files: MutableHashSet.empty<RepositoryFileKey>(),
      folders: MutableHashSet.empty<RepositoryFolderKey>(),
      paths: MutableHashSet.empty<RepositoryPathsKey>(),
    };

    const noted = <Key>(set: MutableHashSet.MutableHashSet<Key>, key: Key) => {
      MutableHashSet.add(set, key);
    };

    const filesRead = yield* heldFetch<typeof LIVE_READ.REPOSITORY_FILE, RepositoryFileKey>({
      kept: keeping.files,
      // Note that a window's callbacks read these once (`readHeld`), so a kept copy whose read failed says so.
      keptFails: true,
      empty: NO_KEYS_HELD,
      path: (key) => [key.owner, key.repository, key.ref, key.path],
      gate,
      focus,
      fetch: (key) => Effect.flatMap(fileOf(key), laid(key)),
      tell: dependencies.tellFiles,
    });

    const foldersRead = yield* heldFetch<typeof LIVE_READ.REPOSITORY_FOLDER, RepositoryFolderKey>({
      kept: keeping.folders,
      keptFails: true,
      empty: NO_KEYS_HELD,
      path: (key) => [key.owner, key.repository, key.path],
      gate,
      focus,
      fetch: (key) => Effect.flatMap(readFolder(placeOf(key), { path: key.path }), laid(key)),
      tell: dependencies.tellFolders,
    });

    const pathsRead = yield* heldFetch<typeof LIVE_READ.REPOSITORY_PATHS, RepositoryPathsKey>({
      kept: keeping.paths,
      keptFails: true,
      empty: NO_KEYS_HELD,
      path: (key) => [key.owner, key.repository],
      gate,
      focus,
      fetch: (key) =>
        Effect.flatMap(readFolder(placeOf(key), { path: "", recursive: true }), laid(key)),
      tell: dependencies.tellPaths,
    });

    /** `read` with each key it holds noted in `set`. */
    const noting = <Key, Rows>(
      read: HeldFetch<Key, Rows>,
      set: MutableHashSet.MutableHashSet<Key>,
    ): HeldFetch<Key, Rows> => ({
      ...read,
      hold: (key) =>
        Effect.andThen(
          Effect.sync(() => noted(set, key)),
          read.hold(key),
        ),
    });

    const files = noting(filesRead, asked.files);
    const folders = noting(foldersRead, asked.folders);
    const paths = noting(pathsRead, asked.paths);

    /** Lets go of each key in `set` read through `taskId`, in `read`. */
    const forgetIn = <Key extends KeyPlace>(
      set: MutableHashSet.MutableHashSet<Key>,
      read: Pick<HeldFetch<Key, unknown>, "forget">,
      taskId: string,
    ) =>
      Effect.suspend(() => {
        const gone = [...set].filter((key) => key.task && key.owner === taskId);

        for (const key of gone) MutableHashSet.remove(set, key);

        return Effect.forEach(gone, (key) => read.forget(key), { discard: true });
      });

    const forgetTask = (taskId: string) =>
      Effect.all(
        [
          forgetIn(asked.files, files, taskId),
          forgetIn(asked.folders, folders, taskId),
          forgetIn(asked.paths, paths, taskId),
        ],
        { discard: true },
      );

    return { files, folders, paths, forgetTask };
  });
}
