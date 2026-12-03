import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
  type AutomationRunsLiveAnswer,
  type AutomationsLiveRows,
} from "@repo/features/automation-live";
import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationFollow,
} from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
} from "@repo/features/automation-wire";
import { LIVE_READ, type LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { GATEWAY_EVENT, type GatewayEventKind } from "@repo/gateway";
import { entityPool } from "@repo/sync";
import type { WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import type { AppAutomationReads } from "./app-state.js";
import { type AutomationsClient, composeAutomations } from "./compose-automations.js";
import type { HeldKeptStore } from "./held-kept.js";
import { memoryKept } from "./testing/memory-kept.js";
import { type PolledLive, polledLive } from "./testing/polled-live.js";
import { tellingsOf } from "./testing/told-live.js";

const AUTOMATION_ID = "3f0e6f5c-7d1a-4f6e-9a55-1b2c3d4e5f60";
const WORKSPACE_ID = "workspace-1";

const ACCOUNT_ID = "account-1";

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

/** Settled past the spacing a follow keeps between two polls, so a live read's next answer lands. */
const polledAgain = Effect.andThen(TestClock.adjust("1 second"), settled);

const SCHEDULE = {
  kind: AUTOMATION_TRIGGER.SCHEDULE,
  cron: "0 9 * * 1-5",
  timezone: "UTC",
} as const;

const SUMMARY = {
  id: AUTOMATION_ID,
  taskId: null,
  taskName: null,
  workspaceId: WORKSPACE_ID,
  name: "Triage new issues",
  enabled: true,
  pausedReason: null,
  trigger: SCHEDULE,
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the issues opened today." },
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: 10,
  lastRun: null,
  createdAt: 1,
} as const;

const ROW: AutomationsLiveRows["automations"][number] = {
  id: AUTOMATION_ID,
  userId: ACCOUNT_ID,
  taskId: null,
  taskName: null,
  name: SUMMARY.name,
  enabled: true,
  trigger: SCHEDULE,
  action: SUMMARY.action,
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: 10,
  organizationId: WORKSPACE_ID,
  scope: AUTOMATION_SCOPE.PERSONAL,
  repositories: ["acme/web"],
  taskRepository: null,
  targetKind: AUTOMATION_TARGET.NEW_AGENT,
  targetAgentId: null,
  archiveSuccessful: false,
  slackDelivery: false,
  preset: null,
  createdAt: 1,
  mine: true,
  runId: null,
  runFiring: null,
  runStatus: null,
  runReason: null,
  runFiredAt: null,
  runSettledAt: null,
  agentId: null,
  agentTitle: null,
  agentCreatedAt: null,
  ownKey: null,
  turnId: null,
  turnStatus: null,
  cancelRequested: null,
  turnQueuedAt: null,
  turnSettledAt: null,
  turnSessionEnded: null,
  awaitingLineAt: null,
  failureWord: null,
};

const CREATE = {
  workspaceId: WORKSPACE_ID,
  repositories: ["acme/web"],
  name: SUMMARY.name,
  trigger: SCHEDULE,
  action: SUMMARY.action,
};

type Replies = {
  change: Effect.Success<ReturnType<AutomationsClient["change"]>>;
  create: Effect.Success<ReturnType<AutomationsClient["create"]>>;
  createAnswered: Effect.Effect<void>;
  run: Effect.Success<ReturnType<AutomationsClient["runNow"]>>;
  /** What happens while a Run now is out, before it answers. */
  runAnswered: Effect.Effect<void>;
  runs: Effect.Success<ReturnType<AutomationsClient["runs"]>>;
  /** What happens while an older page of runs is out, before it answers. */
  runsAnswered: Effect.Effect<void>;
  workspaceRuns: Effect.Success<ReturnType<AutomationsClient["workspaceRuns"]>>;
  /** What happens while a page of a workspace's runs is out, before it answers. */
  workspaceRunsAnswered: Effect.Effect<void>;
};

type Live = {
  readonly list: PolledLive<"automations", typeof LIVE_SIGNED_OUT>;
  readonly workspaceRuns: PolledLive<"runs">;
  runs?: AutomationRunsLiveAnswer;
  /** The runs' live read as one that moves, answering in place of `runs` where set. */
  runsLive?: PolledLive<"runs">;
  runsPolled?: { readonly failure: typeof AUTOMATION_CALL_FAILURE.NOT_FOUND };
  workspaceRunsUnanswered?: boolean;
};

function fakeService(options: { replaceRefused?: boolean } = {}) {
  const asked: unknown[] = [];

  const live: Live = {
    list: polledLive<"automations", typeof LIVE_SIGNED_OUT>(["automations"]),
    workspaceRuns: polledLive<"runs">(["runs"]),
  };

  live.list.set({ automations: [] });
  live.workspaceRuns.set({ runs: [] });

  const replies: Replies = {
    change: { automation: SUMMARY },
    create: { automation: SUMMARY },
    createAnswered: Effect.void,
    run: { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND },
    runAnswered: Effect.void,
    runs: { runs: [] },
    runsAnswered: Effect.void,
    workspaceRuns: { runs: [] },
    workspaceRunsAnswered: Effect.void,
  };

  const answer =
    <A>(name: string, value: () => A) =>
    (params: Parameters<AutomationsClient[keyof AutomationsClient]>[0]) =>
      Effect.sync(() => {
        asked.push([name, params]);

        return value();
      });

  const client: AutomationsClient = {
    create: (params) =>
      Effect.andThen(
        Effect.suspend(() => replies.createAnswered),
        answer("create", () => replies.create)(params),
      ),
    change: answer("change", () => replies.change),
    remove: answer("remove", () => ({ deleted: true }) as const),
    runNow: (params) =>
      Effect.andThen(
        Effect.suspend(() => replies.runAnswered),
        answer("run", () => replies.run)(params),
      ),
    runs: (params) =>
      Effect.andThen(
        Effect.suspend(() => replies.runsAnswered),
        answer("runs", () => replies.runs)(params),
      ),
    workspaceRuns: (params) =>
      Effect.andThen(
        Effect.suspend(() => replies.workspaceRunsAnswered),
        answer("workspaceRuns", () => replies.workspaceRuns)(params),
      ),
    replaceWebhookSecret: answer("replace", () =>
      options.replaceRefused === true
        ? { failure: AUTOMATION_CALL_FAILURE.NOT_PERMITTED }
        : { automation: SUMMARY },
    ),
    // SAFETY: each declared read the client is asked for answers its own script's rows, as its declaration's answer.
    liveRead: ((
      read: { readonly name: string },
      params: { readonly workspaceId?: string; readonly id?: string; readonly userId?: string },
      poll?: { readonly after?: string | undefined },
    ) =>
      Effect.suspend((): Effect.Effect<unknown> => {
        switch (read.name) {
          case AUTOMATIONS_READ.name:
            return poll !== undefined
              ? live.list.poll(poll.after)
              : Effect.sync(() => {
                  asked.push(["list-live", params.workspaceId, params.userId]);

                  return live.list.first();
                });
          case AUTOMATION_RUNS_READ.name:
            if (live.runsLive !== undefined) {
              return poll !== undefined
                ? live.runsLive.poll(poll.after)
                : Effect.sync(() => live.runsLive?.first());
            }

            return poll !== undefined
              ? live.runsPolled === undefined
                ? Effect.never
                : Effect.as(Effect.repeat(Effect.yieldNow, { times: 20 }), live.runsPolled)
              : Effect.sync(() => {
                  asked.push(["runs-live", params.id, params.userId]);

                  return live.runs ?? { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND };
                });
          case AUTOMATION_WORKSPACE_RUNS_READ.name:
            if (live.workspaceRunsUnanswered === true) return Effect.never;

            return poll !== undefined
              ? live.workspaceRuns.poll(poll.after)
              : Effect.sync(() => live.workspaceRuns.first());
          default:
            return assert.fail(`no script answers the live read ${read.name}`);
        }
      })) as AutomationsClient["liveRead"],
  };

  return { client, asked, live, replies };
}

function subject(
  options: {
    signedIn?: boolean;
    sendsNetwork?: boolean;
    replaceRefused?: boolean;
    held?: HeldKeptStore;
    instant?: boolean;
  } = {},
) {
  return Effect.gen(function* () {
    const service = fakeService(options);
    const emitted: { kind: GatewayEventKind; payload: WireValue }[] = [];

    const composer = yield* composeAutomations({
      kernel: {
        runMode: { sendsNetwork: options.sendsNetwork ?? true },
        now: () => 0,
        createId: () => AUTOMATION_ID,
        hostedServiceBaseUrl: "https://service.example",
        emit: (kind, payload) => emitted.push({ kind, payload }),
      },
      account: { capabilitiesActive: () => options.signedIn ?? true },
      accountId: () => (options.signedIn === false ? undefined : ACCOUNT_ID),
      client: service.client,
      pool: yield* entityPool(),
      held: options.held,
      instant: () => options.instant ?? false,
    }).pipe(Effect.provide(noNetwork));

    const hold = (key: AutomationFollow) => composer.acts.AUTOMATIONS_FOLLOW.hold(key);

    const toldOf = <Read extends keyof AppAutomationReads>(read: Read) =>
      // SAFETY: the host tells each automations slice whole, as built.
      tellingsOf(emitted, read) as AppAutomationReads[Read][];

    const told = () =>
      emitted.flatMap((each) =>
        each.kind === GATEWAY_EVENT.LIVE_READ_CHANGED ? [each.payload] : [],
      );

    const listed = () =>
      toldOf(LIVE_READ.AUTOMATIONS).flatMap((held) => {
        const automations = held[WORKSPACE_ID]?.rows;

        return automations === undefined
          ? []
          : [automations.map(({ id, enabled }) => ({ id, enabled }))];
      });

    return {
      hold,
      acts: composer.acts,
      asked: service.asked,
      live: service.live,
      replies: service.replies,
      told,
      toldOf,
      listed,
      open: composer.open,
      reset: composer.reset,
      options,
    };
  });
}

const WORKSPACE = { kind: AUTOMATION_FOLLOW.WORKSPACE, id: WORKSPACE_ID } as const;

it.effect(
  "a new webhook secret is minted here, only its hash is sent to the service, and the secret is answered to the window that asked, as a webhook's made or changed to is, never on app state; a refused replacement answers no secret",
  () =>
    Effect.gen(function* () {
      const { hold, acts, asked, live, replies, told } = yield* subject();
      const refusing = yield* subject({ replaceRefused: true });
      const closed = yield* subject({ signedIn: false });
      const named = { automationId: AUTOMATION_ID };
      const webhook = { ...SUMMARY, trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } } as const;
      live.list.set({ automations: [ROW] });
      yield* hold(WORKSPACE);
      yield* settled;
      replies.create = {
        automation: { ...webhook, id: "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e" },
        webhookSecret: "secret-the-service-made",
      };
      replies.change = { automation: webhook, webhookSecret: "secret-a-change-made" };

      const created = yield* acts.AUTOMATIONS_CREATE({
        ...CREATE,
        trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
      });

      const changed = yield* acts.AUTOMATIONS_CHANGE({
        ...named,
        change: { trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } },
      });

      const made = yield* acts.AUTOMATIONS_NEW_WEBHOOK_SECRET(named);
      const refused = yield* refusing.acts.AUTOMATIONS_NEW_WEBHOOK_SECRET(named);
      const unasked = yield* closed.acts.AUTOMATIONS_NEW_WEBHOOK_SECRET(named);

      const secret = "webhookSecret" in made ? (made.webhookSecret ?? "") : "";
      assert.match(
        secret,
        /^[A-Za-z0-9_-]{43}$/,
        "a secret of 32 random bytes is answered as unpadded base64url",
      );
      assert.deepEqual(made, { automation: SUMMARY, webhookSecret: secret });
      assert.deepEqual(created, replies.create);
      assert.deepEqual(changed, replies.change);
      assert.deepEqual(
        asked.filter((each) => Array.isArray(each) && each[0] === "replace"),
        [
          [
            "replace",
            { ...named, webhookSecretHash: createHash("sha256").update(secret).digest("hex") },
          ],
        ],
      );
      assert.ok(!JSON.stringify(asked).includes(secret), "the service is sent the hash alone");
      assert.ok(told().length > 1, "the writes were drawn on the held list");

      for (const minted of [secret, "secret-the-service-made", "secret-a-change-made"]) {
        assert.ok(!JSON.stringify(told()).includes(minted), "no window's app state holds a secret");
      }

      assert.deepEqual(refused, { failure: AUTOMATION_CALL_FAILURE.NOT_PERMITTED });
      assert.deepEqual(unasked, { failure: AUTOMATION_CALL_FAILURE.UNANSWERED });
      assert.deepEqual(closed.asked, []);
    }),
);

/** The run fired at `at`, an id that sorts with it, as the live read answers it and as a page of the history does. */
function runAt(at: number) {
  const id = `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`;
  const settledAt = at + 1;
  const firing = { kind: AUTOMATION_FIRING.MANUAL } as const;
  const status = AUTOMATION_RUN_STATUS.SKIPPED;

  const summary: AutomationRunSummary = {
    id,
    firing,
    status,
    reason: null,
    agent: null,
    firedAt: at,
    settledAt,
  };

  const row = {
    ...summary,
    agentId: null,
    agentTitle: null,
    agentCreatedAt: null,
    ownKey: null,
    turnId: null,
    turnStatus: null,
    cancelRequested: null,
    turnQueuedAt: null,
    turnSettledAt: null,
    turnSessionEnded: null,
    awaitingLineAt: null,
    failureWord: null,
  };

  return { id, summary, row };
}

/** The runs fired from `newest` down to `oldest`, newest first, as a history answers them. */
const firedDown = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_, index) => runAt(newest - index));

/** `runs`' summaries, each started by the one agent, at work, as a page of the history answers runs that agent took on in turn. */
const byOneAgent = (runs: ReturnType<typeof firedDown>) =>
  runs.map(({ summary }) => ({
    ...summary,
    agent: { id: "agent-1", title: null, status: AGENT_STATUS.RUNNING, ownKey: true },
  }));

it.effect(
  "with Instant surfaces on, an automation's runs past its newest page are read below the runs drawn and kept there as the live read's newest page is joined on by id, no run drawn moving and none lost to a page read meanwhile; turned off, the older runs go with the next answer; off, nothing older is asked",
  () =>
    Effect.gen(function* () {
      const paging = yield* subject({ instant: true });
      const off = yield* subject();
      const runs = { kind: AUTOMATION_FOLLOW.RUNS, id: AUTOMATION_ID } as const;
      const older = { automationId: AUTOMATION_ID, workspaceId: WORKSPACE_ID };

      const firedAts = (newest: number, oldest: number) =>
        firedDown(newest, oldest).map((run) => run.summary.firedAt);

      const held = (each: typeof paging) =>
        each.toldOf(LIVE_READ.AUTOMATION_RUNS).at(-1)?.[AUTOMATION_ID]?.rows;

      const drawn = (each: typeof paging) => held(each)?.map((run) => run.firedAt);

      const runsAsked = (each: typeof paging) =>
        each.asked.filter((asked) => Array.isArray(asked) && asked[0] === "runs");

      for (const each of [paging, off]) {
        each.live.runsLive = polledLive<"runs">(["runs"]);
        each.live.runsLive.set({ runs: firedDown(59, 10).map((run) => run.row) });
        each.replies.runs = { runs: firedDown(9, 0).map((run) => run.summary) };
        yield* each.hold(runs);
      }

      yield* settled;

      // A run fired while the first older page is out moves where the window is read below, so that page lays nothing over it.
      paging.replies.runsAnswered = Effect.andThen(
        Effect.sync(() =>
          paging.live.runsLive?.set({ runs: firedDown(60, 11).map((run) => run.row) }),
        ),
        settled,
      );

      const raced = yield* paging.acts.AUTOMATIONS_RUNS_OLDER(older);
      assert.deepEqual(raced, { more: true });
      assert.deepEqual(drawn(paging), firedAts(60, 11), "the run fired meanwhile stands");

      paging.replies.runsAnswered = Effect.void;
      paging.replies.runs = { runs: byOneAgent(firedDown(10, 0)) };
      const paged = yield* paging.acts.AUTOMATIONS_RUNS_OLDER(older);
      const atStart = yield* paging.acts.AUTOMATIONS_RUNS_OLDER(older);

      assert.deepEqual(paged, { more: false }, "a page shorter than a page reached the start");
      assert.deepEqual(atStart, { more: false });
      assert.deepEqual(runsAsked(paging), [
        ["runs", { automationId: AUTOMATION_ID, before: runAt(10).id }],
        ["runs", { automationId: AUTOMATION_ID, before: runAt(11).id }],
      ]);
      assert.deepEqual(drawn(paging), firedAts(60, 0));
      assert.deepEqual(
        held(paging)
          ?.filter((run) => run.agent !== null)
          .map((run) => [run.firedAt, run.agent?.status]),
        [[10, AGENT_STATUS.RUNNING], ...firedAts(9, 0).map((at) => [at, AGENT_STATUS.COMPLETED])],
        "a run whose agent a newer run took on is drawn as that agent's earlier work",
      );

      paging.live.runsLive?.set({ runs: firedDown(61, 12).map((run) => run.row) });
      yield* polledAgain;
      assert.deepEqual(
        drawn(paging),
        firedAts(61, 0),
        "the newest run lands atop and every run drawn stands where it stood",
      );

      paging.options.instant = false;
      paging.live.runsLive?.set({ runs: firedDown(62, 13).map((run) => run.row) });
      yield* polledAgain;
      assert.deepEqual(drawn(paging), firedAts(62, 13), "turned off, the live page alone stands");
      assert.deepEqual(yield* paging.acts.AUTOMATIONS_RUNS_OLDER(older), { more: false });
      assert.equal(runsAsked(paging).length, 2);

      // A page out as it turns off lays nothing, and says older runs still stand, so turned on again it pages on.
      paging.options.instant = true;
      paging.replies.runsAnswered = Effect.sync(() => {
        paging.options.instant = false;
      });
      assert.deepEqual(yield* paging.acts.AUTOMATIONS_RUNS_OLDER(older), { more: true });
      assert.deepEqual(drawn(paging), firedAts(62, 13));

      assert.deepEqual(yield* off.acts.AUTOMATIONS_RUNS_OLDER(older), { more: false });
      assert.deepEqual(drawn(off), firedAts(59, 10));
      assert.deepEqual(runsAsked(off), []);
    }),
);

it.effect(
  "with Instant surfaces on, Run now draws a queued run under the press's key at once on the automation's row and atop its runs, the run the service made standing in its place, and a refusal takes it back from both; off, nothing is drawn before the service answers",
  () =>
    Effect.gen(function* () {
      const KEY = "7d2c1b0a-9e8f-4a6b-8c5d-3e2f1a0b9c8d";
      const runs = { kind: AUTOMATION_FOLLOW.RUNS, id: AUTOMATION_ID } as const;
      const press = { automationId: AUTOMATION_ID, idempotencyKey: KEY };
      const instant = yield* subject({ instant: true });
      const off = yield* subject();

      const lastRun = (each: typeof instant) =>
        each.toldOf(LIVE_READ.AUTOMATIONS).at(-1)?.[WORKSPACE_ID]?.rows?.[0]?.lastRun;

      const drawn = (each: typeof instant) =>
        each
          .toldOf(LIVE_READ.AUTOMATION_RUNS)
          .at(-1)
          ?.[AUTOMATION_ID]?.rows?.map((run) => run.id);

      for (const each of [instant, off]) {
        each.live.list.set({ automations: [ROW] });
        each.live.runsLive = polledLive<"runs">(["runs"]);
        each.live.runsLive.set({ runs: [runAt(5).row] });
        yield* each.hold(WORKSPACE);
        yield* each.hold(runs);
      }

      yield* settled;

      // The press waits on the service, which is refused.
      instant.replies.runAnswered = settled;
      off.replies.runAnswered = settled;
      const refused = yield* Effect.forkChild(instant.acts.AUTOMATIONS_RUN(press));
      const offRefused = yield* Effect.forkChild(off.acts.AUTOMATIONS_RUN(press));
      yield* settled;

      assert.equal(lastRun(instant)?.id, KEY);
      assert.equal(lastRun(instant)?.status, AUTOMATION_RUN_STATUS.QUEUED);
      assert.deepEqual(drawn(instant), [KEY, runAt(5).summary.id]);
      assert.equal(
        instant.toldOf(LIVE_READ.AUTOMATION_RUNS).at(-1)?.[AUTOMATION_ID]?.rows?.[0]?.pending,
        true,
        "the queued run is marked pending, so nothing links to the press's key",
      );
      assert.equal(lastRun(off), null);
      assert.deepEqual(drawn(off), [runAt(5).summary.id]);

      yield* Fiber.joinAll([refused, offRefused]);
      yield* settled;

      assert.equal(lastRun(instant), null, "the refusal takes the run off the row");
      assert.deepEqual(drawn(instant), [runAt(5).summary.id], "and off the runs");

      // The service takes the next press, and the run it made stands in the queued one's place.
      const made = runAt(6).summary;
      instant.replies.run = { run: made };
      yield* instant.acts.AUTOMATIONS_RUN({ ...press, idempotencyKey: KEY.replace("7d", "8e") });
      yield* settled;

      assert.equal(lastRun(instant)?.id, made.id);
      assert.deepEqual(drawn(instant), [made.id, runAt(5).summary.id]);
    }),
);

/** `runs` as runs across a workspace, each of the automation `of` names, the one automation where none, as the workspace's live read answers them (`row`) and a page of them does (`summary`). */
const acrossWorkspace = (
  runs: ReturnType<typeof firedDown>,
  of: (firedAt: number) => string = () => AUTOMATION_ID,
) =>
  runs.map(({ row, summary }) => ({
    row: { ...row, automationId: of(summary.firedAt), automationName: "Triage" },
    summary: { ...summary, automation: { id: of(summary.firedAt), name: "Triage" } },
  }));

it.effect(
  "with Instant surfaces on in a workspace, its runs' live answers are joined on by id, so a run a newer one pushes off the service's page stays drawn, an older page is read below them and kept across a launch, the next answer joined above it; off, each answer stands whole and nothing older is asked",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const paging = yield* subject({ instant: true, held: store });
      const off = yield* subject();
      const workspaceRuns = { kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id: WORKSPACE_ID } as const;
      const older = { workspaceId: WORKSPACE_ID };

      const firedAts = (newest: number, oldest: number) =>
        firedDown(newest, oldest).map((run) => run.summary.firedAt);

      const drawn = (each: typeof paging) =>
        each
          .toldOf(LIVE_READ.AUTOMATION_WORKSPACE_RUNS)
          .at(-1)
          ?.[WORKSPACE_ID]?.rows?.map((run) => run.firedAt);

      const pagesAsked = (each: typeof paging) =>
        each.asked.filter((asked) => Array.isArray(asked) && asked[0] === "workspaceRuns");

      const answering = (each: typeof paging, newest: number, oldest: number) =>
        each.live.workspaceRuns.set({
          runs: acrossWorkspace(firedDown(newest, oldest)).map((run) => run.row),
        });

      yield* Effect.scoped(
        Effect.gen(function* () {
          for (const each of [paging, off]) {
            answering(each, 119, 20);
            each.replies.workspaceRuns = {
              runs: acrossWorkspace(firedDown(19, 0)).map((run) => run.summary),
            };
            yield* each.hold(workspaceRuns);
          }

          yield* settled;

          for (const each of [paging, off]) answering(each, 120, 21);
          yield* polledAgain;
          assert.deepEqual(drawn(paging), firedAts(120, 20), "the run pushed off stays drawn");
          assert.deepEqual(drawn(off), firedAts(120, 21));

          assert.deepEqual(yield* paging.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older), {
            more: false,
          });
          assert.deepEqual(pagesAsked(paging), [
            ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(20).id }],
          ]);
          assert.deepEqual(drawn(paging), firedAts(120, 0));

          assert.deepEqual(yield* off.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older), {
            more: false,
          });
          assert.deepEqual(pagesAsked(off), []);
        }),
      );

      const relaunched = yield* subject({ instant: true, held: store });
      answering(relaunched, 121, 22);
      yield* relaunched.hold(workspaceRuns);
      yield* settled;

      assert.deepEqual(
        drawn(relaunched),
        firedAts(121, 0),
        "a launch draws the older page kept, the newest answer joined above it",
      );
    }),
);

it.effect(
  "with Instant surfaces on in a workspace, a launch keeps its newest page of runs and only the older pages a bound allows, cut where a page began, and reads on below the oldest it kept",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const paging = yield* subject({ instant: true, held: store });
      const workspaceRuns = { kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id: WORKSPACE_ID } as const;
      const older = { workspaceId: WORKSPACE_ID };

      const drawn = (each: typeof paging) =>
        each
          .toldOf(LIVE_READ.AUTOMATION_WORKSPACE_RUNS)
          .at(-1)
          ?.[WORKSPACE_ID]?.rows?.map((run) => run.firedAt) ?? [];

      // The live page and six older pages of 100 runs each: 700 runs, every one read before the relaunch.
      yield* Effect.scoped(
        Effect.gen(function* () {
          paging.live.workspaceRuns.set({
            runs: acrossWorkspace(firedDown(699, 600)).map((run) => run.row),
          });
          yield* paging.hold(workspaceRuns);
          yield* settled;

          for (const newest of [599, 499, 399, 299, 199, 99]) {
            paging.replies.workspaceRuns = {
              runs: acrossWorkspace(firedDown(newest, newest - 99)).map((run) => run.summary),
            };
            yield* paging.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older);
          }

          yield* settled;
          assert.equal(drawn(paging).length, 700);
        }),
      );

      const relaunched = yield* subject({ instant: true, held: store });
      relaunched.live.workspaceRunsUnanswered = true;
      yield* relaunched.hold(workspaceRuns);
      yield* settled;
      const kept = drawn(relaunched);

      assert.equal(kept.length < 700, true, "the older pages past the bound are not kept");
      assert.equal(kept.length >= 200 && kept.length % 100 === 0, true, "cut where a page began");
      const oldest = 700 - kept.length;
      assert.deepEqual(
        kept,
        firedDown(699, oldest).map((run) => run.summary.firedAt),
      );

      relaunched.replies.workspaceRuns = { runs: [] };
      yield* relaunched.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older);
      assert.deepEqual(relaunched.asked.at(-1), [
        "workspaceRuns",
        { workspaceId: WORKSPACE_ID, before: runAt(oldest).id },
      ]);
    }),
);

it.effect(
  "with Instant surfaces on, the runs held past the workspace's live page are let go once its list changes which older automations the account reads, made personal or shared again, and paged again below the live page as the account reads them now, a page out as either happened laying nothing",
  () =>
    Effect.gen(function* () {
      const subjected = yield* subject({ instant: true });
      const shared = "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f";
      const sharedRow = { ...ROW, id: shared, createdAt: 0 };
      const workspaceRuns = { kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id: WORKSPACE_ID } as const;
      const older = { workspaceId: WORKSPACE_ID };
      // Note that the first page's oldest run is the shared automation's, the one later made personal.
      const of = (firedAt: number) => (firedAt === 20 ? shared : AUTOMATION_ID);

      const pageOf = (newest: number, oldest: number) =>
        acrossWorkspace(firedDown(newest, oldest), of);

      const firedAts = (newest: number, oldest: number) =>
        firedDown(newest, oldest).map((run) => run.summary.firedAt);

      const answering = (newest: number, oldest: number) =>
        subjected.live.workspaceRuns.set({ runs: pageOf(newest, oldest).map((run) => run.row) });

      const listing = (...automations: (typeof ROW)[]) => subjected.live.list.set({ automations });

      const olderPage = (newest: number, oldest: number) => {
        subjected.replies.workspaceRuns = {
          runs: pageOf(newest, oldest).map((run) => run.summary),
        };
      };

      const drawn = () =>
        subjected
          .toldOf(LIVE_READ.AUTOMATION_WORKSPACE_RUNS)
          .at(-1)
          ?.[WORKSPACE_ID]?.rows?.map((run) => run.firedAt);

      const pagesAsked = () =>
        subjected.asked.filter((asked) => Array.isArray(asked) && asked[0] === "workspaceRuns");

      listing(ROW, sharedRow);
      answering(119, 20);
      yield* subjected.hold(WORKSPACE);
      yield* subjected.hold(workspaceRuns);
      yield* settled;

      answering(120, 21);
      yield* polledAgain;
      olderPage(19, 0);
      yield* subjected.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older);
      assert.deepEqual(drawn(), firedAts(120, 0));

      listing(ROW);
      yield* polledAgain;
      assert.deepEqual(drawn(), firedAts(120, 21), "made personal, the runs past the page go");

      olderPage(19, 0);
      yield* subjected.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older);
      assert.deepEqual(drawn(), [...firedAts(120, 21), ...firedAts(19, 0)]);

      listing(ROW, sharedRow);
      yield* polledAgain;
      assert.deepEqual(drawn(), firedAts(120, 21), "shared again, the runs past the page go");
      olderPage(20, 0);
      assert.deepEqual(yield* subjected.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older), {
        more: false,
      });
      assert.deepEqual(drawn(), firedAts(120, 0), "shared again, they are paged again");

      listing(ROW);
      yield* polledAgain;
      listing(ROW, sharedRow);
      yield* polledAgain;
      subjected.replies.workspaceRunsAnswered = Effect.andThen(
        Effect.sync(() => listing(ROW)),
        polledAgain,
      );
      assert.deepEqual(yield* subjected.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older), {
        more: true,
      });
      assert.deepEqual(drawn(), firedAts(120, 21), "made personal while its page was out");

      // Note that a page read before an older automation was shared again carries none of its runs, so it lays nothing.
      olderPage(19, 0);
      subjected.replies.workspaceRunsAnswered = Effect.andThen(
        Effect.sync(() => listing(ROW, sharedRow)),
        polledAgain,
      );
      assert.deepEqual(yield* subjected.acts.AUTOMATIONS_WORKSPACE_RUNS_OLDER(older), {
        more: true,
      });
      assert.deepEqual(drawn(), firedAts(120, 21), "shared again while its page was out");
      assert.deepEqual(pagesAsked(), [
        ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(20).id }],
        ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(21).id }],
        ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(21).id }],
        ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(21).id }],
        ["workspaceRuns", { workspaceId: WORKSPACE_ID, before: runAt(21).id }],
      ]);
    }),
);
