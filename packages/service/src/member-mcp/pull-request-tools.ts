import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import type {
  AgentOverviewConversation,
  AgentOverviewPullRequest,
  AgentPullRequest,
  AgentPullRequestAnswer,
  ConversationEntry,
  ReviewThread,
} from "@repo/features/agent-wire";
import { githubPullRequestNumberSchema } from "@repo/features/github-repositories-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/link-grammar";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_BOUNDS,
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestActionRequest,
  type PullRequestWriteAnswer,
} from "@repo/features/pull-request-write-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Schema } from "effect";
import {
  actionOnAgentPullRequest,
  type OverviewRead,
  overviewChecksRead,
  overviewConversationRead,
  overviewPart,
  overviewPullRequestRead,
  viewedOfAgent,
} from "../agents/agent-pull-request-procedures.js";
import { agentToolRejected, cutOnLine, READ_PAGE_CHARS } from "../agents/agent-tools.js";
import { agentChangesOf } from "../agents/agents-procedures.js";
import { askedPublished } from "../agents/asked-pull-request.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR, wireUuidSchema } from "../core.js";
import {
  actionOn,
  changesOf,
  overviewOf,
  type PullRequestQuery,
  publishedOf,
  type ReachedPullRequest,
  reachedPullRequest,
  viewedOf,
} from "../github/repository-pull-request.js";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";

const PULL_REQUEST_PART = {
  OVERVIEW: "overview",
  CHECKS: "checks",
  CONVERSATION: "conversation",
  CHANGES: "changes",
} as const;

type PullRequestPart = (typeof PULL_REQUEST_PART)[keyof typeof PULL_REQUEST_PART];

const FILES_PAGE = 100;

const VIEWED_UNREAD = { UNANSWERED: "unanswered" } as const;

const ENTRIES_PAGE = 20;

const WORDS_CHARS = 8_000;

const HUNK_CHARS = 2_000;

const MAX_MARKED_PATHS = 50;

const PULL_REQUEST_TOOL_REFUSAL = {
  NOT_FOUND: (not: string) =>
    `${not}: the member belongs to no such workspace, or the repository holds no pull request ` +
    "of that number.",
  NO_PULL_REQUEST: (not: string) =>
    `${not}: that agent works in no repository, or its repository holds no pull request of ` +
    `that number; ${MEMBER_MCP_TOOL.READ_AGENT_CHANGES} answers the number of the agent's own.`,
  NOT_REACHABLE: (not: string) =>
    `${not}: the GitHub installation connected to the workspace does not reach that repository.`,
  UNANSWERED: (not: string) =>
    `${not}: GitHub could not be asked just now. The call may be made again.`,
  NO_FILE:
    "Not read: the pull request changes no file at that path among those GitHub lists; leave " +
    "path out to list them.",
  SIGN_IN:
    "Not marked: sign in with GitHub to mark files as the member. They hold no GitHub sign-in " +
    `GitHub takes, which signing in with GitHub again in ${PRODUCT_NAME} mends.`,
  REFUSED: (words: string) => `Not marked: GitHub refused, saying: ${words}`,
} as const;

const PULL_REQUEST_FIELDS = {
  agentId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `A coding agent whose repository the pull request is of, by its id as ` +
        `${MEMBER_MCP_TOOL.LIST_AGENTS} answered it, with number; leave it out to name the ` +
        "repository instead.",
    ),
  ),
  repository: Schema.optionalKey(
    describeWire(
      githubRepositoryFullNameSchema,
      "The pull request's repository, as owner/name, one the workspace's GitHub installation " +
        "reaches, with number; leave it out with agentId.",
    ),
  ),
  number: describeWire(
    githubPullRequestNumberSchema,
    "The pull request's number, in the repository that repository or agentId names. For an " +
      `agent's own pull request, pass the number ${MEMBER_MCP_TOOL.READ_AGENT_CHANGES} answers.`,
  ),
};

export const READ_PULL_REQUEST_FIELDS = {
  ...PULL_REQUEST_FIELDS,
  part: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(PULL_REQUEST_PART)),
      "What to read: overview (the default), checks, conversation, or changes.",
    ),
  ),
  path: Schema.optionalKey(
    describeWire(
      Schema.String.check(
        Schema.isNonEmpty(),
        Schema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_PATH_CHARS),
      ),
      "With changes, one file by its path as files names it, to read its patch as well.",
    ),
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "With conversation or changes, the nextOffset an earlier read answered, to read the next " +
        "page; leave it out for the first.",
    ),
  ),
};

export const MARK_FILES_VIEWED_FIELDS = {
  ...PULL_REQUEST_FIELDS,
  paths: describeWire(
    Schema.Array(
      Schema.String.check(
        Schema.isNonEmpty(),
        Schema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_PATH_CHARS),
      ),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_MARKED_PATHS)),
    `The files, by their paths as ${MEMBER_MCP_TOOL.READ_PULL_REQUEST}'s changes name them.`,
  ),
  viewed: describeWire(Schema.Boolean, "true to mark them viewed, false to unmark them."),
};

const ReadPullRequestInputSchema = Schema.Struct(READ_PULL_REQUEST_FIELDS);
const MarkFilesViewedInputSchema = Schema.Struct(MARK_FILES_VIEWED_FIELDS);

type ReadPullRequestInput = Omit<typeof ReadPullRequestInputSchema.Type, PullRequestNamed>;

type MarkFilesViewedInput = Omit<typeof MarkFilesViewedInputSchema.Type, PullRequestNamed>;

type PullRequestNamed = keyof typeof PULL_REQUEST_FIELDS;

const REACHED_BY = { REPOSITORY: "repository", AGENT: "agent" } as const;

type Reached =
  | {
      readonly by: typeof REACHED_BY.REPOSITORY;
      readonly reached: ReachedPullRequest;
      readonly query: PullRequestQuery;
    }
  | {
      readonly by: typeof REACHED_BY.AGENT;
      readonly agent: Agent;
      readonly published: AgentPullRequestAnswer & { readonly pullRequest: AgentPullRequest };
    };

function unreachedWords(not: string, by: Reached["by"], refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return by === REACHED_BY.AGENT
        ? PULL_REQUEST_TOOL_REFUSAL.NO_PULL_REQUEST(not)
        : PULL_REQUEST_TOOL_REFUSAL.NOT_FOUND(not);
    case HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE:
      return PULL_REQUEST_TOOL_REFUSAL.NOT_REACHABLE(not);
    default:
      return PULL_REQUEST_TOOL_REFUSAL.UNANSWERED(not);
  }
}

function cutWords(text: string, maximumChars: number) {
  const cut = cutOnLine(text, maximumChars);

  return cut.leftOutChars === 0
    ? { body: cut.text }
    : { body: cut.text, leftOutChars: cut.leftOutChars };
}

function hunkTail(hunk: string): string {
  if (hunk.length <= HUNK_CHARS) return hunk;
  const from = hunk.indexOf("\n", hunk.length - HUNK_CHARS);

  return hunk.slice(from < 0 ? hunk.length - HUNK_CHARS : from + 1);
}

function overviewWords(overview: AgentOverviewPullRequest) {
  const { html: _html, body, ...rest } = overview;

  if (body === undefined) return rest;
  const { body: kept, leftOutChars } = cutWords(body, WORDS_CHARS);

  return {
    ...rest,
    body: kept,
    ...(leftOutChars !== undefined && { bodyLeftOutChars: leftOutChars }),
  };
}

function threadWords(thread: ReviewThread) {
  return {
    ...thread,
    diffHunk: hunkTail(thread.diffHunk),
    comments: thread.comments.map(
      ({ html: _html, subject: _subject, body, markdown, ...comment }) => ({
        ...comment,
        ...cutWords(markdown ?? body, WORDS_CHARS),
      }),
    ),
  };
}

function entryWords({
  html: _html,
  subject: _subject,
  body,
  markdown,
  threads,
  ...entry
}: ConversationEntry) {
  return {
    ...entry,
    ...cutWords(markdown ?? body, WORDS_CHARS),
    ...(threads !== undefined && { threads: threads.map(threadWords) }),
  };
}

function conversationPage(conversation: AgentOverviewConversation, offset: number) {
  const newestFirst = conversation.conversation.toReversed();
  const entries: ReturnType<typeof entryWords>[] = [];
  let chars = 0;

  for (const entry of newestFirst.slice(offset, offset + ENTRIES_PAGE)) {
    const words = entryWords(entry);
    const size = JSON.stringify(words).length;

    if (entries.length > 0 && chars + size > READ_PAGE_CHARS) break;
    entries.push(words);
    chars += size;
  }

  const next = offset + entries.length;

  return {
    reviewers: conversation.reviewers,
    entries,
    ...(next < newestFirst.length && { nextOffset: next }),
    earlier: conversation.earlier,
    ...(conversation.pendingReview !== undefined &&
      conversation.pendingReview !== null && {
        pendingReviewComments: conversation.pendingReview.comments,
      }),
  };
}

function publishedPart(reached: Reached) {
  return reached.by === REACHED_BY.REPOSITORY ? publishedOf(reached.reached) : reached.published;
}

const overviewOfReached = <A, R>(reached: Reached, userId: string, read: OverviewRead<A, R>) =>
  reached.by === REACHED_BY.REPOSITORY
    ? Effect.flatMap(memberDb(userId), (db) => overviewOf(reached.reached, db, read))
    : overviewPart(reached.agent, reached.published.pullRequest, userId, read);

const changesOfReached = (reached: Reached, userId: string) =>
  reached.by === REACHED_BY.REPOSITORY
    ? changesOf(reached.reached)
    : agentChangesOf(userId, reached.agent, reached.published.pullRequest);

const viewedOfReached = (reached: Reached, userId: string) =>
  reached.by === REACHED_BY.REPOSITORY
    ? Effect.flatMap(memberDb(userId), (db) => viewedOf(db, reached.query))
    : viewedOfAgent(userId, reached.agent, reached.published.pullRequest);

const changesPart = (reached: Reached, userId: string, asked: ReadPullRequestInput) =>
  Effect.gen(function* () {
    const { pullRequest: changes } = yield* changesOfReached(reached, userId);

    if (changes === null) {
      return agentToolRejected(PULL_REQUEST_TOOL_REFUSAL.NO_PULL_REQUEST("Not read"));
    }

    const viewed = yield* viewedOfReached(reached, userId).pipe(
      Effect.orElseSucceed(() => ({ outcome: VIEWED_UNREAD.UNANSWERED })),
    );

    const marks =
      "files" in viewed ? new Map(viewed.files.map((file) => [file.path, file.state])) : undefined;

    const offset = asked.offset ?? 0;

    const files = changes.files.slice(offset, offset + FILES_PAGE).map((file) => ({
      path: file.path,
      previousPath: file.previousPath,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      ...(marks !== undefined && { viewed: marks.get(file.path) ?? FILE_VIEWED_STATE.UNVIEWED }),
    }));

    const named =
      asked.path === undefined ? undefined : changes.files.find((file) => file.path === asked.path);

    if (asked.path !== undefined && named === undefined) {
      return agentToolRejected(PULL_REQUEST_TOOL_REFUSAL.NO_FILE);
    }

    const patch = named?.patch == null ? undefined : cutOnLine(named.patch, READ_PAGE_CHARS);
    const next = offset + files.length;

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      ...(changes.headSha !== undefined && { headSha: changes.headSha }),
      files,
      ...(next < changes.files.length && { nextOffset: next }),
      truncated: changes.truncated,
      ...(marks === undefined && { viewedUnread: viewed.outcome }),
      ...(changes.reviewers !== undefined && { reviewers: changes.reviewers }),
      ...(changes.comments !== undefined && { reviews: changes.comments }),
      ...(named !== undefined && {
        file: {
          path: named.path,
          patch: patch?.text ?? null,
          omitted: named.omitted,
          leftOutChars: patch?.leftOutChars ?? 0,
        },
      }),
    };
  });

const partOf = (
  part: PullRequestPart,
  reached: Reached,
  userId: string,
  asked: ReadPullRequestInput,
) => {
  const accepted = { status: ACTION_RESULT_STATUS.ACCEPTED };

  switch (part) {
    case PULL_REQUEST_PART.OVERVIEW:
      return Effect.map(
        overviewOfReached(reached, userId, overviewPullRequestRead),
        ({ pullRequest }) => ({
          ...accepted,
          ...publishedPart(reached),
          overview: pullRequest === null ? null : overviewWords(pullRequest),
        }),
      );
    case PULL_REQUEST_PART.CHECKS:
      return Effect.map(
        overviewOfReached(reached, userId, overviewChecksRead),
        ({ pullRequest }) => ({ ...accepted, checks: pullRequest }),
      );
    case PULL_REQUEST_PART.CONVERSATION:
      return Effect.map(
        overviewOfReached(reached, userId, overviewConversationRead),
        ({ pullRequest }) => ({
          ...accepted,
          conversation:
            pullRequest === null ? null : conversationPage(pullRequest, asked.offset ?? 0),
        }),
      );
    case PULL_REQUEST_PART.CHANGES:
      return changesPart(reached, userId, asked);
  }
};

const reachedByRepository = (userId: string, query: PullRequestQuery) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => reachedPullRequest(db, query)),
    (reached): Reached => ({ by: REACHED_BY.REPOSITORY, reached, query }),
  );

const reachedByAgent = (userId: string, agent: Agent, number: number) =>
  Effect.flatMap(askedPublished(userId, agent, number), (answer) => {
    const { pullRequest } = answer;

    return pullRequest === null
      ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
      : Effect.succeed<Reached>({
          by: REACHED_BY.AGENT,
          agent,
          published: { ...answer, pullRequest },
        });
  });

const readReached = <E extends HostedRefusal, R>(
  by: Reached["by"],
  reach: Effect.Effect<Reached, E, R>,
  userId: string,
  asked: ReadPullRequestInput,
) =>
  Effect.gen(function* () {
    const reached = yield* reach;

    return yield* partOf(asked.part ?? PULL_REQUEST_PART.OVERVIEW, reached, userId, asked);
  }).pipe(
    Effect.catch((refusal) =>
      Effect.succeed(agentToolRejected(unreachedWords("Not read", by, refusal))),
    ),
  );

export const runReadPullRequest = (
  userId: string,
  workspaceId: string,
  named: { readonly repository: string; readonly number: number },
  asked: ReadPullRequestInput,
) =>
  readReached(
    REACHED_BY.REPOSITORY,
    reachedByRepository(userId, { workspaceId, ...named }),
    userId,
    asked,
  );

export const runReadAgentPullRequest = (
  userId: string,
  agent: Agent,
  number: number,
  asked: ReadPullRequestInput,
) => readReached(REACHED_BY.AGENT, reachedByAgent(userId, agent, number), userId, asked);

function unmarkedWords(answer: PullRequestWriteAnswer, done: readonly string[]) {
  const words =
    answer.outcome === PULL_REQUEST_WRITE_OUTCOME.REFUSED
      ? PULL_REQUEST_TOOL_REFUSAL.REFUSED(answer.words)
      : PULL_REQUEST_TOOL_REFUSAL.SIGN_IN;

  return done.length === 0 ? words : `${words} Marked before it: ${done.join(", ")}.`;
}

const markEach = <E extends HostedRefusal, R>(
  by: Reached["by"],
  asked: MarkFilesViewedInput,
  change: (request: PullRequestActionRequest) => Effect.Effect<PullRequestWriteAnswer, E, R>,
) => {
  const action = asked.viewed
    ? PULL_REQUEST_ACTION.MARK_FILE_VIEWED
    : PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED;

  return Effect.gen(function* () {
    const done: string[] = [];

    for (const path of asked.paths) {
      const written = yield* change({ action, path });

      if (written.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE) {
        return agentToolRejected(unmarkedWords(written, done));
      }

      done.push(path);
    }

    return { status: ACTION_RESULT_STATUS.ACCEPTED, paths: done, viewed: asked.viewed };
  }).pipe(
    Effect.catch((refusal) =>
      Effect.succeed(agentToolRejected(unreachedWords("Not marked", by, refusal))),
    ),
  );
};

export const runMarkFilesViewed = (
  userId: string,
  workspaceId: string,
  named: { readonly repository: string; readonly number: number },
  asked: MarkFilesViewedInput,
) => {
  const query: PullRequestQuery = { workspaceId, ...named };

  return markEach(REACHED_BY.REPOSITORY, asked, (request) =>
    Effect.flatMap(memberDb(userId), (db) => actionOn(db, query, request)),
  );
};

export const runMarkAgentFilesViewed = (
  userId: string,
  agent: Agent,
  number: number,
  asked: MarkFilesViewedInput,
) =>
  Effect.flatMap(askedPublished(userId, agent, number), ({ pullRequest }) =>
    markEach(REACHED_BY.AGENT, asked, (request) =>
      actionOnAgentPullRequest(userId, agent, pullRequest, request),
    ),
  ).pipe(
    Effect.catch((refusal) =>
      Effect.succeed(agentToolRejected(unreachedWords("Not marked", REACHED_BY.AGENT, refusal))),
    ),
  );
