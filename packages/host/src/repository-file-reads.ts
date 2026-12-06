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
  type HeldKeeping,
  type HeldKeptStore,
  keptHeld,
  keptWhile,
  NOT_STORED,
} from "./held-kept.js";
import { FileAtCommitKey, type KeptContent } from "./kept-content.js";
import type { WindowFocus } from "./window-focus.js";

interface KeyPlace {
  readonly task: boolean;
  readonly owner: string;
  readonly repository: string;
}

export class RepositoryPathsKey extends Data.Class<KeyPlace> {}

export class RepositoryFolderKey extends Data.Class<KeyPlace & { readonly path: string }> {}

export class RepositoryFileKey extends Data.Class<
  KeyPlace & { readonly ref: string; readonly path: string }
> {}

const KEPT_BOUND = {
  FILE: { entries: 30, characters: 128 * 1024 },
  FOLDER: { entries: 60, characters: 32 * 1024 },
  PATHS: { entries: 4, characters: 512 * 1024 },
} as const;

const KEPT_VERSION = 1;

const repositoryFileAnswerSchema = Schema.Union([
  Schema.Struct({ text: taskFileTextSchema, commit: Schema.optionalKey(Schema.String) }),
  taskFileRefusalSchema,
]);

function keptPlace(key: KeyPlace): readonly [boolean, string, string] {
  return [key.task, key.owner, key.repository];
}

interface RepositoryFileKeeping {
  readonly files: HeldKeeping<RepositoryFileKey, RepositoryFileAnswer>;
  readonly folders: HeldKeeping<RepositoryFolderKey, TaskTreeAnswer>;
  readonly paths: HeldKeeping<RepositoryPathsKey, TaskTreeAnswer>;
}

function keptReads(
  store: HeldKeptStore | undefined,
  reaches: (place: RepositoryReadPlace) => boolean,
): RepositoryFileKeeping {
  if (store === undefined) return { files: NOT_STORED, folders: NOT_STORED, paths: NOT_STORED };
  const on = (key: KeyPlace) => reaches(placeOf(key));

  return {
    files: keptWhile(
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
    folders: keptWhile(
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
    paths: keptWhile(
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

function keyPlace(follow: RepositoryReadPlace): KeyPlace {
  const [owner, repository] = repositoryPlaceIds(repositoryPlaceIn(follow));

  return { task: "taskId" in follow, owner, repository };
}

function placeOf(key: KeyPlace): RepositoryReadPlace {
  return key.task ? { taskId: key.owner } : { workspaceId: key.owner, repository: key.repository };
}

export function repositoryPathsKey(place: RepositoryReadPlace): RepositoryPathsKey {
  return new RepositoryPathsKey(keyPlace(place));
}

export function repositoryFolderKey(folder: RepositoryFolderFollow): RepositoryFolderKey {
  return new RepositoryFolderKey({ ...keyPlace(folder), path: folder.path });
}

export function repositoryFileKey(file: RepositoryFileFollow): RepositoryFileKey {
  return new RepositoryFileKey({ ...keyPlace(file), ref: file.ref ?? AT_HEAD, path: file.path });
}

type RepositoryFilesClient = Pick<
  HostedTaskClient,
  "readFile" | "readRepositoryFile" | "readTree" | "readRepositoryTree"
>;

export interface RepositoryFileReadsDependencies {
  readonly client: RepositoryFilesClient;
  readonly served: <Answer>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ) => Effect.Effect<Answer>;
  readonly gate: () => boolean;
  readonly focus: WindowFocus;
  readonly accountId: () => string | undefined;
  readonly kept: KeptContent;
  readonly held?: HeldKeptStore | undefined;
  readonly reaches: (place: RepositoryReadPlace) => boolean;
  readonly tellFiles: (slice: AppState[typeof LIVE_READ.REPOSITORY_FILE]) => void;
  readonly tellFolders: (slice: AppState[typeof LIVE_READ.REPOSITORY_FOLDER]) => void;
  readonly tellPaths: (slice: AppState[typeof LIVE_READ.REPOSITORY_PATHS]) => void;
}

export interface RepositoryFileReads {
  readonly files: HeldFetch<RepositoryFileKey, RepositoryFileAnswer>;
  readonly folders: HeldFetch<RepositoryFolderKey, TaskTreeAnswer>;
  readonly paths: HeldFetch<RepositoryPathsKey, TaskTreeAnswer>;
  readonly forgetTask: (taskId: string) => Effect.Effect<void>;
}

function passes(answer: RepositoryFileAnswer | TaskTreeAnswer): boolean {
  return "refusal" in answer && answer.refusal === TASK_FILE_REFUSAL.UNAVAILABLE;
}

function repositoryOf(answer: RepositoryFileAnswer | TaskTreeAnswer): string | undefined {
  if ("folder" in answer) return answer.folder.repository;

  return "text" in answer ? answer.text.repository : undefined;
}

function readElsewhere(
  answer: RepositoryFileAnswer | TaskTreeAnswer,
  key: Pick<KeyPlace, "repository">,
): boolean {
  if (key.repository === NO_REPOSITORY) return false;

  if ("refusal" in answer) return answer.refusal === TASK_FILE_REFUSAL.NO_REPOSITORY;
  const read = repositoryOf(answer);

  return read !== undefined && read.toLowerCase() !== key.repository.toLowerCase();
}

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

export function repositoryFileReads(
  dependencies: RepositoryFileReadsDependencies,
): Effect.Effect<RepositoryFileReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, served, gate, focus, kept, accountId } = dependencies;

    const readWindow = (place: RepositoryReadPlace, window: TaskFileRequest) =>
      served(
        "taskId" in place
          ? client.readFile(place.taskId, window)
          : client.readRepositoryFile(place, window),
      );

    const readFolder = (place: RepositoryReadPlace, folder: TaskTreeRequest) =>
      served(
        "taskId" in place
          ? client.readTree(place.taskId, folder)
          : client.readRepositoryTree(place, folder),
      );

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

    const fileOf = (key: RepositoryFileKey) =>
      Effect.gen(function* () {
        const place = placeOf(key);

        if (key.ref !== AT_HEAD) return yield* textAt(key, key.ref);
        const head = yield* headOf(place, key.path);

        if (head === undefined || "refusal" in head) return head;

        if (
          key.repository !== NO_REPOSITORY &&
          head.repository !== undefined &&
          head.repository.toLowerCase() !== key.repository.toLowerCase()
        ) {
          return undefined;
        }

        return yield* textAt(key, head.commit);
      });

    const keeping = keptReads(dependencies.held, dependencies.reaches);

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
