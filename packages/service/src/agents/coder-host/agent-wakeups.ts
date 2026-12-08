import type { DatabaseServices } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { deleteAgentWakeup, standingAgentWakeup } from "@repo/database/models/agent-wakeups";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import type { HttpClient } from "effect/http";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../../auth/auth-deployment.js";
import type { SessionsForAccount } from "../../automations/automation-runs.js";
import type { GitHubApp } from "../../github/github-app.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../../queues/queue-consumer.js";
import { AGENT_WAKEUP } from "./agent-wakeup-bounds.js";
import { routedSessions } from "./runtime-sessions.js";
import { agentLineSender, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export type AgentWakeupServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | Sandbox
  | SandboxRegistry;

interface PublishedAgentWakeup {
  readonly wakeupId: string;
  readonly delay: Duration.Duration;
}

class AgentWakeupNotPublished extends Data.TaggedError("AgentWakeupNotPublished")<{
  readonly reason: string;
}> {}

interface AgentWakeupsService {
  readonly publish: (
    wakeup: PublishedAgentWakeup,
  ) => Effect.Effect<void, AgentWakeupNotPublished, AgentWakeupServices>;
}

const WakeupMessageSchema = Schema.Struct({ wakeupId: Schema.String });

function wakeupKey(wakeupId: string): string {
  return `agent-wakeup:${wakeupId}`;
}

function retentionOf(delay: Duration.Duration): Duration.Duration {
  return Duration.sum(delay, AGENT_WAKEUP.RETAINED_PAST_DUE);
}

const consumeAgentWakeup = (sessionsFor: SessionsForAccount, wakeupId: string) =>
  Effect.gen(function* () {
    const standing = yield* standingAgentWakeup(wakeupId);

    if (Option.isNone(standing)) return;
    const { userId, agentId, prompt } = standing.value;
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return yield* deleteAgentWakeup(wakeupId);
    yield* steerAgent(
      yield* sessionsFor(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text: prompt,
        clientKey: wakeupKey(wakeupId),
        sender: agentLineSender(agent.value),
        metadata: APP_LINE_METADATA,
      },
    );
    yield* deleteAgentWakeup(wakeupId);
  }).pipe(Effect.annotateLogs({ wakeupId }));

const vercelPublish = ({ wakeupId, delay }: PublishedAgentWakeup) =>
  Effect.tryPromise(() =>
    send(
      AGENT_WAKEUP.TOPIC,
      { wakeupId },
      {
        idempotencyKey: wakeupId,
        delaySeconds: Math.ceil(Duration.toSeconds(delay)),
        retentionSeconds: Math.ceil(Duration.toSeconds(retentionOf(delay))),
      },
    ),
  ).pipe(
    Effect.timeoutOption(AGENT_WAKEUP.PUBLISH_WAIT),
    Effect.mapError((failure) => new AgentWakeupNotPublished({ reason: failureKind(failure) })),
    Effect.flatMap((sent) =>
      Option.isSome(sent)
        ? Effect.void
        : Effect.fail(new AgentWakeupNotPublished({ reason: "the publish outlasted its bound" })),
    ),
  );

const deliveredInProcess = ({ wakeupId, delay }: PublishedAgentWakeup) =>
  Effect.gen(function* () {
    const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(retentionOf(delay));
    yield* Effect.sleep(delay);

    while (true) {
      const failed = yield* consumeAgentWakeup(routedSessions, wakeupId).pipe(
        Effect.as(false),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(`an agent's wakeup will be delivered again: ${causeKind(cause)}`),
                true,
              ),
        ),
      );

      if (!failed) return;
      yield* Effect.sleep(AGENT_WAKEUP.FAILED_AGAIN);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  });

const inProcessPublish = (
  wakeup: PublishedAgentWakeup,
): Effect.Effect<void, never, AgentWakeupServices> =>
  Effect.gen(function* () {
    const services = yield* Effect.context<AgentWakeupServices>();
    yield* Effect.forkDetach(deliveredInProcess(wakeup).pipe(Effect.provideContext(services)));
  });

export const AgentWakeups = Context.Reference<AgentWakeupsService>("@repo/service/AgentWakeups", {
  defaultValue: () => ({ publish: inProcessPublish }),
});

export const agentWakeupsFromEnvironment = Layer.effect(
  AgentWakeups,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): AgentWakeupsService => ({
      publish: Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? vercelPublish
        : inProcessPublish,
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

export function agentWakeupsHandler(
  services: Context.Context<AgentWakeupServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(
          Schema.decodeUnknownEffect(WakeupMessageSchema)(message),
        );

        if (Option.isNone(decoded)) {
          yield* Effect.logError("an agent-wakeups message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeAgentWakeup(routedSessions, decoded.value.wakeupId).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`an agent's wakeup will be delivered again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    AGENT_WAKEUP.FAILED_AGAIN,
  );
}
