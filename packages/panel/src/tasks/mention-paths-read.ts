import {
  type MentionCandidate,
  pathCandidates,
  type RepositoryPath,
  repositoriesPathCandidates,
} from "@repo/features/mention-offer";
import { TASK_TREE_ENTRY, type TaskTreeAnswer } from "@repo/features/task-wire";
import type { RepositoryReadPlace } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  repositoryListQuery,
  repositoryPathsQuery,
  useReadAgain,
  useReads,
  useTransportLiveRead,
} from "@repo/host/react";
import { Array as Arr } from "effect";
import { useMemo } from "react";
import { repositoryReadPlace } from "./repository-read-place.js";

export interface MentionPathsPlace {
  readonly taskId: string | undefined;
  readonly workspace: string;
  readonly workspaceId: string | undefined;
  readonly repository: string | null;
  readonly everyRepository: boolean;
}

export interface MentionPathsRead {
  readonly offered: boolean;
  readonly rows: readonly MentionCandidate[] | undefined;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

interface PathsRead {
  readonly repository: string | null;
  readonly place: RepositoryReadPlace;
}

const PATHS_READ = {
  READING: "reading",
  FAILED: "failed",
} as const;

type PathsAnswer = readonly RepositoryPath[] | (typeof PATHS_READ)[keyof typeof PATHS_READ];

const AT_REST = { rests: true } as const;

const NO_REPOSITORIES: readonly string[] = [];

function pathsOfAnswer(
  answer: TaskTreeAnswer | { readonly failure: unknown },
): readonly RepositoryPath[] | undefined {
  if (!("folder" in answer)) return undefined;

  return answer.folder.entries.map((entry) => ({
    path: entry.name,
    folder: entry.kind === TASK_TREE_ENTRY.FOLDER,
  }));
}

function answersOf(
  helds: readonly HeldRead<TaskTreeAnswer | { readonly failure: unknown }>[],
): readonly PathsAnswer[] {
  return helds.map((held) => {
    const answer = heldValue(held);

    if (answer !== undefined) return pathsOfAnswer(answer) ?? PATHS_READ.FAILED;

    return held.standing === HELD_STANDING.NEVER_FAILED ? PATHS_READ.FAILED : PATHS_READ.READING;
  });
}

function treeKey(
  taskId: string | undefined,
  workspaceId: string | undefined,
  repository: string | null,
): { taskId: string } | { workspaceId: string; repository: string } | undefined {
  if (taskId !== undefined) return { taskId };

  if (workspaceId === undefined || repository === null) return undefined;

  return { workspaceId, repository };
}

function pathsReads(
  place: Pick<MentionPathsPlace, "taskId" | "workspaceId" | "repository">,
  listed: readonly string[] | undefined,
): readonly PathsRead[] {
  const { taskId, workspaceId, repository } = place;

  if (listed !== undefined && workspaceId !== undefined) {
    return listed.map((each) => ({ repository: each, place: { workspaceId, repository: each } }));
  }

  const key = treeKey(taskId, workspaceId, repository);

  return key === undefined ? [] : [{ repository, place: repositoryReadPlace(key, repository) }];
}

function isRepositoryPaths(answer: PathsAnswer | undefined): answer is readonly RepositoryPath[] {
  return Arr.isArray(answer);
}

function rowsOf(
  place: Pick<MentionPathsPlace, "workspace" | "repository">,
  every: boolean,
  reads: readonly PathsRead[],
  answers: readonly PathsAnswer[],
): readonly MentionCandidate[] | undefined {
  const pathsAt = (at: number): readonly RepositoryPath[] | undefined => {
    const answer = answers[at];

    return isRepositoryPaths(answer) ? answer : undefined;
  };

  if (every) {
    return repositoriesPathCandidates(
      reads.flatMap((read, at) =>
        read.repository === null ? [] : [{ repository: read.repository, paths: pathsAt(at) ?? [] }],
      ),
      place.workspace,
    );
  }

  const paths = pathsAt(0);

  return paths === undefined
    ? undefined
    : pathCandidates(paths, { workspace: place.workspace, repository: place.repository });
}

export function useMentionPathsRead(place: MentionPathsPlace, open: boolean): MentionPathsRead {
  const { taskId, workspace, workspaceId, repository } = place;
  const readAgain = useReadAgain();
  const asking = open ? {} : AT_REST;
  const every = taskId === undefined && place.everyRepository && workspaceId !== undefined;

  const { held: listing, retry: retryListing } = useTransportLiveRead(
    repositoryListQuery(every ? workspaceId : undefined, asking),
  );

  const listedRepositories = heldValue(listing)?.repositories;

  const reads = useMemo(
    () =>
      pathsReads(
        { taskId, workspaceId, repository },
        every ? (listedRepositories?.map((each) => each.fullName) ?? NO_REPOSITORIES) : undefined,
      ),
    [taskId, workspaceId, repository, every, listedRepositories],
  );

  const helds = useReads(reads.map((read) => repositoryPathsQuery(read.place, asking)));
  const answers = useMemo(() => answersOf(helds), [helds]);

  const rows = useMemo(
    () => rowsOf({ workspace, repository }, every, reads, answers),
    [workspace, repository, every, reads, answers],
  );

  const listingFailed = every && listing.standing === HELD_STANDING.NEVER_FAILED;
  const listingReading = every && listing.standing === HELD_STANDING.NEVER;

  const retry = (): void => {
    if (listingFailed) void retryListing();

    reads.forEach((read, at) => {
      if (answers[at] === PATHS_READ.FAILED) {
        void readAgain(repositoryPathsQuery(read.place)).catch(() => undefined);
      }
    });
  };

  return {
    offered: every
      ? listingReading || listingFailed || reads.length > 0
      : repository !== null && reads.length > 0,
    rows,
    reading: listingReading || answers.includes(PATHS_READ.READING),
    failed: listingFailed || answers.includes(PATHS_READ.FAILED),
    retry,
  };
}
