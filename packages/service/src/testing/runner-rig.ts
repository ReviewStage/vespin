import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ContentBlock,
  INPUT_LINE,
  type InputLine,
  type RunnerConfig,
  type RunnerEvent,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import type { Agent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { runnerLinesPast } from "@repo/database/models/runner-line-store";
import { type SettledTurnListener, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { WORKING_STYLE_DEFAULT } from "@repo/settings";
import { sentLineId } from "@repo/wire/host-ids";
import { Clock, Effect, Layer, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import type { LaunchInstructions } from "../agents/coder-host/runner-sessions.js";
import type { NativeAgentSessions } from "../agents/coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  RUNNER_EVENTS_PATH,
  type RunnerEventsOptions,
  runnerEventsApp,
} from "../agents/native-events/runner-events-app.js";
import { launchUrl } from "../agents/workspace-mcp/bearer.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import type { AfterResponse } from "../http/after-response.js";
import { NO_GITHUB } from "./github-app-fake.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import {
  type FakeCommand,
  launchBearer,
  launchConfig,
  pulledInputLines,
  readRunnerConfig,
} from "./runner-sandbox-fake.js";

export const RIG_ORIGIN = "https://app.test";

export const instructionsHolding = (text: string): LaunchInstructions => ({
  text,
  held: { rules: [], workingStyle: WORKING_STYLE_DEFAULT },
});

const LAUNCH_QUERY = "runnerLaunch";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

export const RIG_ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

export const rigKeyRing = () => {
  const ring = parseKeyRing(Redacted.make(RING));
  assert.ok(Result.isSuccess(ring));

  return ring.success;
};

export const numbered = (from: number, said: readonly unknown[]): readonly RunnerEvent[] =>
  // SAFETY: each message is one the harness or the runner emits, written in its JSON shape.
  said.map((message, index) => ({ sequence: from + index, message }) as RunnerEvent);

export interface Launched {
  readonly bearer: string;
  readonly launch: number;
  readonly firstSequence: number;
  readonly resume: string | undefined;
  readonly ahead: readonly string[];
  readonly texts: readonly string[];
  readonly whole: readonly string[];
  readonly blocks: readonly (readonly string[])[];
  readonly resent: readonly boolean[];
}

const ENVELOPE_HEAD = /^(?:<turn [^\n]*>\n)? {2}<event [\s\S]*?<message>/u;

const ENVELOPE_TAIL = /<\/message>\n {2}<\/event>(?:\n<\/turn>)?$/u;

const textsIn = (blocks: readonly ContentBlock[]) =>
  blocks.flatMap((block) => (block.type === "text" ? [block.text] : []));

const wordsAt = (content: readonly ContentBlock[]) => {
  const enveloped = content.findIndex(
    (block) => block.type === "text" && ENVELOPE_HEAD.test(block.text),
  );

  return enveloped === -1 ? 1 : enveloped;
};

export const blocksOf = (line: InputLine): readonly (readonly string[])[] =>
  line.type === INPUT_LINE.MESSAGE ? [textsIn(line.content)] : [];

export const wholeOf = (line: InputLine): readonly string[] =>
  line.type === INPUT_LINE.MESSAGE ? [textsIn(line.content).join("\n")] : [];

export const wordsOf = (line: InputLine): readonly string[] =>
  line.type === INPUT_LINE.MESSAGE
    ? textsIn(line.content.slice(wordsAt(line.content))).flatMap((text) => {
        const words = text.replace(ENVELOPE_HEAD, "").replace(ENVELOPE_TAIL, "");

        return words === "" ? [] : [words];
      })
    : [];

export const aheadOf = (line: InputLine): readonly string[] =>
  line.type === INPUT_LINE.MESSAGE ? textsIn(line.content.slice(0, wordsAt(line.content))) : [];

export const resentOf = (line: InputLine): readonly boolean[] =>
  line.type === INPUT_LINE.MESSAGE ? [line.resent === true] : [];

export const launchNamed = (config: RunnerConfig) =>
  Number(new URL(config.eventsUrl).searchParams.get(LAUNCH_QUERY));

export const resumedBy = (config: RunnerConfig) => ("resume" in config ? config.resume : undefined);

const sandboxLines = (userId: string, command: FakeCommand) =>
  Effect.gen(function* () {
    const config = yield* launchConfig(command, readRunnerConfig);
    assert.ok(command.agentId !== undefined);

    const read = yield* runnerLinesPast(userId, command.agentId, {
      launch: config.firstSequence,
      after: 0,
      limit: 50,
    });

    return pulledInputLines(read.map((row) => row.text));
  });

export const sandboxLaunch = (userId: string, command: FakeCommand) =>
  Effect.gen(function* () {
    const config = yield* launchConfig(command, readRunnerConfig);
    const bearer = launchBearer(command);
    assert.ok(bearer !== undefined);
    const lines = yield* sandboxLines(userId, command);

    const launched: Launched = {
      bearer,
      launch: launchNamed(config),
      firstSequence: config.firstSequence,
      resume: resumedBy(config),
      ahead: lines.flatMap(aheadOf),
      texts: lines.flatMap(wordsOf),
      whole: lines.flatMap(wholeOf),
      blocks: lines.flatMap(blocksOf),
      resent: lines.flatMap(resentOf),
    };

    return launched;
  });

export interface EventsRouteBeside {
  readonly options: RunnerEventsOptions;
  readonly github: Layer.Layer<GitHubApp | HttpClient.HttpClient>;
}

export const eventsRoute = (
  reached: Layer.Layer<NativeAgentSessions>,
  after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
  listener: Layer.Layer<SettledTurnListener> | Layer.Layer<never> = Layer.empty,
  beside: EventsRouteBeside = { options: {}, github: NO_GITHUB },
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      memorySandbox().layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
      reached,
      after,
      listener,
      beside.github,
    );

    const web = HttpRouter.toWebHandler(
      runnerEventsApp(beside.options).pipe(HttpRouter.provideRequest(services)),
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
      message: text,
      lineId: sentLineId(clientKey),
    };
  });
