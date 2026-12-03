/**
 * runner-rig.ts -- an agent's runner driven end to end through the service in a test: its launches read as the sandbox fake started them, its events posted to the real events route, and the developer's lines written as a Start writes them.
 *
 * Only the runner, Vercel, and the Mac are faked (`runner-sandbox-fake.ts`);
 * the sessions, the events route, and the store are the service's own.
 * Synthetic accounts, tokens, and ids throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  INPUT_LINE,
  type InputLine,
  type RunnerConfig,
  type RunnerEvent,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { runnerLinesPast } from "@repo/database/models/runner-line-store";
import { type SettledTurnListener, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { sentLineId } from "@repo/wire/host-ids";
import { Clock, Effect, Layer, Redacted, Result } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import type { NativeAgentSessions } from "../agents/coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { RUNNER_EVENTS_PATH, runnerEventsApp } from "../agents/native-events/runner-events-app.js";
import { launchUrl } from "../agents/workspace-mcp/bearer.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import type { AfterResponse } from "../http/after-response.js";
import { NO_GITHUB } from "./github-app-fake.js";
import {
  type FakeCommand,
  launchBearer,
  readInputLine,
  readRunnerConfig,
  type runnerSandboxApi,
  stdinRead,
} from "./runner-sandbox-fake.js";

export const RIG_ORIGIN = "https://app.test";
const RIG_SERVICE_HOST = "app.test";

/** The query a runner's URLs name its launch by. */
const LAUNCH_QUERY = "runnerLaunch";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

/** The deployment's environment: its key ring alone, and nothing of ours to pay or count with. */
export const RIG_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The key ring the environment seals credentials under. */
export const rigKeyRing = () => {
  const ring = parseKeyRing(Redacted.make(RING));
  assert.ok(Result.isSuccess(ring));

  return ring.success;
};

/** Events numbered from the one given, as a runner posts them. */
export const numbered = (from: number, said: readonly unknown[]): readonly RunnerEvent[] =>
  // SAFETY: each message is one the harness or the runner emits, written in its JSON shape.
  said.map((message, index) => ({ sequence: from + index, message }) as RunnerEvent);

/** A launch's runner as a case reads it: how it reaches the events route, where it numbers its events from, the developer's words of each message it is handed, and whether each of those it is handed first was resent. */
export interface Launched {
  readonly bearer: string;
  readonly launch: number;
  readonly firstSequence: number;
  readonly texts: readonly string[];
  readonly resent: readonly boolean[];
}

/** The developer's words of a message line, past the turn's own words that lead it. */
export const wordsOf = (line: InputLine): readonly string[] =>
  line.type === INPUT_LINE.MESSAGE
    ? line.content.slice(1).flatMap((block) => (block.type === "text" ? [block.text] : []))
    : [];

/** Whether a message line was resent to a session that holds it. */
export const resentOf = (line: InputLine): readonly boolean[] =>
  line.type === INPUT_LINE.MESSAGE ? [line.resent === true] : [];

/** The launch a runner's config names in its URLs. */
export const launchNamed = (config: RunnerConfig) =>
  Number(new URL(config.eventsUrl).searchParams.get(LAUNCH_QUERY));

/** The lines a sandbox's launch is handed, as the line store hands them. */
export const sandboxLines = (userId: string, command: FakeCommand) =>
  Effect.gen(function* () {
    const { config } = stdinRead(command, readRunnerConfig);
    assert.ok(command.agentId !== undefined);

    const read = yield* runnerLinesPast(userId, command.agentId, {
      launch: config.firstSequence,
      after: 0,
      limit: 50,
    });

    return read.map((row) => readInputLine(JSON.parse(row.text)));
  });

/** A sandbox's launch as its command was started: its bearer as the firewall swaps it in, and its lines as the line store hands them. */
export const sandboxLaunch = (
  api: ReturnType<typeof runnerSandboxApi>,
  userId: string,
  command: FakeCommand,
) =>
  Effect.gen(function* () {
    const { config } = stdinRead(command, readRunnerConfig);
    const bearer = launchBearer(api, command, RIG_SERVICE_HOST);
    assert.ok(bearer !== undefined);
    const lines = yield* sandboxLines(userId, command);

    const launched: Launched = {
      bearer,
      launch: launchNamed(config),
      firstSequence: config.firstSequence,
      texts: lines.flatMap(wordsOf),
      resent: lines.flatMap(resentOf),
    };

    return launched;
  });

/** The events route over the test's store, its turns handed on to the harnesses given, as a fetch answering its status; past its answer where `after` keeps that work for the case to run, and each turn it settles told `listener`. */
export const eventsRoute = (
  reached: Layer.Layer<NativeAgentSessions>,
  after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
  listener: Layer.Layer<SettledTurnListener> | Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      memorySandbox().layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
      reached,
      after,
      listener,
      NO_GITHUB,
    );

    const web = HttpRouter.toWebHandler(
      runnerEventsApp({}).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    return (runner: Pick<Launched, "bearer" | "launch">, events: readonly RunnerEvent[]) =>
      Effect.promise(async () => {
        const response = await web.handler(
          new Request(launchUrl(`${RIG_ORIGIN}${RUNNER_EVENTS_PATH}`, runner.launch), {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${runner.bearer}`,
            },
            body: JSON.stringify({ events }),
          }),
        );

        return response.status;
      });
  });

/** The developer's line, written awaiting the turn its open queues, as a Start's first line is: the app's, or the member's named. */
export const writtenLine = (agent: Agent, text: string, memberId?: string) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: agent.userId, conversationId: agent.conversationId },
      {
        text,
        clientKey,
        sender:
          memberId === undefined
            ? { kind: MESSAGE_SENDER.APP }
            : { kind: MESSAGE_SENDER.MEMBER, userId: memberId },
      },
      Effect.succeed(true),
    );

    return {
      conversationId: agent.conversationId,
      turn: "typed" as const,
      message: text,
      lineId: sentLineId(clientKey),
    };
  });
