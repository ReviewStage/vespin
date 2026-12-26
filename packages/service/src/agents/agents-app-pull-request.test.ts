import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  readAgentPullRequests,
  recordAgentPullRequests,
} from "@repo/database/models/agent-pull-requests";
import { recordAgentRepositoryHead } from "@repo/database/models/agent-repositories";
import { updateAgentBranch } from "@repo/database/models/agent-store";
import { getTestDB, joinWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  agentChangesAnswerSchema,
  agentOverviewConversationAnswerSchema,
  agentPageAnswerSchema,
  agentPullRequestAnswerSchema,
  listedAgentOfPage,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { REACTION } from "@repo/features/pull-request-write-wire";
import { Effect, Schema } from "effect";
import { ACTION_RESULT_STATUS } from "../core.js";
import { SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT,
  AGENT_CHANGES,
  AGENT_OVERVIEW,
  AGENT_PULL_REQUEST,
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
  RELAY_FULL_NAME,
  readAnswer,
  refusal,
  request,
  startedAgent,
} from "../testing/agents-app-support.js";
import type { RepositoryScript } from "../testing/github-app-fake.js";
import { runReadAgentChanges } from "./agent-changes-tool.js";
import { AGENT_CALLER } from "./agent-tools.js";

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

const NO_OLDER_PAGE = { hasPreviousPage: false, startCursor: null } as const;

interface PendingNode {
  readonly id: string;
  readonly viewerDidAuthor: boolean;
  readonly commit?: { readonly oid: string };
}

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

function mutationName(query: string): string {
  return /\{\s*(\w+)\(/u.exec(query)?.[1] ?? "";
}

function linesAnswering(pending: readonly PendingNode[]): (call: GraphqlCall) => Response {
  return reviewsAnswering(pending);
}

it.layer(getTestDB())("changing an agent's pull request", (it) => {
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

  it.effect(
    "a pull request whose stored row turns merged reads as merged on the next ask, with no wait",
    () =>
      Effect.gen(function* () {
        const { owner, agent, ask } = yield* published({});

        const stateRead = Effect.map(
          ask(request(AGENT_PULL_REQUEST, owner, { id: agent.id })),
          (answered) =>
            readAnswer(agentPullRequestAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).pullRequest
              ?.state,
        );

        expect(yield* stateRead).toBe(PULL_REQUEST_STATE.OPEN);

        const rows = yield* readAgentPullRequests(yield* memberDb(owner), agent.id);
        yield* recordAgentPullRequests(
          yield* memberDb(owner),
          agent.id,
          rows.map(({ repository, headBranch, pullRequest }) => ({
            repository,
            headBranch,
            pullRequest: { ...pullRequest, state: PULL_REQUEST_STATE.MERGED },
            failedChecks: [],
          })),
        );

        expect(yield* stateRead).toBe(PULL_REQUEST_STATE.MERGED);
      }),
  );

  it.effect(
    "an agent's page and changes name each of its repositories, its own first, in a shape a released client still reads, and nobody outside reads either",
    () =>
      Effect.gen(function* () {
        const web = { owner: RELAY.owner, name: "Web" };
        const webName = `${web.owner}/${web.name}`;
        const headSha = "c".repeat(40);
        const answering = graphqlAnswering([]);

        const github: RepositoryScript = async (sent) => {
          const { pathname } = new URL(sent.url);

          if (pathname.endsWith("/files")) {
            return Response.json([
              {
                changes: 5,
                filename: "README.md",
                status: "modified",
                additions: 4,
                deletions: 1,
                patch: "@@",
              },
            ]);
          }

          const named = pathname.startsWith(`/repos/${webName}/`) ? webName : RELAY_FULL_NAME;

          const url = sent.url.replace(named, RELAY_FULL_NAME).replace(headSha, PUBLISHED.headSha);

          const answered = await answering({ ...sent, url });

          if (answered === undefined) return undefined;
          const text = await answered.text();

          return new Response(
            text.replaceAll(RELAY_FULL_NAME, named).replaceAll(PUBLISHED.headSha, headSha),
            answered,
          );
        };

        const { owner, other, task, ask, run } = yield* openTask({
          github,
          repositories: [RELAY, web],
        });

        const { agent } = yield* startedAgent(owner, task.id, ask);
        yield* updateAgentBranch(owner, agent.id, PUBLISHED.branch);
        yield* recordAgentRepositoryHead(owner, agent.id, webName, PUBLISHED.branch);

        const paged = yield* ask(request(AGENT, owner, { id: agent.id }));
        const page = readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, paged).agent;

        assert.deepEqual(
          page.repositoryBranches?.map(({ repository, headBranch }) => [repository, headBranch]),
          [
            [RELAY_FULL_NAME, PUBLISHED.branch],
            [webName, PUBLISHED.branch],
          ],
        );
        assert.deepEqual(listedAgentOfPage(page).repositories, page.repositoryBranches);

        const released = Schema.Struct({
          agent: Schema.Struct({
            repository: Schema.NullOr(Schema.String),
            repositories: Schema.optionalKey(Schema.Array(Schema.String)),
          }),
        });

        assert.deepEqual(Schema.decodeUnknownSync(released)(paged.body).agent, {
          repository: RELAY_FULL_NAME,
          repositories: [RELAY_FULL_NAME, webName],
        });

        const changesOf = (bearer: string, number?: string) =>
          ask(
            request(AGENT_CHANGES, bearer, {
              id: agent.id,
              ...(number === undefined ? undefined : { number }),
            }),
          );

        const read = (answered: Effect.Success<ReturnType<typeof ask>>) =>
          readAnswer(agentChangesAnswerSchema, HOSTED_HTTP_STATUS.OK, answered);

        const filesOf = (changes: {
          readonly repository?: string;
          readonly files: readonly { readonly repository?: string; readonly path: string }[];
        }) => [changes.repository, changes.files.map((file) => [file.repository, file.path])];

        const whole = read(yield* changesOf(owner));
        assert.ok(whole.pullRequest);
        assert.deepEqual([whole.pullRequest, ...(whole.otherPullRequests ?? [])].map(filesOf), [
          [RELAY_FULL_NAME, [[RELAY_FULL_NAME, "README.md"]]],
          [webName, [[webName, "README.md"]]],
        ]);

        const toolReads = (userId: string, file?: { repository?: string; path: string }) =>
          run(
            runReadAgentChanges(
              {
                caller: {
                  kind: AGENT_CALLER.MEMBER,
                  userId,
                  workspaceId: task.workspaceId,
                  clientId: "client",
                },
              },
              { agentId: agent.id, ...file },
            ),
          );

        const told = yield* toolReads(owner);
        assert.partialDeepStrictEqual(told, {
          repository: RELAY_FULL_NAME,
          pullRequest: { files: [{ path: "README.md" }] },
          otherPullRequests: [
            { repository: webName, branch: PUBLISHED.branch, files: [{ path: "README.md" }] },
          ],
        });
        assert.partialDeepStrictEqual(
          yield* toolReads(owner, { repository: webName, path: "README.md" }),
          { file: { path: "README.md", patch: "@@" } },
        );

        for (const refused of [
          yield* toolReads(owner, { repository: "acme/elsewhere", path: "README.md" }),
          yield* toolReads(other),
        ]) {
          assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
        }

        const one = read(yield* changesOf(owner, String(PUBLISHED.number)));
        assert.equal(one.pullRequest?.repository, RELAY_FULL_NAME);
        assert.deepEqual(one.otherPullRequests, []);

        for (const refused of [
          yield* changesOf(other),
          yield* ask(request(AGENT, other, { id: agent.id })),
        ]) {
          assert.deepEqual(
            refused,
            refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          );
        }
      }),
  );
});
