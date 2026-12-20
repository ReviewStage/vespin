import {
  HTTP_METHOD,
  type TaskFollowerWire,
  type UnparsedWireValue,
  unparsedWire,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AccountCallEffects,
  accountCall,
  callAnswered,
  type HostedServiceOptions,
  jsonOf,
} from "./account-call.js";
import { startRefusedAs } from "./agent-client.js";
import type { AgentAgentAnswer } from "./agent-view.js";
import type { LocalAgentRefusal } from "./agent-wire.js";
import { GITHUB_REPOSITORY_TREE_RECURSIVE } from "./contract/github.js";
import { TASK_FILE_QUERY_FLAG } from "./contract/task-files.js";
import {
  DESCRIPTION_ATTACHMENT_REFUSAL,
  descriptionAttachmentTypeSchema,
} from "./description-attachment-wire.js";
import {
  commentReadMarkRequestSchema,
  type DescriptionCommentActionRequest,
  type DescriptionCommentStart,
  descriptionCommentActionRequestSchema,
  descriptionCommentMediaStartSchema,
  descriptionCommentPageStartSchema,
  descriptionCommentStartRequestSchema,
  mediaCommentCountsRequestSchema,
} from "./description-comment-wire.js";
import {
  type DescriptionEditAnswer,
  type DescriptionEditRequest,
  descriptionEditRequestSchema,
} from "./description-edit.js";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import type {
  GitHubRepositoriesAnswer,
  GitHubRepositoryIssueAnswer,
  GitHubRepositoryPullRequestAnswer,
} from "./github-repositories-wire.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { HOSTED_CALL_FAILURE } from "./hosted-failure.js";
import { HOSTED_DEADLINE, type HostedClient, hostedClient } from "./hosted-link.js";
import { imageBodyOf, imageBodyUnread } from "./image-body.js";
import { WRITE_UNTAKEN, type WriteUntaken, writeUntakenOf } from "./keyed-write.js";
import type { LinkPreviewView } from "./link-preview-view.js";
import { LINK_PREVIEW_QUERY } from "./link-preview-wire.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import type { PagePlace, PageVersion } from "./page-wire.js";
import type { ReadMark } from "./read-mark.js";
import {
  commentFilePath,
  descriptionAttachmentPath,
  type RepositoryPlace,
  type SkillsPlace,
} from "./service-paths.js";
import {
  HOSTED_API_ERROR,
  type HostedApiError,
  hostedErrorSchema,
  readServiceAnswer,
} from "./service-wire.js";
import {
  type TaskSectionsWritten,
  type TaskSectionWrite,
  taskSectionWriteSchema,
} from "./task-section-wire.js";
import {
  type DescriptionRevisionAnswer,
  type DescriptionRevisionsAnswer,
  type HeldTaskListAnswer,
  type RepositoryPinsWritten,
  repositoryPinRequestSchema,
  TASK_LIST_ARCHIVED,
  TASK_SKILLS_INSTALLED,
  type Task,
  type TaskBlockRequest,
  type TaskCreateRequest,
  type TaskFileAnswer,
  type TaskFileRequest,
  type TaskParentRequest,
  type TaskRelationChangeRequest,
  type TaskRenameRequest,
  type TaskSkillsAnswer,
  type TaskStanding,
  type TaskStartAnswer,
  type TaskTreeAnswer,
  type TaskTreeRequest,
  type TaskUpdateRequest,
  taskBlockRequestSchema,
  taskCreateRequestSchema,
  taskFileRequestSchema,
  taskParentRequestSchema,
  taskRelationChangeRequestSchema,
  taskRenameRequestSchema,
  taskTreeRequestSchema,
  taskUpdateRequestSchema,
} from "./task-wire.js";
import {
  type BlockCallFailure,
  BROWSER_TAB_RENAMES,
  DESCRIPTION_COMMENT_CALL_FAILURE,
  type FollowerCallFailure,
  type ParentCallFailure,
  PICTURE_KEEP_FAILURE,
  type RelationCallFailure,
  type RepositoryCallFailure,
  type RepositoryListFailure,
  type StartCallFailure,
  TASK_BLOCK_RENAMES,
  TASK_CALL_FAILURE,
  TASK_PARENT_FAILURE,
  TASK_RENAMES,
  type TaskCallFailure,
  type TasksBrowserTabOpenAnswer,
  type TasksBrowserTabOpenParams,
  type TasksCommentAnswer,
  type TasksCommentMarkAnswer,
  type TasksCommentVersionsAnswer,
  type TasksMachinesAnswer,
  type TasksMediaCommentCountsAnswer,
  type TasksPictureAnswer,
  type TasksPictureKeepAnswer,
} from "./tasks-view.js";

export interface TaskStarted {
  readonly task: Task;
  readonly agent?: AgentAgentAnswer;
  readonly txid?: string;
}

export interface TaskWritten {
  readonly task: Task;
  readonly txid?: string;
}

export interface FollowersWritten {
  readonly followers: readonly TaskFollowerWire[];
  readonly txid?: string;
}

export type TaskCallResult<Answer, Failure> =
  | { readonly ok: true; readonly answer: Answer }
  | {
      readonly ok: false;
      readonly failure: Failure;
      readonly localAgentRefusal?: LocalAgentRefusal;
      readonly untaken?: WriteUntaken;
      readonly cause?: FailureFacts;
    };

const UNANSWERED = { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const KEEP_REFUSED = {
  [DESCRIPTION_ATTACHMENT_REFUSAL.TOO_MANY]: PICTURE_KEEP_FAILURE.TOO_MANY,
} as const satisfies Record<
  (typeof DESCRIPTION_ATTACHMENT_REFUSAL)[keyof typeof DESCRIPTION_ATTACHMENT_REFUSAL],
  (typeof PICTURE_KEEP_FAILURE)[keyof typeof PICTURE_KEEP_FAILURE]
>;

const COMMENT_UNANSWERED = { failure: DESCRIPTION_COMMENT_CALL_FAILURE.UNANSWERED } as const;

export type TaskMarks = Pick<TaskUpdateRequest, "pinned" | "pinPosition" | "readMark">;

function succeeded<Answer>(answer: Answer) {
  return { ok: true, answer } as const;
}

const START_NAMED = [
  TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
  TASK_CALL_FAILURE.NOT_FOUND,
  TASK_PARENT_FAILURE.REPOSITORY_DIFFERS,
  TASK_PARENT_FAILURE.HELD,
] as const;

const NOT_FOUND_REFUSAL = {
  [HOSTED_API_ERROR.NOT_FOUND]: TASK_CALL_FAILURE.NOT_FOUND,
} as const;

function writtenOf(changed: { readonly task: Task; readonly txid?: string }): TaskWritten {
  return changed.txid === undefined
    ? { task: changed.task }
    : { task: changed.task, txid: changed.txid };
}

function followersOf(
  changed:
    | { readonly followers: readonly TaskFollowerWire[]; readonly txid?: string }
    | { readonly failure: FollowerCallFailure; readonly cause?: FailureFacts },
): TaskCallResult<FollowersWritten, FollowerCallFailure> {
  if ("failure" in changed) return failedResult(changed);

  return succeeded(
    changed.txid === undefined
      ? { followers: changed.followers }
      : { followers: changed.followers, txid: changed.txid },
  );
}

interface HostedCallFailed {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

function failedFacts(failed: HostedCallFailed): FailureFacts {
  if (failed.cause !== undefined) return failed.cause;
  const renamed = Object.entries(TASK_RENAMES).find(([, spelled]) => spelled === failed.failure);

  return { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: renamed?.[0] ?? failed.failure };
}

function failedAs<Named extends string>(failed: HostedCallFailed, named: readonly Named[]) {
  const failure = named.find((each) => each === failed.failure);

  if (failure !== undefined) return { ok: false, failure } as const;

  return { ...UNANSWERED, cause: failedFacts(failed) };
}

function failedResult<Failure extends string>(failed: {
  readonly failure: Failure;
  readonly cause?: FailureFacts;
}) {
  const { failure, cause } = failed;

  return cause === undefined
    ? ({ ok: false, failure } as const)
    : ({ ok: false, failure, cause } as const);
}

function bareFailure<Failure extends string>(failed: { readonly failure: Failure }) {
  return { failure: failed.failure } as const;
}

function untakenAs(failed: HostedCallFailed) {
  return { ok: false, failure: writeUntakenOf(failedFacts(failed)) } as const;
}

function fileWindowQuery(window: TaskFileRequest):
  | {
      readonly path: string;
      readonly first: string;
      readonly last: string;
      readonly raw?: typeof TASK_FILE_QUERY_FLAG;
      readonly ref?: string;
    }
  | undefined {
  const admitted = Result.getOrUndefined(readEither(taskFileRequestSchema)(window));

  if (admitted === undefined) return undefined;

  return {
    path: admitted.path,
    first: String(admitted.firstLine),
    last: String(admitted.lastLine),
    ...(admitted.raw === true ? { raw: TASK_FILE_QUERY_FLAG } : undefined),
    ...(admitted.ref === undefined ? undefined : { ref: admitted.ref }),
  };
}

const UNTRAVELED = { ok: false, failure: WRITE_UNTAKEN.REFUSED } as const;

function keyedReading(key: string | undefined) {
  return {
    deadline: HOSTED_DEADLINE.USUAL,
    ...(key === undefined ? undefined : { idempotencyKey: key }),
  };
}

function refusedAs<Failure extends TaskCallFailure>(
  payload: UnparsedWireValue,
  named: Readonly<Partial<Record<HostedApiError, Failure>>>,
): TaskCallResult<never, Failure | typeof TASK_CALL_FAILURE.UNANSWERED> {
  const refusal = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));
  const failure = refusal === undefined ? undefined : named[refusal];

  return failure === undefined ? UNANSWERED : { ok: false, failure };
}

export class HostedTaskClient {
  readonly #call: AccountCallEffects;
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    const { credential } = options;
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
    this.#call = accountCall({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  startComment(
    taskId: string,
    request: DescriptionCommentStart,
  ): Effect.Effect<TasksCommentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(descriptionCommentStartRequestSchema)(request),
    );

    if (admitted === undefined) return Effect.succeed(COMMENT_UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.descriptionComments.start, {
        params: { id: taskId },
        body: admitted,
      }),
      (started) => ("failure" in started ? bareFailure(started) : started.body),
    );
  }

  actOnComment(
    taskId: string,
    threadId: string,
    request: DescriptionCommentActionRequest,
  ): Effect.Effect<TasksCommentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(descriptionCommentActionRequestSchema)(request),
    );

    if (admitted === undefined) return Effect.succeed(COMMENT_UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.descriptionComments.act, {
        params: { id: taskId, thread: threadId },
        body: admitted,
      }),
      (acted) => ("failure" in acted ? bareFailure(acted) : acted),
    );
  }

  startMediaComment(
    request: DescriptionCommentStart,
  ): Effect.Effect<TasksCommentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(descriptionCommentMediaStartSchema)(request));

    if (admitted === undefined) return Effect.succeed(COMMENT_UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.mediaComments.start, {
        params: { id: admitted.media.id },
        body: admitted,
      }),
      (started) => ("failure" in started ? bareFailure(started) : started.body),
    );
  }

  startPageComment(
    request: DescriptionCommentStart,
  ): Effect.Effect<TasksCommentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(descriptionCommentPageStartSchema)(request));

    if (admitted === undefined) return Effect.succeed(COMMENT_UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.pageComments.start, {
        params: { id: admitted.page.id },
        body: admitted,
      }),
      (started) => ("failure" in started ? bareFailure(started) : started.body),
    );
  }

  actOnThread(
    threadId: string,
    request: DescriptionCommentActionRequest,
  ): Effect.Effect<TasksCommentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(descriptionCommentActionRequestSchema)(request),
    );

    if (admitted === undefined) return Effect.succeed(COMMENT_UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.mediaComments.act, {
        params: { thread: threadId },
        body: admitted,
      }),
      (acted) => ("failure" in acted ? bareFailure(acted) : acted),
    );
  }

  markCommentRead(
    threadId: string,
    readMark: ReadMark,
  ): Effect.Effect<TasksCommentMarkAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(commentReadMarkRequestSchema)({ readMark }));

    if (admitted === undefined) return Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED });

    return Effect.map(
      hostedCall(this.#hosted.mediaComments.markRead, {
        params: { thread: threadId },
        body: admitted,
      }),
      (marked) => ("failure" in marked ? bareFailure(marked) : marked),
    );
  }

  commentVersions(
    threadId: string,
    entryId: string,
  ): Effect.Effect<TasksCommentVersionsAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.mediaComments.versions, { thread: threadId, entry: entryId }),
      (read) => ("failure" in read ? { failure: TASK_CALL_FAILURE.UNANSWERED } : read),
    );
  }

  mediaCommentCounts(
    ids: readonly string[],
  ): Effect.Effect<TasksMediaCommentCountsAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(mediaCommentCountsRequestSchema)({ ids }));

    if (admitted === undefined) return Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED });

    return Effect.map(hostedCall(this.#hosted.mediaComments.counts, admitted), (counted) =>
      "failure" in counted ? { failure: TASK_CALL_FAILURE.UNANSWERED } : counted,
    );
  }

  readCommentFile(fileId: string): Effect.Effect<TasksPictureAnswer, never, HttpClient.HttpClient> {
    const send = this.#call.send;

    return Effect.gen(function* () {
      const answer = yield* send({ method: HTTP_METHOD.GET, path: commentFilePath(fileId) });

      if (!callAnswered(answer)) return { failure: TASK_CALL_FAILURE.UNANSWERED };

      if (!answer.response.ok) {
        const refused = refusedAs(unparsedWire(yield* jsonOf(answer.response)), NOT_FOUND_REFUSAL);

        return { failure: refused.ok ? TASK_CALL_FAILURE.UNANSWERED : refused.failure };
      }

      const picture = yield* imageBodyOf(answer.response, descriptionAttachmentTypeSchema);

      return picture === undefined || imageBodyUnread(picture)
        ? { failure: TASK_CALL_FAILURE.UNANSWERED }
        : picture;
    });
  }

  list(): Effect.Effect<
    TaskCallResult<HeldTaskListAnswer, typeof TASK_CALL_FAILURE.UNANSWERED>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(this.#hosted.tasks.list, { archived: TASK_LIST_ARCHIVED.INCLUDE }),
      (listed) => ("failure" in listed ? failedAs(listed, []) : succeeded(listed)),
    );
  }

  find(
    workspace: string,
    number: number,
  ): Effect.Effect<TaskCallResult<string, TaskCallFailure>, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.tasks.find, { workspace, number: String(number) }),
      (found) =>
        "failure" in found
          ? failedAs(found, [TASK_CALL_FAILURE.NOT_FOUND])
          : succeeded(found.taskId),
    );
  }

  open(
    taskId: string,
  ): Effect.Effect<TaskCallResult<Task, TaskCallFailure>, never, HttpClient.HttpClient> {
    return Effect.map(hostedCall(this.#hosted.tasks.open, { id: taskId }), (opened) =>
      "failure" in opened
        ? failedAs(opened, [TASK_CALL_FAILURE.NOT_FOUND])
        : succeeded(opened.task),
    );
  }

  edit(
    taskId: string,
    edit: DescriptionEditRequest,
    key?: string,
  ): Effect.Effect<
    TaskCallResult<
      DescriptionEditAnswer,
      | typeof TASK_CALL_FAILURE.UNANSWERED
      | typeof TASK_CALL_FAILURE.NOT_FOUND
      | typeof WRITE_UNTAKEN.ALREADY_WRITTEN
    >,
    never,
    HttpClient.HttpClient
  > {
    const admitted = Result.getOrUndefined(readEither(descriptionEditRequestSchema)(edit));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.tasks.editDescription,
        { params: { id: taskId }, body: admitted },
        keyedReading(key),
      ),
      (edited) =>
        "failure" in edited
          ? failedAs(edited, [TASK_CALL_FAILURE.NOT_FOUND, WRITE_UNTAKEN.ALREADY_WRITTEN])
          : succeeded(edited),
    );
  }

  repositories(
    workspaceId?: string,
  ): Effect.Effect<
    TaskCallResult<GitHubRepositoriesAnswer, RepositoryListFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(
        this.#hosted.github.repositories,
        workspaceId === undefined ? {} : { workspaceId },
      ),
      (listed) => ("failure" in listed ? failedAs(listed, []) : succeeded(listed)),
    );
  }

  setRepository(
    taskId: string,
    repository: string | null,
  ): Effect.Effect<
    TaskCallResult<TaskWritten, RepositoryCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    const admitted = Result.getOrUndefined(readEither(taskUpdateRequestSchema)({ repository }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(this.#update(taskId, admitted), (changed) =>
      "failure" in changed
        ? failedAs(changed, [TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE])
        : succeeded(changed),
    );
  }

  move(
    taskId: string,
    workspaceId: string,
  ): Effect.Effect<TaskCallResult<TaskWritten, TaskCallFailure>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskUpdateRequestSchema)({ workspaceId }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(this.#update(taskId, admitted), (changed) =>
      "failure" in changed
        ? failedAs(changed, [
            TASK_CALL_FAILURE.NOT_FOUND,
            TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
          ])
        : succeeded(changed),
    );
  }

  block(
    taskId: string,
    block: TaskBlockRequest,
  ): Effect.Effect<TaskCallResult<TaskWritten, BlockCallFailure>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskBlockRequestSchema)(block));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.tasks.block,
        { params: { id: taskId }, body: admitted },
        { as: TASK_BLOCK_RENAMES },
      ),
      (changed) => ("failure" in changed ? failedResult(changed) : succeeded(writtenOf(changed))),
    );
  }

  setParent(
    taskId: string,
    parent: TaskParentRequest,
  ): Effect.Effect<TaskCallResult<TaskWritten, ParentCallFailure>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskParentRequestSchema)(parent));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.tasks.parent,
        { params: { id: taskId }, body: admitted },
        { as: TASK_RENAMES },
      ),
      (changed) => ("failure" in changed ? failedResult(changed) : succeeded(writtenOf(changed))),
    );
  }

  changeRelation(
    taskId: string,
    relation: TaskRelationChangeRequest,
  ): Effect.Effect<TaskCallResult<TaskWritten, RelationCallFailure>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskRelationChangeRequestSchema)(relation));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.tasks.relation,
        { params: { id: taskId }, body: admitted },
        { as: TASK_BLOCK_RENAMES },
      ),
      (changed) => ("failure" in changed ? failedResult(changed) : succeeded(writtenOf(changed))),
    );
  }

  follow(
    taskId: string,
  ): Effect.Effect<
    TaskCallResult<FollowersWritten, FollowerCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(hostedCall(this.#hosted.taskFollowers.follow, { id: taskId }), followersOf);
  }

  unfollow(
    taskId: string,
  ): Effect.Effect<
    TaskCallResult<FollowersWritten, FollowerCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(hostedCall(this.#hosted.taskFollowers.unfollow, { id: taskId }), followersOf);
  }

  followerMachines(
    taskId: string,
  ): Effect.Effect<TasksMachinesAnswer, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.taskFollowers.machines, { id: taskId });
  }

  setFollowerMachines(
    taskId: string,
    machines: boolean,
  ): Effect.Effect<
    TaskCallResult<FollowersWritten, FollowerCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(this.#hosted.taskFollowers.setMachines, {
        params: { id: taskId },
        body: { machines },
      }),
      followersOf,
    );
  }

  addFollower(
    taskId: string,
    userId: string,
  ): Effect.Effect<
    TaskCallResult<FollowersWritten, FollowerCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(this.#hosted.taskFollowers.add, { params: { id: taskId }, body: { userId } }),
      followersOf,
    );
  }

  removeFollower(
    taskId: string,
    userId: string,
  ): Effect.Effect<
    TaskCallResult<FollowersWritten, FollowerCallFailure>,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(this.#hosted.taskFollowers.remove, { id: taskId, userId }),
      followersOf,
    );
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  readFile(
    taskId: string,
    window: TaskFileRequest,
  ): Effect.Effect<TaskFileAnswer | undefined, never, HttpClient.HttpClient> {
    const query = fileWindowQuery(window);

    if (query === undefined) return Effect.succeed(undefined);

    return Effect.map(hostedCall(this.#hosted.taskFiles.file, { id: taskId, ...query }), (read) =>
      "failure" in read ? undefined : read,
    );
  }

  linkPreview(
    url: string,
    workspaceId?: string,
  ): Effect.Effect<LinkPreviewView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.linkPreviews.read, {
        [LINK_PREVIEW_QUERY.URL]: url,
        ...(workspaceId === undefined
          ? undefined
          : { [LINK_PREVIEW_QUERY.WORKSPACE]: workspaceId }),
      }),
      (answer): LinkPreviewView =>
        "failure" in answer ? { ...answer, failure: HOSTED_CALL_FAILURE.UNANSWERED } : answer,
    );
  }

  readRepositoryFile(
    place: RepositoryPlace,
    window: TaskFileRequest,
  ): Effect.Effect<TaskFileAnswer | undefined, never, HttpClient.HttpClient> {
    const query = fileWindowQuery(window);

    if (query === undefined) return Effect.succeed(undefined);

    return Effect.map(
      hostedCall(this.#hosted.github.repositoryFile, { ...place, ...query }),
      (read) => ("failure" in read ? undefined : read),
    );
  }

  readTree(
    taskId: string,
    folder: TaskTreeRequest,
  ): Effect.Effect<TaskTreeAnswer | undefined, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskTreeRequestSchema)(folder));

    if (admitted === undefined) return Effect.succeed(undefined);

    return Effect.map(
      hostedCall(this.#hosted.taskFiles.tree, {
        id: taskId,
        ...(admitted.path === "" ? undefined : { path: admitted.path }),
        ...(admitted.recursive === true ? { recursive: TASK_FILE_QUERY_FLAG } : undefined),
      }),
      (listed) => ("failure" in listed ? undefined : listed),
    );
  }

  readSkills(
    taskId: string,
  ): Effect.Effect<TaskSkillsAnswer | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.taskFiles.skills, { id: taskId, installed: TASK_SKILLS_INSTALLED }),
      (read) => ("failure" in read ? undefined : read),
    );
  }

  readRepositoryTree(
    place: RepositoryPlace,
    folder: TaskTreeRequest,
  ): Effect.Effect<TaskTreeAnswer | undefined, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskTreeRequestSchema)(folder));

    if (admitted === undefined) return Effect.succeed(undefined);

    return Effect.map(
      hostedCall(this.#hosted.github.repositoryTree, {
        ...place,
        ...(admitted.path === "" ? undefined : { path: admitted.path }),
        ...(admitted.recursive === true
          ? { recursive: GITHUB_REPOSITORY_TREE_RECURSIVE }
          : undefined),
      }),
      (listed) => ("failure" in listed ? undefined : listed),
    );
  }

  readRepositorySkills(
    place: SkillsPlace,
  ): Effect.Effect<TaskSkillsAnswer | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.github.repositorySkills, {
        ...place,
        installed: TASK_SKILLS_INSTALLED,
      }),
      (read) => ("failure" in read ? undefined : read),
    );
  }

  readRepositoryPullRequest(
    place: RepositoryPlace,
    number: number,
  ): Effect.Effect<GitHubRepositoryPullRequestAnswer | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.github.repositoryPullRequest, { ...place, number: String(number) }),
      (read) => ("failure" in read ? undefined : read),
    );
  }

  readRepositoryIssue(
    place: RepositoryPlace,
    number: number,
  ): Effect.Effect<GitHubRepositoryIssueAnswer | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.github.repositoryIssue, { ...place, number: String(number) }),
      (read) => ("failure" in read ? undefined : read),
    );
  }

  openBrowserTab(
    params: TasksBrowserTabOpenParams,
  ): Effect.Effect<TasksBrowserTabOpenAnswer, never, HttpClient.HttpClient> {
    const { agentId, address } = params;

    return Effect.map(
      hostedCall(
        this.#hosted.agentBrowserTabs.agentOpen,
        { params: { id: agentId }, body: { address } },
        { as: BROWSER_TAB_RENAMES, deadline: HOSTED_DEADLINE.BROWSER_OPEN },
      ),
      (opened): TasksBrowserTabOpenAnswer => ("failure" in opened ? bareFailure(opened) : opened),
    );
  }

  readRevisions(
    taskId: string,
    before?: number,
  ): Effect.Effect<DescriptionRevisionsAnswer | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.tasks.descriptionRevisions, {
        id: taskId,
        ...(before === undefined ? undefined : { before: String(before) }),
      }),
      (page) => ("failure" in page ? undefined : page),
    );
  }

  readRevision(
    taskId: string,
    seq: number,
  ): Effect.Effect<
    DescriptionRevisionAnswer["revision"] | undefined,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(this.#hosted.tasks.descriptionRevision, { id: taskId, seq: String(seq) }),
      (answer) => ("failure" in answer ? undefined : answer.revision),
    );
  }

  readPicture(
    taskId: string,
    attachmentId: string,
  ): Effect.Effect<TasksPictureAnswer, never, HttpClient.HttpClient> {
    const send = this.#call.send;

    return Effect.gen(function* () {
      const answer = yield* send({
        method: HTTP_METHOD.GET,
        path: descriptionAttachmentPath(taskId, attachmentId),
      });

      if (!callAnswered(answer)) return { failure: TASK_CALL_FAILURE.UNANSWERED };

      if (!answer.response.ok) {
        const refused = refusedAs(unparsedWire(yield* jsonOf(answer.response)), NOT_FOUND_REFUSAL);

        return { failure: refused.ok ? TASK_CALL_FAILURE.UNANSWERED : refused.failure };
      }

      const picture = yield* imageBodyOf(answer.response, descriptionAttachmentTypeSchema);

      return picture === undefined || imageBodyUnread(picture)
        ? { failure: TASK_CALL_FAILURE.UNANSWERED }
        : picture;
    });
  }

  keepPicture(
    taskId: string,
    picture: string,
  ): Effect.Effect<TasksPictureKeepAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.taskFiles.keepPicture, { params: { id: taskId }, body: { picture } }),
      (kept): TasksPictureKeepAnswer => {
        if ("failure" in kept) return bareFailure(kept);

        return "id" in kept.body
          ? { id: kept.body.id }
          : { failure: KEEP_REFUSED[kept.body.refused] };
      },
    );
  }

  readPageVersion(
    place: PagePlace,
    pageId: string,
    version: number,
  ): Effect.Effect<PageVersion | undefined, never, HttpClient.HttpClient> {
    const named = { page: pageId, version: String(version) };

    const read =
      "taskId" in place
        ? hostedCall(this.#hosted.taskFiles.page, { id: place.taskId, ...named })
        : hostedCall(this.#hosted.agentPages.version, { id: place.agentId, ...named });

    return Effect.map(read, (answer) => ("failure" in answer ? undefined : answer.page));
  }

  readNewestPage(
    place: { readonly taskId: string },
    pageId: string,
  ): Effect.Effect<PageVersion | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.taskFiles.newestPage, { id: place.taskId, page: pageId }),
      (read) => ("failure" in read ? undefined : read.page),
    );
  }

  restore(
    taskId: string,
    seq: number,
    key?: string,
  ): Effect.Effect<
    TaskCallResult<
      { readonly task: Task; readonly txid: string | undefined },
      | typeof TASK_CALL_FAILURE.UNANSWERED
      | typeof TASK_CALL_FAILURE.NOT_FOUND
      | typeof WRITE_UNTAKEN.ALREADY_WRITTEN
    >,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(
        this.#hosted.tasks.restoreDescription,
        { id: taskId, seq: String(seq) },
        keyedReading(key),
      ),
      (restored) =>
        "failure" in restored
          ? failedAs(restored, [TASK_CALL_FAILURE.NOT_FOUND, WRITE_UNTAKEN.ALREADY_WRITTEN])
          : succeeded({ task: restored.task, txid: restored.txid }),
    );
  }

  delete(
    taskId: string,
  ): Effect.Effect<{ readonly txid?: string } | undefined, never, HttpClient.HttpClient> {
    return Effect.map(hostedCall(this.#hosted.tasks.delete, { id: taskId }), (answer) => {
      if ("failure" in answer) return undefined;

      return answer.txid === undefined ? {} : { txid: answer.txid };
    });
  }

  rename(
    taskId: string,
    request: TaskRenameRequest,
    key?: string,
  ): Effect.Effect<TaskCallResult<TaskWritten, WriteUntaken>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskRenameRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNTRAVELED);

    return Effect.map(this.#update(taskId, admitted, key), (changed) =>
      "failure" in changed ? untakenAs(changed) : succeeded(changed),
    );
  }

  setStanding(
    taskId: string,
    standing: TaskStanding & Pick<TaskUpdateRequest, "stopAgents">,
    key?: string,
  ): Effect.Effect<TaskCallResult<TaskWritten, WriteUntaken>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskUpdateRequestSchema)(standing));

    if (admitted === undefined) return Effect.succeed(UNTRAVELED);

    return Effect.map(this.#update(taskId, admitted, key), (changed) =>
      "failure" in changed ? untakenAs(changed) : succeeded(changed),
    );
  }

  mark(
    taskId: string,
    marks: TaskMarks,
    key?: string,
  ): Effect.Effect<TaskCallResult<TaskWritten, WriteUntaken>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskUpdateRequestSchema)(marks));

    if (admitted === undefined) return Effect.succeed(UNTRAVELED);

    return Effect.map(this.#update(taskId, admitted, key), (changed) =>
      "failure" in changed ? untakenAs(changed) : succeeded(changed),
    );
  }

  #update(taskId: string, changes: TaskUpdateRequest, key?: string) {
    return Effect.map(
      hostedCall(
        this.#hosted.tasks.update,
        { params: { id: taskId }, body: changes },
        {
          as: TASK_RENAMES,
          deadline: HOSTED_DEADLINE.USUAL,
          ...(key === undefined ? undefined : { idempotencyKey: key }),
        },
      ),
      (changed) => ("failure" in changed ? changed : writtenOf(changed)),
    );
  }

  pinRepository(
    repository: string,
    pinned: boolean,
    key?: string,
  ): Effect.Effect<
    TaskCallResult<RepositoryPinsWritten, WriteUntaken>,
    never,
    HttpClient.HttpClient
  > {
    const asked = Result.getOrUndefined(
      readEither(repositoryPinRequestSchema)({ repository, pinned }),
    );

    if (asked === undefined) return Effect.succeed(UNTRAVELED);

    return Effect.map(
      hostedCall(this.#hosted.repositoryPins.set, asked, keyedReading(key)),
      (pinned) => ("failure" in pinned ? untakenAs(pinned) : succeeded(pinned)),
    );
  }

  writeTaskSection(
    write: TaskSectionWrite,
    key?: string,
  ): Effect.Effect<
    TaskCallResult<TaskSectionsWritten, WriteUntaken>,
    never,
    HttpClient.HttpClient
  > {
    const asked = Result.getOrUndefined(readEither(taskSectionWriteSchema)(write));

    if (asked === undefined) return Effect.succeed(UNTRAVELED);

    return Effect.map(
      hostedCall(this.#hosted.taskSections.write, asked, keyedReading(key)),
      (written) => ("failure" in written ? untakenAs(written) : succeeded(written)),
    );
  }

  create(
    request: TaskCreateRequest,
    key?: string,
  ): Effect.Effect<TaskCallResult<TaskStarted, StartCallFailure>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(taskCreateRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);
    const deadline = admitted.agent === undefined ? HOSTED_DEADLINE.USUAL : HOSTED_DEADLINE.START;

    const reading = {
      as: TASK_RENAMES,
      deadline,
      ...(key === undefined ? undefined : { idempotencyKey: key }),
    };

    return Effect.map(hostedCall(this.#hosted.tasks.create, admitted, reading), (started) =>
      "failure" in started
        ? {
            ...failedAs(started, START_NAMED),
            untaken: writeUntakenOf(failedFacts(started)),
          }
        : succeeded(taskStartedOf(started.body)),
    );
  }
}

function taskStartedOf(started: TaskStartAnswer): TaskStarted {
  const written = started.txid === undefined ? {} : { txid: started.txid };

  if (started.agent !== undefined) {
    return { task: started.task, agent: { agent: started.agent }, ...written };
  }

  if (started.agentRefusal !== undefined) {
    return { task: started.task, agent: startRefusedAs(started.agentRefusal), ...written };
  }

  return { task: started.task, ...written };
}
