import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { it } from "@effect/vitest";
import {
  AGENT_CALL_FAILURE,
  type AgentOverviewPullRequestAnswerView,
  type AgentPullRequestAnswerView,
  PULL_REQUEST_PART,
  type PullRequestPart,
} from "@repo/features/agent-view";
import {
  AGENT_STATUS,
  type AgentPullRequest,
  type AgentStatus,
  CHANGED_FILE_STATUS,
  CHANGES_BOUNDS,
  CHECK_STATE,
  CHECK_SUMMARY,
  type ListedAgent,
  MERGE_STATE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  REPOSITORY_PULL_REQUEST_CALL_FAILURE,
  type RepositoryChangesAnswerView,
  type RepositoryOverviewChecksAnswerView,
} from "@repo/features/pull-request-view";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { listedAgentOf } from "@repo/features/task-list-live";
import { Deferred, Duration, Effect, PubSub, Stream } from "effect";
import { TestClock } from "effect/testing";
import type { AppHeldById, AppRepositoryPullRequestParts } from "./app-state.js";
import type { HeldKeptStore } from "./held-kept.js";
import type { ListMove } from "./list-moves.js";
import {
  agentPullRequests,
  type ListDrawing,
  type PullRequestListing,
  pullRequestRefusals,
  type RepositoryPullRequestKey,
  repositoryPullRequestParts,
} from "./pull-request-parts.js";
import { polledLive } from "./testing/polled-live.js";
import { agentListRow } from "./testing/task-list-rows.js";
import { windowFocus } from "./window-focus.js";

/**
 * pull-request-parts.test.ts -- what an agent published is asked again as the task list says its pull request or the agent moved, or first names it, and keeps an answer over a later failure; the parts of a pull request a Pull request tab holds by its repository and number are asked again as GitHub says it moved, and its viewed marks hold every answer.
 */

const AGENT = "3c2e1d0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f";
const REVIEWER = "7d6c5b4a-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const TASK = "5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b";
const OWN = "https://github.com/acme/relay/pull/42";
const OTHER = "https://github.com/acme/relay/pull/7";
const WORKSPACE = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

/** A pull request as the task list's line for it stands. */
function line(
  url: string,
  number: number,
  moved: Partial<AgentPullRequest> = {},
): AgentPullRequest {
  return {
    number,
    title: "Send the invite once",
    url,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PENDING,
    additions: 12,
    deletions: 3,
    changedFiles: 2,
    headSha: "a1b2c3d",
    ...moved,
  };
}

/** The pull request part as the service answers it for the pull request at `url`. */
function overview(url: string, number: number): AgentOverviewPullRequestAnswerView {
  return {
    pullRequest: {
      number,
      title: "Send the invite once",
      url,
      state: PULL_REQUEST_STATE.OPEN,
      html: "<p>Sends the invite once.</p>",
      base: "main",
      head: "agent/invite-once",
      createdAt: 1_800_000_000_000,
      mergedAt: null,
      merge: MERGE_STATE.CLEAN,
      requested: [],
    },
  };
}

/** An agent of the list as it lists it, in `status`. */
function agent(id: string, status: AgentStatus): ListedAgent {
  return { ...listedAgentOf(agentListRow(TASK, 1_000), true, undefined), id, status };
}

/** The list with the agent working on its own pull request, and the reviewer's pull request beside it. */
function listing(
  moved: { own?: Partial<AgentPullRequest>; other?: Partial<AgentPullRequest> } = {},
  status: AgentStatus = AGENT_STATUS.RUNNING,
): ListDrawing {
  return {
    taskAgents: [agent(AGENT, status), agent(REVIEWER, AGENT_STATUS.COMPLETED)],
    agentPullRequests: [
      { agentId: AGENT, taskId: TASK, pullRequest: line(OWN, 42, moved.own) },
      { agentId: REVIEWER, taskId: TASK, pullRequest: line(OTHER, 7, moved.other) },
    ],
  };
}

/** Each row of `after` that is not equal to the one of `before` keyed alike, and each of `before` that `after` lets go, as the list's live queries tell them. */
function movesOf<Row>(
  before: readonly Row[],
  after: readonly Row[],
  keyOf: (row: Row) => string,
): ListMove<Row>[] {
  const was = new Map(before.map((row) => [keyOf(row), row]));
  const now = new Map(after.map((row) => [keyOf(row), row]));

  return [...new Set([...was.keys(), ...now.keys()])].flatMap((key) => {
    const move = { was: was.get(key), now: now.get(key) };

    return isDeepStrictEqual(move.was, move.now) ? [] : [move];
  });
}

/** The listing of the drawing `after`, told what moved since `before`, or whole where it is the first. */
function listingOf(before: ListDrawing | undefined, after: ListDrawing): PullRequestListing {
  if (before === undefined) {
    return {
      whole: true,
      agents: [],
      pullRequests: after.agentPullRequests.map((now) => ({ was: undefined, now })),
    };
  }

  return {
    whole: false,
    agents: movesOf(before.taskAgents, after.taskAgents, (row) => row.id),
    pullRequests: movesOf(before.agentPullRequests, after.agentPullRequests, (row) => row.agentId),
  };
}

const PARTS = Object.values(PULL_REQUEST_PART);

/** The parts asked again together as the pull request or its agent moves; the viewed marks move with its head alone, and the pickers' options with nothing. */
const MOVING = [
  PULL_REQUEST_PART.PULL_REQUEST,
  PULL_REQUEST_PART.CHECKS,
  PULL_REQUEST_PART.CONVERSATION,
  PULL_REQUEST_PART.PUBLISHED,
];

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

/** What the agent published as the service answers it: its pull request at `url`. */
function published(url: string, number: number) {
  return { repository: "acme/relay", branch: "agent/invite-once", pullRequest: line(url, number) };
}

/** What each agent published over a fake service, each ask written down by the agent, with the list's drawings handed through `draw`. */
function subject(failing: { failing: boolean } = { failing: false }) {
  return Effect.gen(function* () {
    const asked: string[] = [];
    const told: AppHeldById<AgentPullRequestAnswerView>[] = [];
    const drawings = yield* PubSub.unbounded<PullRequestListing>();

    const parts = yield* agentPullRequests({
      gate: () => true,
      focus: yield* windowFocus,
      ask: (agentId) =>
        Effect.sync(() => {
          asked.push(agentId);

          return failing.failing
            ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
            : published(agentId === AGENT ? OWN : OTHER, agentId === AGENT ? 42 : 7);
        }),
      listings: Effect.map(PubSub.subscribe(drawings), Stream.fromSubscription),
      tell: (held) => void told.push(held),
    });

    let drawnBefore: ListDrawing | undefined;

    return {
      parts,
      asked,
      told,
      draw: (drawn: ListDrawing) =>
        Effect.suspend(() => {
          const listed = listingOf(drawnBefore, drawn);
          drawnBefore = drawn;

          return Effect.andThen(PubSub.publish(drawings, listed), settled);
        }),
    };
  });
}

it.effect(
  "what an agent published is asked again as the list's line for its pull request moves, a head moved by a push among it, and nothing is asked where nothing moved or another's line did",
  () =>
    Effect.gen(function* () {
      const { parts, asked, draw } = yield* subject();
      yield* parts.hold({ agentId: AGENT });
      yield* settled;
      yield* draw(listing());
      asked.length = 0;

      yield* draw(listing());
      yield* draw(listing({ other: { checks: CHECK_SUMMARY.PASSING } }));
      assert.deepEqual(asked, []);

      yield* draw(
        listing({ own: { headSha: "e4f5a6b" }, other: { checks: CHECK_SUMMARY.PASSING } }),
      );
      assert.deepEqual(asked, [AGENT]);
    }),
);

it.effect(
  "what an agent published is asked again as the agent's status moves, its end among it",
  () =>
    Effect.gen(function* () {
      const { parts, asked, draw } = yield* subject();
      yield* parts.hold({ agentId: AGENT });
      yield* settled;
      yield* draw(listing());
      asked.length = 0;

      yield* draw(listing({}, AGENT_STATUS.COMPLETED));

      assert.deepEqual(asked, [AGENT]);
    }),
);

it.effect(
  "what an agent published is asked again as the list first names a pull request it published, which is how a window drawing it from the list hears its branch",
  () =>
    Effect.gen(function* () {
      const { parts, asked, draw } = yield* subject();
      yield* parts.hold({ agentId: AGENT });
      yield* settled;
      const listed = listing();
      yield* draw({
        ...listed,
        agentPullRequests: listed.agentPullRequests.filter((each) => each.agentId !== AGENT),
      });
      asked.length = 0;

      yield* draw(listed);

      assert.deepEqual(asked, [AGENT]);
    }),
);

it.effect(
  "a read whose ask fails holds why until one answers, and an answer stands over a later failure",
  () =>
    Effect.gen(function* () {
      const failing = { failing: true };
      const { parts, told } = yield* subject(failing);

      yield* parts.hold({ agentId: AGENT });
      yield* settled;
      assert.deepEqual(told.at(-1), {
        [AGENT]: { rows: { failure: AGENT_CALL_FAILURE.UNANSWERED } },
      });

      failing.failing = false;
      yield* parts.retry({ agentId: AGENT });
      failing.failing = true;
      yield* parts.retry({ agentId: AGENT });

      assert.deepEqual(told.at(-1), { [AGENT]: { rows: published(OWN, 42) } });
    }),
);

const nextPoll = Effect.andThen(
  settled,
  Effect.andThen(TestClock.adjust(Duration.millis(500)), settled),
);

/** The pull request's row as GitHub's deliveries left it: the minute it last moved, and its head. */
const movedRow = (minute: number, headSha: string) => ({
  number: 42,
  headSha,
  movedAt: Date.UTC(2026, 10, 16, 12, minute),
});

/** One part's slice as the host tells it. */
type ToldPart = AppRepositoryPullRequestParts[keyof AppRepositoryPullRequestParts];

/** The pull request a window holds by its repository, in every part below. */
const HELD = { workspaceId: WORKSPACE, repository: "acme/relay", number: 42 } as const;

/** The account's disk as the held reads keep their answers on it, in memory, each read's answers by their name, one past its bound let go as the local database lets it go. */
function memoryHeldKept(): HeldKeptStore {
  const rows = new Map<string, { readonly version: number; readonly json: string }>();

  const placeOf = (name: { read: string; key: string }) => JSON.stringify([name.read, name.key]);

  return {
    loaded: (name) =>
      Effect.sync(() => {
        const row = rows.get(placeOf(name));

        return row?.version === name.version ? row.json : undefined;
      }),
    kept: (name, json, bound) =>
      Effect.sync(() =>
        json.length > bound.characters
          ? void rows.delete(placeOf(name))
          : void rows.set(placeOf(name), { version: name.version, json }),
      ),
    forgotten: (name) => Effect.sync(() => void rows.delete(placeOf(name))),
  };
}

/** The pull request's changed files as the service answers them at `headSha`: `count` files, each a patch of `characters` characters. */
function changedFiles(
  count: number,
  characters: number,
  headSha = "a1b2c3d".padEnd(40, "0"),
): RepositoryChangesAnswerView {
  const files = Array.from({ length: count }, (_, at) => ({
    path: `src/file-${at}.ts`,
    previousPath: null,
    status: CHANGED_FILE_STATUS.MODIFIED,
    additions: 1,
    deletions: 0,
    patch: "+".repeat(characters),
    omitted: null,
  }));

  return { pullRequest: { url: OWN, headSha, files, truncated: false } };
}

/** The parts of a pull request held by its repository over a fake service, each ask written down by its part, each part's telling kept by its read, its moves as `live` answers them, each part in `failing` failing, kept across a launch in `held` where it is given, every ask left unanswered where `silent`, and every ask refused as no longer the reader's to read where `denied`. */
function repositorySubject(
  failing: Set<PullRequestPart> = new Set(),
  options: {
    readonly held?: HeldKeptStore;
    readonly silent?: boolean;
    readonly denied?: { denied: boolean };
    readonly refusing?: ReadonlySet<PullRequestPart>;
    readonly waiting?: ReadonlyMap<PullRequestPart, Deferred.Deferred<void>>;
    readonly changes?: RepositoryChangesAnswerView;
    readonly checks?: { answer: RepositoryOverviewChecksAnswerView };
    readonly instant?: boolean;
  } = {},
) {
  return Effect.gen(function* () {
    const asked: string[] = [];
    const told = new Map<string, ToldPart>();
    const live = polledLive(["moved"] as const);
    live.set({ moved: [movedRow(0, "a1b2c3d")] });

    const answering =
      <Answer>(part: PullRequestPart, answer: Answer) =>
      (_key: RepositoryPullRequestKey) =>
        Effect.andThen(
          Effect.andThen(
            Effect.sync(() => void asked.push(part)),
            Effect.suspend(() => {
              const gate = options.waiting?.get(part);

              return gate === undefined ? Effect.void : Deferred.await(gate);
            }),
          ),
          options.silent === true
            ? Effect.never
            : Effect.succeed(
                options.denied?.denied === true || options.refusing?.has(part) === true
                  ? { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND }
                  : failing.has(part)
                    ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
                    : answer,
              ),
        );

    const telling = (read: string) => (held: ToldPart) => void told.set(read, held);

    const parts = yield* repositoryPullRequestParts({
      gate: () => true,
      focus: yield* windowFocus,
      ask: {
        pullRequest: answering(PULL_REQUEST_PART.PULL_REQUEST, overview(OWN, 42)),
        checks: (key) =>
          answering(
            PULL_REQUEST_PART.CHECKS,
            options.checks?.answer ?? { pullRequest: { checks: [] } },
          )(key),
        conversation: answering(PULL_REQUEST_PART.CONVERSATION, {
          pullRequest: { reviewers: [], conversation: [], earlier: 0 },
        }),
        published: answering(PULL_REQUEST_PART.PUBLISHED, published(OWN, 42)),
        reviewOptions: answering(PULL_REQUEST_PART.REVIEW_OPTIONS, {
          labels: [],
          users: [],
          teams: [],
        }),
        viewed: answering(PULL_REQUEST_PART.VIEWED, {
          outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
          files: [],
        }),
        changes: answering(
          PULL_REQUEST_PART.CHANGES,
          options.changes ?? changedFiles(1, 10, "a1b2c3d"),
        ),
      },
      moved: {
        seal: (_key, poll, _userId, after) =>
          poll ? live.poll(after) : Effect.succeed(live.first()),
        accountId: () => "user-reader",
      },
      refusals: pullRequestRefusals(options.held),
      instantIn: (workspaceId) => options.instant === true && workspaceId === WORKSPACE,
      tell: {
        [LIVE_READ.REPOSITORY_PULL_REQUEST]: telling(LIVE_READ.REPOSITORY_PULL_REQUEST),
        [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: telling(
          LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
        ),
        [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: telling(
          LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
        ),
        [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: telling(
          LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
        ),
        [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: telling(LIVE_READ.REPOSITORY_REVIEW_OPTIONS),
        [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: telling(
          LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
        ),
        [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: telling(
          LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
        ),
      },
    });

    return { parts, asked, told, live };
  });
}

it.effect(
  "a pull request held by its repository is asked again as GitHub says it moved, its viewed marks and changed files only as its head moved with it, and nothing at the first answer",
  () =>
    Effect.gen(function* () {
      const { parts, asked, live } = yield* repositorySubject();
      yield* Effect.forEach(PARTS, (part) => parts.hold({ part, ...HELD }));
      yield* nextPoll;
      asked.length = 0;

      live.set({ moved: [movedRow(5, "a1b2c3d")] });
      yield* nextPoll;
      assert.deepEqual(asked.toSorted(), MOVING.toSorted());

      asked.length = 0;
      live.set({ moved: [movedRow(9, "e4f5a6b")] });
      yield* nextPoll;
      assert.deepEqual(
        asked.toSorted(),
        [...MOVING, PULL_REQUEST_PART.VIEWED, PULL_REQUEST_PART.CHANGES].toSorted(),
      );
    }),
);

/** A check as the service answers it: `name` of the app `app`, in `state`. */
const check = (
  app: string,
  name: string,
  state: (typeof CHECK_STATE)[keyof typeof CHECK_STATE],
) => ({
  name,
  app,
  state,
  url: null,
  startedAt: null,
  completedAt: null,
});

it.effect(
  "under Instant surfaces a move of the checks alone asks again all but the conversation, unless a read of it a move asked failed, and the checks are merged by app and name over those held",
  () =>
    Effect.gen(function* () {
      const lint = check("actions", "lint", CHECK_STATE.PASSED);
      const checks = { answer: { pullRequest: { checks: [lint] } } };

      const failing = new Set<PullRequestPart>();

      const { parts, asked, told, live } = yield* repositorySubject(failing, {
        checks,
        instant: true,
      });

      const overviewMovedAt = movedRow(0, "a1b2c3d").movedAt;
      live.set({ moved: [{ ...movedRow(0, "a1b2c3d"), overviewMovedAt }] });

      yield* Effect.forEach(PARTS, (part) => parts.hold({ part, ...HELD }));
      yield* nextPoll;
      asked.length = 0;

      // A new check run: GitHub moved the pull request, but nothing beyond its checks.
      const test = check("actions", "test", CHECK_STATE.PENDING);
      checks.answer = { pullRequest: { checks: [{ ...lint }, test] } };
      live.set({ moved: [{ ...movedRow(5, "a1b2c3d"), overviewMovedAt }] });
      yield* nextPoll;

      assert.deepEqual(
        asked.toSorted(),
        [
          PULL_REQUEST_PART.PULL_REQUEST,
          PULL_REQUEST_PART.CHECKS,
          PULL_REQUEST_PART.PUBLISHED,
        ].toSorted(),
      );

      const held = told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS);

      // SAFETY: the checks' slice holds the checks' answers, keyed as the window holds them.
      const rows = (held as AppRepositoryPullRequestParts["repositoryPullRequestChecks"])?.[
        WORKSPACE
      ]?.["acme/relay"]?.["42"]?.rows;

      assert.ok(rows !== undefined && !("failure" in rows));
      assert.deepEqual(rows.pullRequest?.checks, [lint, test]);
      assert.equal(rows.pullRequest?.checks[0], lint);

      // A comment after it moves more than the checks, so every part that moves with it is asked; its conversation's read fails.
      asked.length = 0;
      failing.add(PULL_REQUEST_PART.CONVERSATION);

      live.set({
        moved: [{ ...movedRow(9, "a1b2c3d"), overviewMovedAt: movedRow(9, "").movedAt }],
      });
      yield* nextPoll;
      assert.deepEqual(asked.toSorted(), MOVING.toSorted());

      // A check after it asks the conversation again, since no read has drawn the comment yet.
      asked.length = 0;
      failing.clear();

      live.set({
        moved: [{ ...movedRow(12, "a1b2c3d"), overviewMovedAt: movedRow(9, "").movedAt }],
      });
      yield* nextPoll;
      assert.deepEqual(asked.toSorted(), MOVING.toSorted());
    }),
);

it.effect(
  "the changed files are asked once for a push, not again as a window holds them again at the head they were read at, and again on Try again",
  () =>
    Effect.gen(function* () {
      const { parts, asked, live } = yield* repositorySubject();
      const part = { part: PULL_REQUEST_PART.CHANGES, ...HELD } as const;
      const changesAsked = () => asked.filter((each) => each === PULL_REQUEST_PART.CHANGES).length;

      yield* Effect.scoped(Effect.andThen(parts.hold(part), nextPoll));
      yield* Effect.scoped(Effect.andThen(parts.hold(part), nextPoll));
      assert.equal(changesAsked(), 1);

      yield* parts.hold(part);
      live.set({ moved: [movedRow(9, "e4f5a6b")] });
      yield* nextPoll;
      yield* nextPoll;
      assert.equal(changesAsked(), 2);

      yield* parts.retry(part);
      assert.equal(changesAsked(), 3);
    }),
);

it.effect("changed files read without their head are asked again as a new head is heard", () =>
  Effect.gen(function* () {
    const headless: RepositoryChangesAnswerView = {
      pullRequest: { url: OWN, files: [], truncated: false },
    };

    const { parts, asked, live } = yield* repositorySubject(new Set(), { changes: headless });
    yield* parts.hold({ part: PULL_REQUEST_PART.CHANGES, ...HELD });
    yield* nextPoll;
    asked.length = 0;

    live.set({ moved: [movedRow(9, "e4f5a6b")] });
    yield* nextPoll;
    assert.deepEqual(asked, [PULL_REQUEST_PART.CHANGES]);
  }),
);

it.effect(
  "the viewed marks hold every answer, so a read that fails after one landed takes the marks away",
  () =>
    Effect.gen(function* () {
      const failing = new Set<PullRequestPart>();
      const { parts, told } = yield* repositorySubject(failing);
      const key = { part: PULL_REQUEST_PART.VIEWED, ...HELD } as const;

      yield* parts.hold(key);
      yield* settled;
      failing.add(PULL_REQUEST_PART.VIEWED);
      yield* parts.retry(key);

      assert.deepEqual(told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED), {
        [WORKSPACE]: {
          "acme/relay": { "42": { rows: { failure: AGENT_CALL_FAILURE.UNANSWERED } } },
        },
      });
    }),
);

it.effect(
  "a pull request's parts read before a relaunch are laid kept as a window holds them after, before the service answers, and a part whose read failed is never kept",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const before = yield* repositorySubject(new Set([PULL_REQUEST_PART.CHECKS]), { held });
      const shown = [PULL_REQUEST_PART.PULL_REQUEST, PULL_REQUEST_PART.CHECKS] as const;
      yield* Effect.scoped(
        Effect.andThen(
          Effect.forEach(shown, (part) => before.parts.hold({ part, ...HELD })),
          settled,
        ),
      );

      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* Effect.forEach(shown, (part) => after.parts.hold({ part, ...HELD }));
      yield* settled;

      assert.deepEqual(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST), {
        [WORKSPACE]: { "acme/relay": { "42": { rows: overview(OWN, 42), kept: true } } },
      });
      assert.equal(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS), undefined);
    }),
);

/** The changed files read once before a relaunch, as `answer`, and what the window is told of them after it, before the service answers. */
function changesAfterRelaunch(answer: RepositoryChangesAnswerView) {
  return Effect.gen(function* () {
    const held = memoryHeldKept();
    const part = { part: PULL_REQUEST_PART.CHANGES, ...HELD } as const;
    const before = yield* repositorySubject(new Set(), { held, changes: answer });
    yield* Effect.scoped(Effect.andThen(before.parts.hold(part), settled));

    const after = yield* repositorySubject(new Set(), { held, silent: true });
    yield* after.parts.hold(part);
    yield* settled;

    return after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES);
  });
}

it.effect(
  "a pull request's changed files read before a relaunch are laid kept as a window holds them after, before the service answers",
  () =>
    Effect.gen(function* () {
      const answer = changedFiles(2, 40);

      assert.deepEqual(yield* changesAfterRelaunch(answer), {
        [WORKSPACE]: { "acme/relay": { "42": { rows: answer, kept: true } } },
      });
    }),
);

it.effect("changed files past a kept answer's room are not kept, so they are read as before", () =>
  Effect.gen(function* () {
    // Note that three patches at the service's own bound each come to more than one kept answer's room.
    const answer = changedFiles(3, CHANGES_BOUNDS.MAX_PATCH_CHARS);

    assert.equal(yield* changesAfterRelaunch(answer), undefined);
  }),
);

it.effect(
  "a refusal that the reader may no longer read a pull request takes the place of what was read before on the screen, and lets go of its kept copy at once, while the window still holds it",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const part = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const denied = { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND };
      const access = { denied: false };

      const read = (subject: { told: Map<string, ToldPart> }) =>
        subject.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION);

      const open = yield* repositorySubject(new Set(), { held, denied: access });
      yield* open.parts.hold(part);
      yield* settled;
      // Note that an answer is kept once its stretch of answers settles, so the clock is moved past it.
      yield* TestClock.adjust(Duration.seconds(30));
      yield* settled;

      const between = yield* repositorySubject(new Set(), { held, silent: true });
      yield* Effect.scoped(Effect.andThen(between.parts.hold(part), settled));
      assert.equal(read(between)?.[WORKSPACE]?.["acme/relay"]?.["42"]?.kept, true);
      access.denied = true;
      yield* open.parts.retry(part);
      yield* settled;
      assert.deepEqual(read(open), {
        [WORKSPACE]: { "acme/relay": { "42": { rows: denied } } },
      });

      // Note that the window still holds the pull request, as a process ended with its screen open leaves it, so nothing kept is drawn at the next launch, which reads it anew.
      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* after.parts.hold(part);
      yield* settled;
      assert.equal(read(after), undefined);
    }),
);

it.effect(
  "a refusal on one part of a pull request lets go of every part the device kept of it, so its conversation is never drawn from the disk after its checks were refused",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const conversation = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;

      const before = yield* repositorySubject(new Set(), { held });
      yield* Effect.scoped(Effect.andThen(before.parts.hold(conversation), settled));

      const refused = yield* repositorySubject(new Set(), {
        held,
        refusing: new Set([PULL_REQUEST_PART.CHECKS]),
      });

      yield* Effect.scoped(Effect.andThen(refused.parts.hold(checks), settled));

      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* after.parts.hold(conversation);
      yield* settled;
      assert.equal(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), undefined);
    }),
);

it.effect(
  "a part's answer asked before another part was refused lands as that refusal, drawn and kept as nothing read before, and the refused part is asked again once, as the refusal is first heard, and no more",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const answering = yield* Deferred.make<void>();
      const conversation = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;

      const open = yield* repositorySubject(new Set(), {
        held,
        refusing: new Set([PULL_REQUEST_PART.CHECKS]),
        waiting: new Map([[PULL_REQUEST_PART.CONVERSATION, answering]]),
      });

      yield* open.parts.hold(conversation);
      yield* open.parts.hold(checks);
      yield* settled;
      yield* Deferred.succeed(answering, undefined);
      yield* settled;
      yield* TestClock.adjust(Duration.seconds(30));
      yield* settled;

      assert.deepEqual(open.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), {
        [WORKSPACE]: {
          "acme/relay": {
            "42": { rows: { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND } },
          },
        },
      });
      assert.equal(open.asked.filter((part) => part === PULL_REQUEST_PART.CHECKS).length, 2);

      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* after.parts.hold(conversation);
      yield* settled;
      assert.equal(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), undefined);
    }),
);

it.effect(
  "a Try again on a pull request refused this session reads it anew, so access given back draws its answer",
  () =>
    Effect.gen(function* () {
      const refusing = new Set<PullRequestPart>([PULL_REQUEST_PART.CHECKS]);
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;
      const open = yield* repositorySubject(new Set(), { held: memoryHeldKept(), refusing });

      yield* open.parts.hold(checks);
      yield* settled;
      refusing.clear();
      yield* open.parts.retry(checks);
      yield* settled;

      assert.deepEqual(open.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS), {
        [WORKSPACE]: { "acme/relay": { "42": { rows: { pullRequest: { checks: [] } } } } },
      });
    }),
);

it.effect(
  "an answer read just before its pull request was refused, still waiting to be kept, is never kept after the refusal",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const conversation = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;

      const open = yield* repositorySubject(new Set(), {
        held,
        refusing: new Set([PULL_REQUEST_PART.CHECKS]),
      });

      yield* open.parts.hold(conversation);
      yield* settled;
      yield* open.parts.hold(checks);
      yield* settled;
      yield* TestClock.adjust(Duration.seconds(30));
      yield* settled;

      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* after.parts.hold(conversation);
      yield* settled;
      assert.equal(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), undefined);
    }),
);

it.effect(
  "an answer read before its pull request was refused is never kept, though a Try again lets go of the refusal before the part asked again answers and the window lets it go",
  () =>
    Effect.gen(function* () {
      const held = memoryHeldKept();
      const refusing = new Set<PullRequestPart>([PULL_REQUEST_PART.CHECKS]);
      const waiting = new Map<PullRequestPart, Deferred.Deferred<void>>();
      const conversation = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;
      const open = yield* repositorySubject(new Set(), { held, refusing, waiting });

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* open.parts.hold(conversation);
          yield* settled;
          // Note that the conversation asked again as the refusal is heard never answers, so it holds what it read before as the window lets it go.
          waiting.set(PULL_REQUEST_PART.CONVERSATION, yield* Deferred.make<void>());
          yield* open.parts.hold(checks);
          yield* settled;
          refusing.clear();
          yield* open.parts.retry(checks);
        }),
      );

      const after = yield* repositorySubject(new Set(), { held, silent: true });
      yield* after.parts.hold(conversation);
      yield* settled;
      assert.equal(after.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), undefined);
    }),
);

it.effect(
  "a refusal heard on one part stands every part a window holds of that pull request as the refusal, what it drew before among them, on a host that keeps nothing too",
  () =>
    Effect.gen(function* () {
      const conversation = { part: PULL_REQUEST_PART.CONVERSATION, ...HELD } as const;
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;

      const open = yield* repositorySubject(new Set(), {
        refusing: new Set([PULL_REQUEST_PART.CHECKS]),
      });

      yield* open.parts.hold(conversation);
      yield* settled;
      yield* open.parts.hold(checks);
      yield* settled;

      assert.deepEqual(open.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION), {
        [WORKSPACE]: {
          "acme/relay": {
            "42": { rows: { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND } },
          },
        },
      });
    }),
);

it.effect(
  "a pull request refused in one session reads anew in the next, as another account signed in reads it",
  () =>
    Effect.gen(function* () {
      const refusing = new Set<PullRequestPart>([PULL_REQUEST_PART.CHECKS]);
      const checks = { part: PULL_REQUEST_PART.CHECKS, ...HELD } as const;
      const open = yield* repositorySubject(new Set(), { held: memoryHeldKept(), refusing });

      yield* Effect.scoped(Effect.andThen(open.parts.hold(checks), settled));
      yield* open.parts.end;
      refusing.clear();
      yield* open.parts.open;
      yield* open.parts.hold(checks);
      yield* settled;

      assert.deepEqual(open.told.get(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS), {
        [WORKSPACE]: { "acme/relay": { "42": { rows: { pullRequest: { checks: [] } } } } },
      });
    }),
);
