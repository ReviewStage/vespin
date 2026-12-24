import {
  FILE_VIEWED_STATE,
  type FileViewedState,
  MERGE_METHOD,
  type MergeMethod,
  PULL_REQUEST_REFUSAL,
  PULL_REQUEST_WRITE_BOUNDS,
  type PullRequestRefusal,
  type PullRequestReviewerRef,
  REVIEW_COMMENT_MODE,
  REVIEW_COMMENT_SIDE,
  REVIEW_EVENT,
  REVIEWER_KIND,
  type ReviewCommentMode,
  type ReviewCommentSide,
  type ReviewEvent,
} from "@repo/features/pull-request-write-wire";
import type {
  GitHubFailure,
  GitHubUnavailable,
  GitHubUnreadable,
  GraphqlVariable,
} from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Data, Effect, Match, Schema } from "effect";
import type { GitHubBearer } from "./github-app.js";
import { TASK_TICK, tickTaskItem } from "./task-items.js";

class GitHubTokenRefused extends Data.TaggedError("GitHubTokenRefused") {
  override get message(): string {
    return "GitHub refused the member's token";
  }
}

class GitHubWriteRefused extends Data.TaggedError("GitHubWriteRefused")<{
  readonly words: string;
  readonly reason?: PullRequestRefusal;
}> {
  override get message(): string {
    return "GitHub refused the change";
  }
}

export type GitHubWriteFailure =
  | GitHubTokenRefused
  | GitHubWriteRefused
  | GitHubUnavailable
  | GitHubUnreadable;

const RATE_LIMITED = "GitHub is limiting how often this can be done; try again in a few minutes.";

function refusalOf(messages: readonly string[]): GitHubWriteRefused {
  return new GitHubWriteRefused({
    words: messages.join(" ").slice(0, PULL_REQUEST_WRITE_BOUNDS.MAX_REFUSAL_CHARS),
  });
}

function writeFailureOf(failure: GitHubFailure): GitHubWriteFailure {
  return Match.value(failure).pipe(
    Match.tag("GitHubUnauthorized", (): GitHubWriteFailure => new GitHubTokenRefused()),
    Match.tag("GitHubUnavailable", "GitHubUnreadable", (left): GitHubWriteFailure => left),
    Match.tag("GitHubRateLimited", (): GitHubWriteFailure => refusalOf([RATE_LIMITED])),
    Match.orElse((refused): GitHubWriteFailure => refusalOf([refused.message])),
  );
}

const githubWrite = <A>(
  bearer: GitHubBearer,
  document: string,
  variables: Readonly<Record<string, GraphqlVariable>>,
  data: Schema.Decoder<A>,
): Effect.Effect<A, GitHubWriteFailure> =>
  Effect.mapError(bearer.client.graphql(document, variables, data), writeFailureOf);

const NODE_ID_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { id } }
}`;

const NodeIdSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({ pullRequest: Schema.NullOr(Schema.Struct({ id: Schema.String })) }),
  ),
});

const NOT_RESOLVED = "Could not resolve to a pull request your GitHub account can see.";

export const pullRequestNodeId = /* @__PURE__ */ Effect.fn("web/pullRequestNodeId")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.fn.Return<string, GitHubWriteFailure> {
  const { owner, repo: name } = repositoryParts(fullName);
  const read = yield* githubWrite(bearer, NODE_ID_QUERY, { owner, name, number }, NodeIdSchema);
  const id = read.repository?.pullRequest?.id;

  if (id === undefined) return yield* refusalOf([NOT_RESOLVED]);

  return id;
});

const READY_FOR_REVIEW_MUTATION = `mutation($id: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } }
}`;

const CONVERT_TO_DRAFT_MUTATION = `mutation($id: ID!) {
  convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } }
}`;

export const setPullRequestDraft = /* @__PURE__ */ Effect.fn("web/setPullRequestDraft")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  draft: boolean,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(
    bearer,
    draft ? CONVERT_TO_DRAFT_MUTATION : READY_FOR_REVIEW_MUTATION,
    { id: pullRequestId },
    Schema.Unknown,
  );
});

const GRAPHQL_REVIEW_EVENT = {
  [REVIEW_EVENT.COMMENT]: "COMMENT",
  [REVIEW_EVENT.APPROVE]: "APPROVE",
  [REVIEW_EVENT.REQUEST_CHANGES]: "REQUEST_CHANGES",
} as const satisfies Record<ReviewEvent, string>;

const PENDING_REVIEWS_READ = 10;

const PENDING_REVIEW_QUERY = `query($id: ID!) {
  node(id: $id) {
    ... on PullRequest {
      reviews(states: PENDING, first: ${PENDING_REVIEWS_READ}) { nodes { id viewerDidAuthor commit { oid } } }
    }
  }
}`;

const PendingReviewsSchema = Schema.Struct({
  node: Schema.Struct({
    reviews: Schema.Struct({
      nodes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          viewerDidAuthor: Schema.Boolean,
          commit: Schema.optionalKey(Schema.NullOr(Schema.Struct({ oid: Schema.String }))),
        }),
      ),
    }),
  }),
});

const SUBMIT_PENDING_REVIEW_MUTATION = `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
  submitPullRequestReview(input: { pullRequestReviewId: $id, event: $event, body: $body }) {
    pullRequestReview { id }
  }
}`;

const ADD_REVIEW_MUTATION = `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
  addPullRequestReview(input: { pullRequestId: $id, event: $event, body: $body }) {
    pullRequestReview { id }
  }
}`;

const ownPendingReview = (bearer: GitHubBearer, pullRequestId: string) =>
  Effect.map(
    githubWrite(bearer, PENDING_REVIEW_QUERY, { id: pullRequestId }, PendingReviewsSchema),
    (pending) => pending.node.reviews.nodes.find((node) => node.viewerDidAuthor),
  );

export const submitPullRequestReview = /* @__PURE__ */ Effect.fn("web/submitPullRequestReview")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
    review: { readonly event: ReviewEvent; readonly body: string },
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    const own = yield* ownPendingReview(bearer, pullRequestId);
    const event = GRAPHQL_REVIEW_EVENT[review.event];
    const body = review.body.trim() === "" ? {} : { body: review.body };
    yield* githubWrite(
      bearer,
      own === undefined ? ADD_REVIEW_MUTATION : SUBMIT_PENDING_REVIEW_MUTATION,
      { id: own?.id ?? pullRequestId, event, ...body },
      Schema.Unknown,
    );
  },
);

const githubRestWrite = (
  request: Effect.Effect<unknown, GitHubFailure>,
): Effect.Effect<void, GitHubWriteFailure> =>
  request.pipe(Effect.asVoid, Effect.mapError(writeFailureOf));

export const setReviewRequested = /* @__PURE__ */ Effect.fn("web/setReviewRequested")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  reviewer: PullRequestReviewerRef,
  requested: boolean,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const asked = {
    ...repositoryParts(fullName),
    pull_number: number,
    ...(reviewer.kind === REVIEWER_KIND.TEAM
      ? { team_reviewers: [reviewer.name] }
      : { reviewers: [reviewer.name] }),
  };

  yield* githubRestWrite(
    requested
      ? bearer.client.request(
          "POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers",
          asked,
        )
      : bearer.client.request(
          "DELETE /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers",
          {
            ...asked,
            reviewers: "reviewers" in asked ? asked.reviewers : [],
          },
        ),
  );
});

export const setLabeled = /* @__PURE__ */ Effect.fn("web/setLabeled")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  label: string,
  labeled: boolean,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const issue = { ...repositoryParts(fullName), issue_number: number };
  yield* githubRestWrite(
    labeled
      ? bearer.client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", {
          ...issue,
          labels: [label],
        })
      : bearer.client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}", {
          ...issue,
          name: label,
        }),
  );
});

const THREAD_PULL_REQUEST_QUERY = `query($id: ID!) {
  node(id: $id) { ... on PullRequestReviewThread { pullRequest { id } } }
}`;

const ThreadPullRequestSchema = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
    }),
  ),
});

const NOT_THIS_THREAD = "Could not resolve to a review thread on this pull request.";

const threadOnPullRequest = /* @__PURE__ */ Effect.fnUntraced(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  threadId: string,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const read = yield* githubWrite(
    bearer,
    THREAD_PULL_REQUEST_QUERY,
    { id: threadId },
    ThreadPullRequestSchema,
  );

  if (read.node?.pullRequest?.id !== pullRequestId) return yield* refusalOf([NOT_THIS_THREAD]);
});

const REPLY_MUTATION = `mutation($id: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) {
    comment { id }
  }
}`;

const RESOLVE_MUTATION = `mutation($id: ID!) {
  resolveReviewThread(input: { threadId: $id }) { thread { isResolved } }
}`;

const UNRESOLVE_MUTATION = `mutation($id: ID!) {
  unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } }
}`;

export const replyToReviewThread = /* @__PURE__ */ Effect.fn("web/replyToReviewThread")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  reply: { readonly threadId: string; readonly body: string },
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* threadOnPullRequest(bearer, pullRequestId, reply.threadId);
  yield* githubWrite(
    bearer,
    REPLY_MUTATION,
    { id: reply.threadId, body: reply.body },
    Schema.Unknown,
  );
});

export const setReviewThreadResolved = /* @__PURE__ */ Effect.fn("web/setReviewThreadResolved")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
    threadId: string,
    resolved: boolean,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    yield* threadOnPullRequest(bearer, pullRequestId, threadId);
    yield* githubWrite(
      bearer,
      resolved ? RESOLVE_MUTATION : UNRESOLVE_MUTATION,
      { id: threadId },
      Schema.Unknown,
    );
  },
);

const GRAPHQL_MERGE_METHOD = {
  [MERGE_METHOD.MERGE]: "MERGE",
  [MERGE_METHOD.SQUASH]: "SQUASH",
  [MERGE_METHOD.REBASE]: "REBASE",
} as const satisfies Record<MergeMethod, string>;

const MERGE_MUTATION = `mutation($id: ID!, $mergeMethod: PullRequestMergeMethod!, $head: GitObjectID!) {
  mergePullRequest(input: { pullRequestId: $id, mergeMethod: $mergeMethod, expectedHeadOid: $head }) {
    pullRequest { merged }
  }
}`;

export const mergePullRequest = /* @__PURE__ */ Effect.fn("web/mergePullRequest")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  method: MergeMethod,
  headSha: string,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(
    bearer,
    MERGE_MUTATION,
    { id: pullRequestId, mergeMethod: GRAPHQL_MERGE_METHOD[method], head: headSha },
    Schema.Unknown,
  );
});

export const mergePullRequestPastRules = /* @__PURE__ */ Effect.fn("web/mergePullRequestPastRules")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
    number: number,
    method: MergeMethod,
    headSha: string,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    yield* githubRestWrite(
      bearer.client.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge", {
        ...repositoryParts(fullName),
        pull_number: number,
        merge_method: method,
        sha: headSha,
      }),
    );
  },
);

const ENABLE_AUTO_MERGE_MUTATION = `mutation($id: ID!, $mergeMethod: PullRequestMergeMethod, $head: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $mergeMethod, expectedHeadOid: $head }) {
    clientMutationId
  }
}`;

const DISABLE_AUTO_MERGE_MUTATION = `mutation($id: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId }
}`;

interface AutoMerge {
  readonly method: MergeMethod | undefined;
  readonly headSha: string;
}

export const setAutoMerge = /* @__PURE__ */ Effect.fn("web/setAutoMerge")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  autoMerge: AutoMerge | undefined,
): Effect.fn.Return<void, GitHubWriteFailure> {
  if (autoMerge === undefined) {
    yield* githubWrite(bearer, DISABLE_AUTO_MERGE_MUTATION, { id: pullRequestId }, Schema.Unknown);

    return;
  }

  yield* githubWrite(
    bearer,
    ENABLE_AUTO_MERGE_MUTATION,
    {
      id: pullRequestId,
      head: autoMerge.headSha,
      ...(autoMerge.method === undefined
        ? undefined
        : { mergeMethod: GRAPHQL_MERGE_METHOD[autoMerge.method] }),
    },
    Schema.Unknown,
  );
});

const DEQUEUE_MUTATION = `mutation($id: ID!) {
  dequeuePullRequest(input: { id: $id }) { clientMutationId }
}`;

export const takeOutOfMergeQueue = /* @__PURE__ */ Effect.fn("web/takeOutOfMergeQueue")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(bearer, DEQUEUE_MUTATION, { id: pullRequestId }, Schema.Unknown);
});

const COMMENT_MUTATION = `mutation($id: ID!, $body: String!) {
  addComment(input: { subjectId: $id, body: $body }) { commentEdge { node { id } } }
}`;

export const commentOnPullRequest = /* @__PURE__ */ Effect.fn("web/commentOnPullRequest")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
    body: string,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    yield* githubWrite(bearer, COMMENT_MUTATION, { id: pullRequestId, body }, Schema.Unknown);
  },
);

const GRAPHQL_DIFF_SIDE = {
  [REVIEW_COMMENT_SIDE.LEFT]: "LEFT",
  [REVIEW_COMMENT_SIDE.RIGHT]: "RIGHT",
} as const satisfies Record<ReviewCommentSide, string>;

export interface LineComment {
  readonly mode: ReviewCommentMode;
  readonly path: string;
  readonly line: number;
  readonly side: ReviewCommentSide;
  readonly startLine?: number;
  readonly startSide?: ReviewCommentSide;
  readonly body: string;
  readonly headSha: string;
}

const THREAD_VARIABLES =
  "$path: String!, $body: String!, $line: Int!, $side: DiffSide!, $startLine: Int, $startSide: DiffSide";

const THREAD_FIELDS =
  "path: $path, body: $body, line: $line, side: $side, startLine: $startLine, startSide: $startSide";

const SINGLE_COMMENT_MUTATION = `mutation($id: ID!, $commit: GitObjectID!, ${THREAD_VARIABLES}) {
  addPullRequestReview(input: { pullRequestId: $id, commitOID: $commit, event: COMMENT, threads: [{ ${THREAD_FIELDS} }] }) {
    pullRequestReview { id }
  }
}`;

const START_REVIEW_MUTATION = `mutation($id: ID!, $commit: GitObjectID!, ${THREAD_VARIABLES}) {
  addPullRequestReview(input: { pullRequestId: $id, commitOID: $commit, threads: [{ ${THREAD_FIELDS} }] }) {
    pullRequestReview { id }
  }
}`;

const REVIEW_THREAD_MUTATION = `mutation($review: ID!, ${THREAD_VARIABLES}) {
  addPullRequestReviewThread(input: { pullRequestReviewId: $review, ${THREAD_FIELDS} }) { thread { id } }
}`;

function threadVariables(comment: LineComment) {
  return {
    path: comment.path,
    body: comment.body,
    line: comment.line,
    side: GRAPHQL_DIFF_SIDE[comment.side],
    ...(comment.startLine === undefined ? undefined : { startLine: comment.startLine }),
    ...(comment.startSide === undefined
      ? undefined
      : { startSide: GRAPHQL_DIFF_SIDE[comment.startSide] }),
  };
}

const PENDING_ON_OTHER_COMMIT =
  "Your pending review was started on another commit. Submit or discard it, then refresh changes to comment on these lines.";

export const addLineComment = /* @__PURE__ */ Effect.fn("web/addLineComment")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  comment: LineComment,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const thread = threadVariables(comment);

  if (comment.mode === REVIEW_COMMENT_MODE.SINGLE) {
    yield* githubWrite(
      bearer,
      SINGLE_COMMENT_MUTATION,
      { id: pullRequestId, commit: comment.headSha, ...thread },
      Schema.Unknown,
    );

    return;
  }

  const own = yield* ownPendingReview(bearer, pullRequestId);

  if (own === undefined) {
    yield* githubWrite(
      bearer,
      START_REVIEW_MUTATION,
      { id: pullRequestId, commit: comment.headSha, ...thread },
      Schema.Unknown,
    );

    return;
  }

  const started = own.commit?.oid;

  if (started !== undefined && started !== comment.headSha) {
    return yield* refusalOf([PENDING_ON_OTHER_COMMIT]);
  }

  yield* githubWrite(bearer, REVIEW_THREAD_MUTATION, { review: own.id, ...thread }, Schema.Unknown);
});

const DISCARD_REVIEW_MUTATION = `mutation($id: ID!) {
  deletePullRequestReview(input: { pullRequestReviewId: $id }) { pullRequestReview { id } }
}`;

const NO_PENDING_REVIEW = "You have no pending review on this pull request.";

export const discardPendingReview = /* @__PURE__ */ Effect.fn("web/discardPendingReview")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    const own = yield* ownPendingReview(bearer, pullRequestId);

    if (own === undefined) return yield* refusalOf([NO_PENDING_REVIEW]);
    yield* githubWrite(bearer, DISCARD_REVIEW_MUTATION, { id: own.id }, Schema.Unknown);
  },
);

const REVIEW_COMMENT_QUERY = `query($id: ID!) {
  node(id: $id) {
    ... on PullRequestReviewComment { viewerDidAuthor state pullRequest { id } }
  }
}`;

const ReviewCommentSchema = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      viewerDidAuthor: Schema.optionalKey(Schema.Boolean),
      state: Schema.optionalKey(Schema.String),
      pullRequest: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
    }),
  ),
});

const NOT_OWN_PENDING_COMMENT =
  "That comment is not one of your pending review's on this pull request.";

const ownPendingComment = /* @__PURE__ */ Effect.fn("web/ownPendingComment")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  commentId: string,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const read = yield* githubWrite(
    bearer,
    REVIEW_COMMENT_QUERY,
    { id: commentId },
    ReviewCommentSchema,
  );

  const comment = read.node;

  const own =
    comment?.viewerDidAuthor === true &&
    comment.state === "PENDING" &&
    comment.pullRequest?.id === pullRequestId;

  if (!own) return yield* refusalOf([NOT_OWN_PENDING_COMMENT]);
});

const EDIT_REVIEW_COMMENT_MUTATION = `mutation($id: ID!, $body: String!) {
  updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) {
    pullRequestReviewComment { id }
  }
}`;

const DELETE_REVIEW_COMMENT_MUTATION = `mutation($id: ID!) {
  deletePullRequestReviewComment(input: { id: $id }) { pullRequestReview { id } }
}`;

export const editPendingComment = /* @__PURE__ */ Effect.fn("web/editPendingComment")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  comment: { readonly commentId: string; readonly body: string },
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* ownPendingComment(bearer, pullRequestId, comment.commentId);
  yield* githubWrite(
    bearer,
    EDIT_REVIEW_COMMENT_MUTATION,
    { id: comment.commentId, body: comment.body },
    Schema.Unknown,
  );
});

export const deletePendingComment = /* @__PURE__ */ Effect.fn("web/deletePendingComment")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
    commentId: string,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    yield* ownPendingComment(bearer, pullRequestId, commentId);
    yield* githubWrite(bearer, DELETE_REVIEW_COMMENT_MUTATION, { id: commentId }, Schema.Unknown);
  },
);

const CLOSE_MUTATION = `mutation($id: ID!) {
  closePullRequest(input: { pullRequestId: $id }) { pullRequest { state } }
}`;

const REOPEN_MUTATION = `mutation($id: ID!) {
  reopenPullRequest(input: { pullRequestId: $id }) { pullRequest { state } }
}`;

export const setPullRequestOpen = /* @__PURE__ */ Effect.fn("web/setPullRequestOpen")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  open: boolean,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(
    bearer,
    open ? REOPEN_MUTATION : CLOSE_MUTATION,
    { id: pullRequestId },
    Schema.Unknown,
  );
});

const TITLE_MUTATION = `mutation($id: ID!, $title: String!) {
  updatePullRequest(input: { pullRequestId: $id, title: $title }) { pullRequest { title } }
}`;

export const setPullRequestTitle = /* @__PURE__ */ Effect.fn("web/setPullRequestTitle")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  title: string,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(bearer, TITLE_MUTATION, { id: pullRequestId, title }, Schema.Unknown);
});

const DESCRIPTION_QUERY = `query($id: ID!) {
  node(id: $id) { ... on PullRequest { body } }
}`;

const DescriptionSchema = Schema.Struct({
  node: Schema.NullOr(Schema.Struct({ body: Schema.optionalKey(Schema.String) })),
});

const DESCRIPTION_MUTATION = `mutation($id: ID!, $body: String!) {
  updatePullRequest(input: { pullRequestId: $id, body: $body }) { pullRequest { id } }
}`;

const DESCRIPTION_CHANGED =
  "The description changed on GitHub since you opened it. Reload it to see the change before saving yours.";

function comparable(body: string): string {
  return body.replaceAll("\r\n", "\n");
}

export interface DescriptionEdit {
  readonly body: string;
  readonly expectedBody: string;
}

export const setPullRequestDescription = /* @__PURE__ */ Effect.fn("web/setPullRequestDescription")(
  function* (
    bearer: GitHubBearer,
    pullRequestId: string,
    edit: DescriptionEdit,
  ): Effect.fn.Return<void, GitHubWriteFailure> {
    const read = yield* githubWrite(
      bearer,
      DESCRIPTION_QUERY,
      { id: pullRequestId },
      DescriptionSchema,
    );

    if (read.node === null) return yield* refusalOf([NOT_RESOLVED]);

    if (comparable(read.node.body ?? "") !== comparable(edit.expectedBody)) {
      return yield* new GitHubWriteRefused({
        words: DESCRIPTION_CHANGED,
        reason: PULL_REQUEST_REFUSAL.DESCRIPTION_CHANGED,
      });
    }

    yield* githubWrite(
      bearer,
      DESCRIPTION_MUTATION,
      { id: pullRequestId, body: edit.body },
      Schema.Unknown,
    );
  },
);

const SUBJECT_PULL_REQUEST_QUERY = `query($id: ID!) {
  node(id: $id) {
    ... on PullRequest { id }
    ... on IssueComment { issue { id } }
    ... on PullRequestReview { pullRequest { id } }
    ... on PullRequestReviewComment { pullRequest { id } }
  }
}`;

const NodeIdOfSchema = Schema.optionalKey(Schema.Struct({ id: Schema.String }));

const SubjectPullRequestSchema = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      issue: NodeIdOfSchema,
      pullRequest: NodeIdOfSchema,
    }),
  ),
});

const NOT_THIS_SUBJECT = "Could not resolve to a comment on this pull request.";

const ADD_REACTION_MUTATION = `mutation($id: ID!, $content: ReactionContent!) {
  addReaction(input: { subjectId: $id, content: $content }) { reaction { content } }
}`;

const REMOVE_REACTION_MUTATION = `mutation($id: ID!, $content: ReactionContent!) {
  removeReaction(input: { subjectId: $id, content: $content }) { reaction { content } }
}`;

export const reactOnPullRequest = /* @__PURE__ */ Effect.fn("web/reactOnPullRequest")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  reaction: { readonly subject: string; readonly content: string; readonly add: boolean },
): Effect.fn.Return<void, GitHubWriteFailure> {
  const { subject, content, add } = reaction;

  const read = yield* githubWrite(
    bearer,
    SUBJECT_PULL_REQUEST_QUERY,
    { id: subject },
    SubjectPullRequestSchema,
  );

  const node = read.node;
  const on = node?.pullRequest?.id ?? node?.issue?.id ?? node?.id;

  if (on !== pullRequestId) return yield* refusalOf([NOT_THIS_SUBJECT]);
  yield* githubWrite(
    bearer,
    add ? ADD_REACTION_MUTATION : REMOVE_REACTION_MUTATION,
    { id: subject, content },
    Schema.Unknown,
  );
});

const TICK_SUBJECT_QUERY = `query($id: ID!) {
  node(id: $id) {
    __typename
    ... on PullRequest { id body }
    ... on IssueComment { body issue { id } }
    ... on PullRequestReview { body pullRequest { id } }
    ... on PullRequestReviewComment { body pullRequest { id } }
  }
}`;

const TickSubjectSchema = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.String,
      id: Schema.optionalKey(Schema.String),
      body: Schema.optionalKey(Schema.String),
      issue: NodeIdOfSchema,
      pullRequest: NodeIdOfSchema,
    }),
  ),
});

const TICK_MUTATIONS: ReadonlyMap<string, string> = new Map([
  [
    "PullRequest",
    `mutation($id: ID!, $body: String!) {
  updatePullRequest(input: { pullRequestId: $id, body: $body }) { pullRequest { id } }
}`,
  ],
  [
    "IssueComment",
    `mutation($id: ID!, $body: String!) {
  updateIssueComment(input: { id: $id, body: $body }) { issueComment { id } }
}`,
  ],
  [
    "PullRequestReview",
    `mutation($id: ID!, $body: String!) {
  updatePullRequestReview(input: { pullRequestReviewId: $id, body: $body }) { pullRequestReview { id } }
}`,
  ],
  [
    "PullRequestReviewComment",
    `mutation($id: ID!, $body: String!) {
  updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) { pullRequestReviewComment { id } }
}`,
  ],
]);

const TASK_GONE = "Those task items changed on GitHub. Reload to see them as they stand.";

export interface TaskTickRequest {
  readonly subject: string;
  readonly index: number;
  readonly count: number;
  readonly checked: boolean;
}

export const tickTask = /* @__PURE__ */ Effect.fn("web/tickTask")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  tick: TaskTickRequest,
): Effect.fn.Return<void, GitHubWriteFailure> {
  const read = yield* githubWrite(
    bearer,
    TICK_SUBJECT_QUERY,
    { id: tick.subject },
    TickSubjectSchema,
  );

  const node = read.node;
  const on = node?.pullRequest?.id ?? node?.issue?.id ?? node?.id;
  const mutation = node === null ? undefined : TICK_MUTATIONS.get(node.__typename);

  if (node === null || on !== pullRequestId || mutation === undefined) {
    return yield* refusalOf([NOT_THIS_SUBJECT]);
  }

  const ticked = tickTaskItem(node.body ?? "", tick);

  if (ticked.kind === TASK_TICK.CHANGED) return yield* refusalOf([TASK_GONE]);

  if (ticked.kind === TASK_TICK.ALREADY) return;
  yield* githubWrite(bearer, mutation, { id: tick.subject, body: ticked.body }, Schema.Unknown);
});

const MARK_VIEWED_MUTATION = `mutation($id: ID!, $path: String!) {
  markFileAsViewed(input: { pullRequestId: $id, path: $path }) { clientMutationId }
}`;

const UNMARK_VIEWED_MUTATION = `mutation($id: ID!, $path: String!) {
  unmarkFileAsViewed(input: { pullRequestId: $id, path: $path }) { clientMutationId }
}`;

export const setFileViewed = /* @__PURE__ */ Effect.fn("web/setFileViewed")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  path: string,
  viewed: boolean,
): Effect.fn.Return<void, GitHubWriteFailure> {
  yield* githubWrite(
    bearer,
    viewed ? MARK_VIEWED_MUTATION : UNMARK_VIEWED_MUTATION,
    { id: pullRequestId, path },
    Schema.Unknown,
  );
});

const VIEWED_PER_PAGE = 100;

const VIEWED_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      files(first: ${VIEWED_PER_PAGE}, after: $after) {
        nodes { path viewerViewedState }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const GRAPHQL_VIEWED_STATE = {
  VIEWED: FILE_VIEWED_STATE.VIEWED,
  UNVIEWED: FILE_VIEWED_STATE.UNVIEWED,
  DISMISSED: FILE_VIEWED_STATE.DISMISSED,
} as const satisfies Record<string, FileViewedState>;

const GRAPHQL_VIEWED_STATES = [
  "VIEWED",
  "UNVIEWED",
  "DISMISSED",
] as const satisfies readonly (keyof typeof GRAPHQL_VIEWED_STATE)[];

const ViewedPageSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          files: Schema.NullOr(
            Schema.Struct({
              nodes: Schema.Array(
                Schema.Struct({
                  path: Schema.String,
                  viewerViewedState: Schema.Literals(GRAPHQL_VIEWED_STATES),
                }),
              ),
              pageInfo: Schema.Struct({
                hasNextPage: Schema.Boolean,
                endCursor: Schema.NullOr(Schema.String),
              }),
            }),
          ),
        }),
      ),
    }),
  ),
});

export interface FileViewed {
  readonly path: string;
  readonly state: FileViewedState;
}

export const pullRequestViewedStates = /* @__PURE__ */ Effect.fn("web/pullRequestViewedStates")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
    number: number,
  ): Effect.fn.Return<readonly FileViewed[], GitHubWriteFailure> {
    const { owner, repo: name } = repositoryParts(fullName);
    const files: FileViewed[] = [];
    let after: string | null = null;

    while (files.length < PULL_REQUEST_WRITE_BOUNDS.MAX_VIEWED_FILES) {
      const page: typeof ViewedPageSchema.Type = yield* githubWrite(
        bearer,
        VIEWED_QUERY,
        { owner, name, number, after },
        ViewedPageSchema,
      );

      const listed = page.repository?.pullRequest?.files;

      if (listed === undefined || listed === null) return yield* refusalOf([NOT_RESOLVED]);

      for (const node of listed.nodes) {
        files.push({ path: node.path, state: GRAPHQL_VIEWED_STATE[node.viewerViewedState] });
      }

      if (!listed.pageInfo.hasNextPage || listed.pageInfo.endCursor === null) break;
      after = listed.pageInfo.endCursor;
    }

    return files.slice(0, PULL_REQUEST_WRITE_BOUNDS.MAX_VIEWED_FILES);
  },
);
