/**
 * agents-app-pull-request.test.ts -- an agent's pull request through the hosted router: its changes, its reviews and labels, and the kept pull request, over a faked GitHub.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { updateAgentBranch } from "@repo/database/models/agent-store";
import { getTestDB, joinWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { agentOverviewConversationAnswerSchema } from "@repo/features/agent-wire";
import { REACTION } from "@repo/features/pull-request-write-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { Effect } from "effect";
import { SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT_OVERVIEW,
  AGENT_PULL_REQUEST_ACTION,
  AGENT_PULL_REQUEST_VIEWED,
  countedWith,
  type GraphqlCall,
  graphqlAnswering,
  mutationOf,
  openTask,
  PUBLISHED,
  PULL_REQUEST_NODE_ID,
  RELAY,
  readAnswer,
  refusal,
  request,
  startedAgent,
} from "../testing/agents-app-support.js";
import type { RepositoryScript } from "../testing/github-app-fake.js";

/** A change to the agent's pull request as the bearer given, with the fields beside its action given. */
function actionAs(
  bearer: string,
  agentId: string,
  action: string,
  fields: Readonly<Record<string, string>> = {},
): Request {
  return request(AGENT_PULL_REQUEST_ACTION, bearer, {
    method: "POST",
    id: agentId,
    body: { action, ...fields },
  });
}

/** Where a list GitHub's GraphQL answered whole stands: no older page left. */
const NO_OLDER_PAGE = { hasPreviousPage: false, startCursor: null } as const;

/** One of the pull request's pending reviews as GitHub answers it: its id, whether the asker wrote it, and the commit it was started on where told. */
interface PendingNode {
  readonly id: string;
  readonly viewerDidAuthor: boolean;
  readonly commit?: { readonly oid: string };
}

/**
 * GitHub answering a review's calls: the pull request's id, the pending
 * reviews given for its read of them, and each mutation as `mutation`
 * says, an empty answer by default.
 */
function reviewsAnswering(
  pending: readonly PendingNode[],
  mutation: (call: GraphqlCall) => Response = () => Response.json({ data: {} }),
): (call: GraphqlCall) => Response {
  return (call) => {
    if (call.query.includes("mutation")) return mutation(call);

    if (call.query.includes("reviews(states: PENDING")) {
      return Response.json({ data: { node: { reviews: { nodes: pending } } } });
    }

    return Response.json({ data: { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } } });
  };
}

/** A change to one of the pull request's review threads as the bearer given. */
function threadActionAs(bearer: string, agentId: string, body: WireBoundaryInput): Request {
  return request(AGENT_PULL_REQUEST_ACTION, bearer, { method: "POST", id: agentId, body });
}

/** GitHub answering a thread's calls: the pull request's id, every thread named as one of the pull request given, and an empty answer to each mutation. */
function threadsAnswering(threadPullRequestId: string): (call: GraphqlCall) => Response {
  return (call) => {
    if (call.query.includes("mutation")) return Response.json({ data: {} });

    if (call.query.includes("PullRequestReviewThread")) {
      return Response.json({ data: { node: { pullRequest: { id: threadPullRequestId } } } });
    }

    return Response.json({ data: { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } } });
  };
}

/** The GitHub mutation a document makes, by the name its first field spells. */
function mutationName(query: string): string {
  return /\{\s*(\w+)\(/u.exec(query)?.[1] ?? "";
}

/** GitHub answering a line comment's and a discard's calls: the member's pending reviews as given, and an empty answer to every mutation. */
function linesAnswering(pending: readonly PendingNode[]): (call: GraphqlCall) => Response {
  return reviewsAnswering(pending);
}

it.layer(getTestDB())("changing an agent's pull request", (it) => {
  /** The owner's plan with an agent that published a pull request, and the other account where the test makes it a member. */
  const published = (options: {
    readonly answer?: (call: GraphqlCall) => Response;
    readonly repository?: RepositoryScript;
    readonly otherToken?: string | null;
    readonly otherJoins?: boolean;
  }) =>
    Effect.gen(function* () {
      const calls: GraphqlCall[] = [];

      const opened = yield* openTask({
        github: graphqlAnswering(calls, options.answer, options.repository),
        ...(options.otherToken === undefined ? undefined : { otherToken: options.otherToken }),
      });

      if (options.otherJoins ?? true) yield* joinWorkspace(opened.task.workspaceId, opened.other);
      const { agent } = yield* startedAgent(opened.owner, opened.task.id, opened.ask);
      yield* updateAgentBranch(opened.owner, agent.id, PUBLISHED.branch);

      return { ...opened, agent, calls };
    });

  it.effect(
    "a teammate marks the owner's agent's draft ready for review and turns it back into a draft, each on the teammate's own GitHub token and never the App's",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({ otherToken: "ghu_teammate" });

        const ready = yield* ask(actionAs(other, agent.id, "ready-for-review"));
        const draft = yield* ask(actionAs(other, agent.id, "convert-to-draft"));

        assert.deepEqual(ready, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.deepEqual(draft, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.ok(calls.length > 0);
        assert.ok(calls.every((call) => call.authorization === "Bearer ghu_teammate"));
        const mutations = calls.filter((call) => call.query.includes("mutation"));
        assert.deepEqual(
          mutations.map((call) => [
            call.query.includes("markPullRequestReadyForReview")
              ? "ready"
              : call.query.includes("convertPullRequestToDraft")
                ? "draft"
                : "other",
            call.variables.id,
          ]),
          [
            ["ready", PULL_REQUEST_NODE_ID],
            ["draft", PULL_REQUEST_NODE_ID],
          ],
        );
        assert.deepEqual(calls[0]?.variables, {
          owner: RELAY.owner,
          name: RELAY.name,
          number: PUBLISHED.number,
        });
      }),
  );

  it.effect(
    "a merge, auto-merge on and off, and leaving the merge queue are each made on GitHub as the member, a merge and auto-merge against the head they saw",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({ otherToken: "ghu_teammate" });
        const head = { headSha: PUBLISHED.headSha };

        const answers = [
          yield* ask(actionAs(other, agent.id, "merge", { method: "squash", ...head })),
          yield* ask(actionAs(other, agent.id, "enable-auto-merge", { method: "rebase", ...head })),
          yield* ask(actionAs(other, agent.id, "enable-auto-merge", head)),
          yield* ask(actionAs(other, agent.id, "disable-auto-merge")),
          yield* ask(actionAs(other, agent.id, "dequeue")),
        ];

        assert.deepEqual(
          answers.map((answer) => answer.body),
          answers.map(() => ({ outcome: "done" })),
        );
        assert.ok(calls.every((call) => call.authorization === "Bearer ghu_teammate"));
        const id = PULL_REQUEST_NODE_ID;
        assert.deepEqual(
          calls.flatMap((call) => {
            const mutation = mutationOf(call);

            return mutation === undefined ? [] : [[mutation, call.variables]];
          }),
          [
            ["mergePullRequest", { id, mergeMethod: "SQUASH", head: PUBLISHED.headSha }],
            ["enablePullRequestAutoMerge", { id, head: PUBLISHED.headSha, mergeMethod: "REBASE" }],
            ["enablePullRequestAutoMerge", { id, head: PUBLISHED.headSha }],
            ["disablePullRequestAutoMerge", { id }],
            ["dequeuePullRequest", { id }],
          ],
        );
        // Only the merge and each auto-merge turned on are counted, under the member; turning it off and leaving the queue are not.
        assert.deepEqual(countedWith(other, SERVER_EVENT.PULL_REQUEST_ACTION), [
          { action: "merge" },
          { action: "auto_merge" },
          { action: "auto_merge" },
        ]);
      }),
  );

  it.effect(
    "a member's edit of the description is written on their own token where GitHub's still reads as the one they opened, line endings aside, and refused as changed with nothing written where it moved on GitHub",
    () =>
      Effect.gen(function* () {
        // GitHub holds the description as github.com saves it, with Windows line endings.
        const onGitHub = "Invitations expire.\r\n\r\n- weekly";

        const { other, agent, calls, ask } = yield* published({
          otherToken: "ghu_teammate",
          answer: (call) => {
            if (call.query.includes("mutation")) return Response.json({ data: {} });

            if (call.query.includes("... on PullRequest { body }")) {
              return Response.json({ data: { node: { body: onGitHub } } });
            }

            return Response.json({
              data: { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } },
            });
          },
        });

        const edited = yield* ask(
          actionAs(other, agent.id, "edit-description", {
            body: "Invitations expire after a week.",
            expectedBody: "Invitations expire.\n\n- weekly",
          }),
        );

        const stale = yield* ask(
          actionAs(other, agent.id, "edit-description", {
            body: "Invitations never expire.",
            expectedBody: "Invitations expire.",
          }),
        );

        assert.deepEqual(edited, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.deepEqual(stale, {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            outcome: "refused",
            words:
              "The description changed on GitHub since you opened it. Reload it to see the change before saving yours.",
            reason: "description-changed",
          },
        });
        assert.ok(calls.every((call) => call.authorization === "Bearer ghu_teammate"));
        assert.deepEqual(
          calls.flatMap((call) => {
            const mutation = mutationOf(call);

            return mutation === undefined ? [] : [[mutation, call.variables]];
          }),
          [
            [
              "updatePullRequest",
              { id: PULL_REQUEST_NODE_ID, body: "Invitations expire after a week." },
            ],
          ],
        );
      }),
  );

  it.effect(
    "a member with no GitHub sign-in is asked to sign in with GitHub, and nothing is sent to GitHub as anyone else",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({ otherToken: null });

        const answered = yield* ask(actionAs(other, agent.id, "ready-for-review"));

        assert.deepEqual(answered, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { outcome: "sign-in-required" },
        });
        assert.deepEqual(calls, []);
      }),
  );

  it.effect(
    "a token GitHub refuses asks the member to sign in with GitHub again, and nothing is tried on the App's token",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({
          otherToken: "ghu_revoked",
          answer: () => Response.json({ message: "Bad credentials" }, { status: 401 }),
        });

        const answered = yield* ask(actionAs(other, agent.id, "convert-to-draft"));

        assert.deepEqual(answered, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { outcome: "sign-in-required" },
        });
        assert.ok(calls.length > 0);
        assert.ok(calls.every((call) => call.authorization === "Bearer ghu_revoked"));
      }),
  );

  it.effect(
    "a thread of another pull request is refused in words saying so and never changed, and a blank reply never reaches GitHub",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({
          answer: threadsAnswering("PR_kwDOsomeOtherPull"),
        });

        const elsewhere = yield* ask(
          threadActionAs(other, agent.id, { action: "resolve-thread", threadId: "PRRT_elsewhere" }),
        );

        const blank = yield* ask(
          threadActionAs(other, agent.id, {
            action: "reply-to-thread",
            threadId: "PRRT_flag",
            body: " \n ",
          }),
        );

        assert.deepEqual(elsewhere, {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            outcome: "refused",
            words: "Could not resolve to a review thread on this pull request.",
          },
        });
        assert.deepEqual(
          blank,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.ok(calls.every((call) => !call.query.includes("mutation")));
      }),
  );

  it.effect(
    "two members reading the same conversation are each told which reactions are their own, each read on their own GitHub token, and the answer is never kept for anyone else",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask, fetch } = yield* published({
          otherToken: "ghu_teammate",
          answer: (call) =>
            Response.json({
              data: {
                repository: {
                  pullRequest: call.query.includes("viewerHasReacted")
                    ? {
                        id: PULL_REQUEST_NODE_ID,
                        reactionGroups: [
                          {
                            content: "HEART",
                            viewerHasReacted: call.authorization === "Bearer ghu_standing",
                          },
                        ],
                      }
                    : {
                        id: PULL_REQUEST_NODE_ID,
                        reactionGroups: [
                          { content: "HEART", reactors: { totalCount: 1, nodes: [] } },
                        ],
                        comments: { pageInfo: NO_OLDER_PAGE, nodes: [] },
                        reviews: { pageInfo: NO_OLDER_PAGE, nodes: [] },
                        reviewThreads: { totalCount: 0, nodes: [] },
                      },
                },
              },
            }),
        });

        const readAs = (bearer: string) =>
          Effect.map(
            ask(request(AGENT_OVERVIEW[2], bearer, { id: agent.id })),
            (answered) =>
              readAnswer(agentOverviewConversationAnswerSchema, HOSTED_HTTP_STATUS.OK, answered)
                .pullRequest?.descriptionReactions,
          );

        assert.deepEqual(yield* readAs(owner), [
          { content: REACTION.HEART, count: 1, by: [], mine: true },
        ]);
        assert.deepEqual(yield* readAs(other), [
          { content: REACTION.HEART, count: 1, by: [], mine: false },
        ]);
        const response = yield* fetch(request(AGENT_OVERVIEW[2], other, { id: agent.id }));
        assert.equal(response.headers.get("cache-control"), "private, no-store");
      }),
  );

  it.effect(
    "a teammate gives a reaction and takes it back on their own GitHub token, once what it names is held to the agent's pull request; one on anything else is refused and nothing is changed",
    () =>
      Effect.gen(function* () {
        const { other, agent, calls, ask } = yield* published({
          otherToken: "ghu_teammate",
          answer: (call) =>
            Response.json({
              data: call.query.includes("mutation")
                ? {}
                : call.query.includes("repository(")
                  ? { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } }
                  : {
                      node: {
                        issue: {
                          id: call.variables.id === "IC_1" ? PULL_REQUEST_NODE_ID : "PR_elsewhere",
                        },
                      },
                    },
            }),
        });

        const react = (action: string, subject: string) =>
          ask(
            request(AGENT_PULL_REQUEST_ACTION, other, {
              method: "POST",
              id: agent.id,
              body: { action, subject, content: REACTION.HEART },
            }),
          );

        const done = { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } };
        assert.deepEqual(yield* react("add-reaction", "IC_1"), done);
        assert.deepEqual(yield* react("remove-reaction", "IC_1"), done);
        assert.deepEqual(yield* react("add-reaction", "IC_ELSEWHERE"), {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            outcome: "refused",
            words: "Could not resolve to a comment on this pull request.",
          },
        });

        assert.ok(calls.every((call) => call.authorization === "Bearer ghu_teammate"));
        assert.deepEqual(
          calls
            .filter((call) => call.query.includes("mutation"))
            .map((call) => [
              call.query.includes("addReaction") ? "add" : "remove",
              call.variables.id,
              call.variables.content,
            ]),
          [
            ["add", "IC_1", "HEART"],
            ["remove", "IC_1", "HEART"],
          ],
        );
      }),
  );

  it.effect(
    "Discard throws away the member's own pending review and nobody else's, and is refused in words where they hold none",
    () =>
      Effect.gen(function* () {
        const holding = yield* published({
          answer: linesAnswering([
            { id: "PRR_someone_else", viewerDidAuthor: false },
            { id: "PRR_member_pending", viewerDidAuthor: true },
          ]),
        });

        const empty = yield* published({
          answer: linesAnswering([{ id: "PRR_someone_else", viewerDidAuthor: false }]),
        });

        const discarded = yield* holding.ask(
          actionAs(holding.other, holding.agent.id, "discard-review"),
        );

        const refused = yield* empty.ask(actionAs(empty.other, empty.agent.id, "discard-review"));

        assert.deepEqual(discarded, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.deepEqual(
          holding.calls
            .filter((call) => call.query.includes("mutation"))
            .map((call) => [mutationName(call.query), call.variables]),
          [["deletePullRequestReview", { id: "PRR_member_pending" }]],
        );
        assert.deepEqual(refused, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { outcome: "refused", words: "You have no pending review on this pull request." },
        });
        assert.ok(empty.calls.every((call) => !call.query.includes("mutation")));
      }),
  );

  it.effect(
    "a member edits and deletes a comment of their own pending review on this pull request, and is refused in words for another's, a published one, or one on another pull request",
    () =>
      Effect.gen(function* () {
        // The comments GitHub answers for, by id, as the member's token reads them.
        const commentNode = (viewerDidAuthor: boolean, state: string, pullRequest: string) => ({
          viewerDidAuthor,
          state,
          pullRequest: { id: pullRequest },
        });

        const COMMENTS = new Map([
          ["PRRC_own", commentNode(true, "PENDING", PULL_REQUEST_NODE_ID)],
          ["PRRC_theirs", commentNode(false, "PENDING", PULL_REQUEST_NODE_ID)],
          ["PRRC_published", commentNode(true, "SUBMITTED", PULL_REQUEST_NODE_ID)],
          ["PRRC_elsewhere", commentNode(true, "PENDING", "PR_elsewhere")],
        ]);

        const { other, agent, calls, ask } = yield* published({
          otherToken: "ghu_teammate",
          answer: (call) => {
            if (call.query.includes("mutation")) return Response.json({ data: {} });

            if (call.query.includes("PullRequestReviewComment")) {
              return Response.json({
                data: { node: COMMENTS.get(String(call.variables.id)) ?? null },
              });
            }

            return Response.json({
              data: { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } },
            });
          },
        });

        const edited = yield* ask(
          actionAs(other, agent.id, "edit-review-comment", {
            commentId: "PRRC_own",
            body: "Renamed.",
          }),
        );

        const deleted = yield* ask(
          actionAs(other, agent.id, "delete-review-comment", { commentId: "PRRC_own" }),
        );

        const refusals = [];

        for (const commentId of ["PRRC_theirs", "PRRC_published", "PRRC_elsewhere", "PRRC_gone"]) {
          refusals.push(
            yield* ask(actionAs(other, agent.id, "edit-review-comment", { commentId, body: "x" })),
            yield* ask(actionAs(other, agent.id, "delete-review-comment", { commentId })),
          );
        }

        assert.deepEqual(edited, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.deepEqual(deleted, { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "done" } });
        assert.deepEqual(
          calls
            .filter((call) => call.query.includes("mutation"))
            .map((call) => [mutationName(call.query), call.variables, call.authorization]),
          [
            [
              "updatePullRequestReviewComment",
              { id: "PRRC_own", body: "Renamed." },
              "Bearer ghu_teammate",
            ],
            ["deletePullRequestReviewComment", { id: "PRRC_own" }, "Bearer ghu_teammate"],
          ],
        );

        for (const refused of refusals) {
          assert.deepEqual(refused, {
            status: HOSTED_HTTP_STATUS.OK,
            body: {
              outcome: "refused",
              words: "That comment is not one of your pending review's on this pull request.",
            },
          });
        }
      }),
  );

  it.effect(
    "a member with no GitHub sign-in, or one GitHub refuses, is asked to sign in before any viewed mark is read, never on the App's token",
    () =>
      Effect.gen(function* () {
        const unsigned = yield* published({ otherToken: null });
        assert.deepEqual(
          yield* unsigned.ask(
            request(AGENT_PULL_REQUEST_VIEWED, unsigned.other, { id: unsigned.agent.id }),
          ),
          { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "sign-in-required" } },
        );
        assert.deepEqual(unsigned.calls, []);

        const revoked = yield* published({
          otherToken: "ghu_revoked",
          answer: () => Response.json({ message: "Bad credentials" }, { status: 401 }),
        });

        assert.deepEqual(
          yield* revoked.ask(
            request(AGENT_PULL_REQUEST_VIEWED, revoked.other, { id: revoked.agent.id }),
          ),
          { status: HOSTED_HTTP_STATUS.OK, body: { outcome: "sign-in-required" } },
        );
        assert.ok(revoked.calls.every((call) => call.authorization === "Bearer ghu_revoked"));
      }),
  );

  it.effect(
    "an account outside the agent's workspace is answered as if the agent were none, and a change the wire does not name is refused, neither reaching GitHub",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, calls, ask } = yield* published({ otherJoins: false });

        assert.deepEqual(
          yield* ask(actionAs(other, agent.id, "ready-for-review")),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(actionAs(owner, agent.id, "merge-it-all")),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(calls, []);
      }),
  );
});
