import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { SETTINGS_PAGE } from "@repo/settings";
import { Clock, Duration, Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { settled, subject } from "./testing/agents-subject.js";
import {
  fakeService,
  INVITES,
  INVITES_TEXT,
  task,
  subject as tasksSubject,
} from "./testing/tasks-subject.js";
import { viewWarming } from "./view-warming.js";
import { WARM_VIEW, type WarmView } from "./warm-view.js";

const WORKSPACE_ID = "workspace-acme";
const SERVICE_TAKES = 300;

const pullRequest = (number: number): WarmView => ({
  kind: WARM_VIEW.PULL_REQUEST,
  workspaceId: WORKSPACE_ID,
  repository: "acme/relay",
  number,
});

const passes = (millis: number) =>
  Effect.andThen(settled, Effect.andThen(TestClock.adjust(Duration.millis(millis)), settled));

function countedFollows() {
  const standing = new Set<string>();
  const taken: string[] = [];

  const follow = (name: string) => ({
    hold: (
      key: { readonly workspaceId?: string | undefined; readonly taskId?: string } | undefined,
    ) => {
      const read = `${name} ${JSON.stringify(key)}`;

      return Effect.asVoid(
        Effect.acquireRelease(
          Effect.sync(() => {
            taken.push(read);
            standing.add(read);
          }),
          () => Effect.sync(() => standing.delete(read)),
        ),
      );
    },
    retry: () => Effect.void,
  });

  return {
    taken,
    standing,
    follows: {
      HOSTS_FOLLOW: follow("hosts"),
      INSTALLED_SKILLS_FOLLOW: follow("skills"),
      INTEGRATIONS_FOLLOW: follow("integrations"),
      MACHINES_FOLLOW: follow("machines"),
      MCP_CLIENTS_FOLLOW: follow("mcpClients"),
      MEMORIES_FOLLOW: follow("memories"),
      AGENTS_MODELS_FOLLOW: follow("models"),
      PROVIDER_KEYS_FOLLOW: follow("providerKeys"),
      PULL_REQUESTS_PART_FOLLOW: follow("pullRequest"),
      TASKS_HELD_FOLLOW: follow("heldTask"),
      TASKS_REPOSITORIES_FOLLOW: follow("repositories"),
      WORKSPACE_ENVIRONMENT_FOLLOW: follow("environment"),
      WORKSPACE_INTEGRATIONS_FOLLOW: follow("workspaceIntegrations"),
      WORKSPACE_INVITATIONS_FOLLOW: follow("invitations"),
      WORKSPACE_MEMBERS_FOLLOW: follow("members"),
      WORKSPACE_SANDBOX_SETUP_FOLLOW: follow("sandboxSetup"),
      WORKSPACE_SANDBOX_SIZE_FOLLOW: follow("sandboxSize"),
    },
  };
}

const pullRequestsOf = (reads: Iterable<string>) => [
  ...new Set([...reads].map((read) => Number(/"number":(\d+)/u.exec(read)?.[1]))),
];

const opened = (options: { readonly pointedFor: number | undefined }) =>
  Effect.gen(function* () {
    let requests = 0;

    const harness = yield* subject({
      pullRequests: {
        overviewConversation: () =>
          Effect.gen(function* () {
            requests += 1;
            yield* Effect.sleep(Duration.millis(SERVICE_TAKES));

            return { pullRequest: { reviewers: [], conversation: [], earlier: 0 } };
          }),
      },
    });

    const warming = yield* viewWarming({ ...countedFollows().follows, ...harness.acts });

    if (options.pointedFor !== undefined) {
      yield* warming.point({ view: pullRequest(42) });
      yield* passes(options.pointedFor);
      yield* warming.point({});
    }

    const clickedAt = yield* Clock.currentTimeMillis;

    yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
      part: PULL_REQUEST_PART.CONVERSATION,
      workspaceId: WORKSPACE_ID,
      repository: "acme/relay",
      number: 42,
    });
    yield* settled;

    const drawn = () =>
      harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION).at(-1)?.[
        WORKSPACE_ID
      ]?.["acme/relay"]?.["42"]?.rows !== undefined;

    while (!drawn()) yield* passes(10);

    return { waited: (yield* Clock.currentTimeMillis) - clickedAt, requests };
  });

it.effect(
  "a view pointed at before it is opened is drawn from the read already taken, with no second request, where one opened cold waits for the whole answer",
  () =>
    Effect.gen(function* () {
      const cold = yield* opened({ pointedFor: undefined });
      const warm = yield* opened({ pointedFor: 400 });
      const partly = yield* opened({ pointedFor: 200 });
      const brushed = yield* opened({ pointedFor: 40 });

      assert.deepEqual(
        { cold, warm, partly, brushed },
        {
          cold: { waited: 300, requests: 1 },
          warm: { waited: 0, requests: 1 },
          partly: { waited: 180, requests: 1 },
          brushed: { waited: 300, requests: 1 },
        },
      );
    }),
);

const openedTask = (options: { readonly pointedFor: number | undefined }) =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
    const answered = service.open;
    service.open = (taskId) =>
      Effect.andThen(Effect.sleep(Duration.millis(SERVICE_TAKES)), answered(taskId));

    const harness = yield* tasksSubject(service);

    const warming = yield* viewWarming({ ...countedFollows().follows, ...harness.tasks.acts });

    if (options.pointedFor !== undefined) {
      yield* warming.point({ view: { kind: WARM_VIEW.TASK, taskId: INVITES } });
      yield* passes(options.pointedFor);
      yield* warming.point({});
    }

    const pressedAt = yield* Clock.currentTimeMillis;
    yield* harness.holdDescription(INVITES);
    yield* settled;

    while (harness.description(INVITES) === undefined) yield* passes(10);

    return {
      waited: (yield* Clock.currentTimeMillis) - pressedAt,
      requests: service.reads.filter((read) => read === `open:${INVITES}`).length,
    };
  });

it.effect(
  "a task pointed at before it is pressed is drawn from the read already taken, with no second request",
  () =>
    Effect.gen(function* () {
      assert.deepEqual(
        {
          cold: yield* openedTask({ pointedFor: undefined }),
          warm: yield* openedTask({ pointedFor: 400 }),
          partly: yield* openedTask({ pointedFor: 200 }),
          brushed: yield* openedTask({ pointedFor: 40 }),
        },
        {
          cold: { waited: 300, requests: 1 },
          warm: { waited: 0, requests: 1 },
          partly: { waited: 180, requests: 1 },
          brushed: { waited: 300, requests: 1 },
        },
      );
    }),
);

it.effect("a pointer swept over many views reads only the one it rests on", () =>
  Effect.gen(function* () {
    const { follows, taken } = countedFollows();
    const warming = yield* viewWarming(follows);

    for (let number = 1; number <= 20; number += 1) {
      yield* warming.point({ view: pullRequest(number) });
      yield* passes(30);
      yield* warming.point({});
    }

    yield* passes(1000);
    const swept = [...taken];
    yield* warming.point({ view: pullRequest(21) });
    yield* passes(80);
    yield* warming.point({ view: pullRequest(21) });
    yield* passes(80);

    assert.deepEqual(swept, []);
    assert.deepEqual(pullRequestsOf(taken), [21]);
    assert.equal(taken.length, new Set(taken).size);
  }),
);

it.effect(
  "at most four views stay warm, the oldest let go first, each for ten seconds, and signing out lets go of every one",
  () =>
    Effect.gen(function* () {
      const { follows, standing } = countedFollows();
      const warming = yield* viewWarming(follows);

      const rested = (view: WarmView) => Effect.andThen(warming.point({ view }), passes(100));

      for (const number of [1, 2, 3, 4, 5, 6]) yield* rested(pullRequest(number));
      const most = pullRequestsOf(standing);
      yield* passes(10_000);
      const later = [...standing];
      yield* rested(pullRequest(7));
      yield* warming.point({ view: pullRequest(8) });
      yield* warming.reset;
      yield* passes(100);

      assert.deepEqual(most, [3, 4, 5, 6]);
      assert.deepEqual(later, []);
      assert.deepEqual([...standing], []);
    }),
);

it.effect(
  "a settings page warms its own reads, and a page with none asks nothing and lets go of no other view",
  () =>
    Effect.gen(function* () {
      const { follows, standing, taken } = countedFollows();
      const scope = yield* Scope.make();
      const warming = yield* Scope.provide(viewWarming(follows), scope);

      const rested = (page: (typeof SETTINGS_PAGE)[keyof typeof SETTINGS_PAGE]) =>
        Effect.andThen(
          warming.point({ view: { kind: WARM_VIEW.SETTINGS, page, workspaceId: WORKSPACE_ID } }),
          passes(100),
        );

      yield* rested(SETTINGS_PAGE.PREFERENCES);
      const none = [...taken];

      for (const number of [1, 2, 3, 4]) {
        yield* warming.point({ view: pullRequest(number) });
        yield* passes(100);
      }

      yield* rested(SETTINGS_PAGE.PREFERENCES);
      const kept = pullRequestsOf(standing);
      taken.length = 0;
      yield* rested(SETTINGS_PAGE.HOSTS);
      const hosts = taken.map((read) => read.split(" ")[0]);
      taken.length = 0;
      yield* rested(SETTINGS_PAGE.AGENTS);
      const agents = [...taken];
      yield* Scope.close(scope, Exit.void);

      assert.deepEqual(none, []);
      assert.deepEqual(kept, [1, 2, 3, 4]);
      assert.deepEqual(hosts, ["hosts", "machines"]);
      assert.deepEqual(agents, [
        `providerKeys {"workspaceId":"${WORKSPACE_ID}"}`,
        `models {"workspaceId":"${WORKSPACE_ID}"}`,
      ]);
    }),
);
