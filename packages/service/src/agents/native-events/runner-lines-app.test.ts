import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_LINES } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { writeAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { queueRunnerLine } from "@repo/database/models/runner-line-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openAccount, startTask } from "@repo/database/testing";
import { Viewer } from "@repo/wire";
import { Clock, Context, Duration, Effect, Layer, Option, Queue } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { syncHub } from "../../sync/hub.js";
import { Sync, type SyncService } from "../../sync/watch.js";
import { announcingClock, driven } from "../../testing/clock-driven.js";
import { admitRunnerRequest, launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { RUNNER_LINES_PATH, runnerLinesApp } from "./runner-lines-app.js";

const ORIGIN = "https://app.test";
const LAUNCH = 3;
const RECORDED_LAUNCH = 1;
const COALESCE = Duration.millis(100);

const routeOn = Effect.fnUntraced(function* (clock: Clock.Clock, sync: SyncService) {
  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Redis, yield* Redis),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, clock),
    Layer.succeed(Sync, sync),
  );

  const web = HttpRouter.toWebHandler(runnerLinesApp().pipe(HttpRouter.provideRequest(services)), {
    disableLogger: true,
  });

  yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

  return (bearer: string, after: number) =>
    Effect.promise(async () => {
      const url = new URL(launchUrl(`${ORIGIN}${RUNNER_LINES_PATH}`, RECORDED_LAUNCH));
      url.searchParams.set(RUNNER_LINES.QUERY.LAUNCH, String(LAUNCH));
      url.searchParams.set(RUNNER_LINES.QUERY.AFTER, String(after));

      const response = await web.handler(
        new Request(url, { headers: { authorization: `Bearer ${bearer}` } }),
      );

      return { status: response.status, body: await response.json() };
    });
});

const standing = Effect.gen(function* () {
  return yield* routeOn(yield* Clock.Clock, yield* Sync);
});

const standingOnHub = Effect.gen(function* () {
  const { clock, asleep } = yield* announcingClock;
  const looking = yield* Queue.unbounded<void>();
  const hub = Context.get(yield* Layer.build(syncHub), Sync);

  const announcing: SyncService = {
    watch: (topics, fallback) =>
      Effect.map(hub.watch(topics, fallback), (watch) => ({
        ...watch,
        next: Effect.andThen(Queue.offer(looking, undefined), watch.next),
      })),
  };

  return { ask: yield* routeOn(clock, announcing), asleep, looking };
});

const agentWithLines = Effect.gen(function* () {
  const userId = yield* openAccount;
  const task = yield* startTask(userId, { name: "Invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: "# Invitations\n",
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const { id: agentId, conversationId } = Option.getOrThrow(started).agent;
  const bearer = randomBytes(32).toString("base64url");
  yield* recordAgentRunnerToken(userId, agentId, runnerTokenDigest(bearer));
  const first = yield* queueRunnerLine(userId, { agentId, launch: LAUNCH, text: "one" });
  yield* queueRunnerLine(userId, { agentId, launch: LAUNCH, text: "two" });

  return { userId, agentId, conversationId, bearer, first: Option.getOrThrow(first) };
});

it.layer(getTestDB())("the runner lines route", (it) => {
  it.effect("a runner's bearer is answered its own agent's lines past its place", () =>
    Effect.gen(function* () {
      const ask = yield* standing;
      const theirs = yield* agentWithLines;
      yield* agentWithLines;
      const read = yield* ask(theirs.bearer, theirs.first);
      assert.equal(read.status, HOSTED_HTTP_STATUS.OK);
      assert.deepEqual(
        read.body.lines.map((line: { text: string }) => line.text),
        ["two"],
      );
    }),
  );

  it.effect("a runner's bearer is admitted as the Runner viewer of its own conversation", () =>
    Effect.gen(function* () {
      const { userId, conversationId, bearer } = yield* agentWithLines;

      const { viewer } = yield* admitRunnerRequest(
        new Request(launchUrl(`${ORIGIN}${RUNNER_LINES_PATH}`, RECORDED_LAUNCH), {
          headers: { authorization: `Bearer ${bearer}` },
        }),
      );

      assert.deepEqual(viewer, Viewer.cases.Runner.make({ userId, conversationId }));
    }),
  );

  it.effect("a bearer its agent no longer holds is refused", () =>
    Effect.gen(function* () {
      const ask = yield* standing;
      const retired = yield* agentWithLines;
      yield* recordAgentRunnerToken(retired.userId, retired.agentId, null);
      const read = yield* ask(retired.bearer, 0);
      assert.equal(read.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
    }),
  );

  it.effect("a poll held while its runner is launched is answered once the runner is running", () =>
    Effect.gen(function* () {
      const { ask, asleep, looking } = yield* standingOnHub;
      const { userId, agentId, conversationId, bearer, first } = yield* agentWithLines;
      const sessionId = randomUUID();
      yield* claimRuntimeSession({ userId, conversationId }, sessionId, new Date(0));

      const recorded = (sandboxSessionId: string | null) =>
        writeAgentRunnerRecord(userId, sessionId, {
          agentId,
          sandboxName: "sandbox",
          firstSequence: LAUNCH,
          fingerprint: null,
          permissionMode: null,
          sandboxSessionId,
        });

      yield* recorded(null);
      const fiber = yield* Effect.forkChild(ask(bearer, first), { startImmediately: true });
      yield* Queue.take(looking);
      yield* Queue.clear(asleep);
      const from = yield* Clock.currentTimeMillis;
      yield* recorded("sbs_woken");
      const read = yield* driven({ fiber, asleep }, COALESCE);

      assert.deepEqual(
        read.body.lines.map((line: { text: string }) => line.text),
        ["two"],
      );
      assert.ok((yield* Clock.currentTimeMillis) - from <= Duration.toMillis(COALESCE));
    }),
  );
});
