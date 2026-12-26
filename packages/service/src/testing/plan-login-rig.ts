import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { member, organization } from "@repo/database/schemas/auth";
import { openAccount } from "@repo/database/testing";
import type { SandboxRegistry } from "@repo/sandbox";
import type { MemoryCommand, memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { type RecordedRequest, recordingHttpClient } from "@repo/wire/testing";
import { Cause, Clock, Effect, Fiber, Layer, Logger, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { providerKeysProcedures } from "../accounts/provider-keys-procedures.js";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { keptAfterResponse } from "../http/after-response.js";
import { sessionOfBearer } from "./bearer-session.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import { hostedAnswer } from "./hosted-route.js";

const ORIGIN = "https://app.test";

const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

export const PLAN_LOGIN_RING = {
  current: 1,
  keys: new Map([[1, Redacted.make(Buffer.alloc(32, 3))]]),
};

export const PLAN_LOGIN_BASE = { snapshotId: "snap_base" } as const;

export const baseGiven: AgentBaseSeam = (create) => create(PLAN_LOGIN_BASE);

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

export const ANALYTICS: ReturnType<typeof recordingProductAnalytics> = recordingProductAnalytics();

export const countedRejections = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.PROVIDER_KEY_REJECT)
    .map((event) => event.properties);

export const loginCommand = (commands: readonly MemoryCommand[]) =>
  commands.find((command) => command.detached);

export const openPlanLogins = (
  sandbox: ReturnType<typeof memorySandbox>,
  answers: (request: RecordedRequest) => Response | Promise<Response>,
  agentBase = baseGiven,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [owner, other] = [yield* openAccount, yield* openAccount];

    const workspace = `org-${randomUUID()}`;
    yield* db
      .insert(organization)
      .values({ id: workspace, name: "Workspace", slug: workspace, createdAt: new Date() });

    for (const id of [owner, other]) {
      yield* db.insert(member).values({
        id: randomUUID(),
        organizationId: workspace,
        userId: id,
        role: "member",
        createdAt: new Date(),
      });
    }

    const http = recordingHttpClient(answers);
    const deferred = keptAfterResponse();
    const logged: string[] = [];

    const procedures = providerKeysProcedures({
      resolveUserId: sessionOfBearer,
      agentBase,
    });

    const ask = (
      userId: string,
      path: string,
      body?: WireBoundaryInput,
      method = "POST",
      later = false,
      sandboxes: Layer.Layer<SandboxRegistry> = sandbox.layer,
    ) =>
      Effect.gen(function* () {
        const recorder = Logger.make(({ message, cause }) => {
          logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
        });

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, db),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          Layer.succeed(HostedEnvironment, ENVIRONMENT),
          sandboxes,
          http.layer,
          ANALYTICS.layer,
          Logger.layer([recorder]),
          later ? deferred.layer : Layer.empty,
        );

        const request = new Request(new URL(path, ORIGIN), {
          method,
          headers: {
            authorization: `Bearer ${userId}`,
            ...(body === undefined ? undefined : { "content-type": "application/json" }),
          },
          ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
        });

        const response = yield* hostedAnswer({ account: procedures }, services, request);
        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the route answers JSON; the test compares it as the wire value it is.
        const answered = JSON.parse(text) as Record<string, WireBoundaryInput>;

        return { status: response.status, body: answered, text };
      });

    return { owner, other, workspace, http, ask, logged, deferred };
  });

export const waitedOut = <A, E, R>(asked: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const asking = yield* Effect.forkChild(asked);

    while (asking.pollUnsafe() === undefined) yield* TestClock.adjust("1 second");

    return yield* Fiber.join(asking);
  });
