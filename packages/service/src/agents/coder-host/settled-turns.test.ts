import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { createTask } from "@repo/database/models/task-store";
import { SettledTurnListener } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS } from "@repo/wire";
import { Effect, Layer, Option, Predicate, Tracer } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import { settledTurnListener } from "./settled-turns.js";

const DB_QUERY_TEXT = "db.query.text";

const AGENT_OF_CONVERSATION =
  /^select "id", "user_id", "task_id", .* from "agent" where \(\("agent"\."conversation_id" = \$1\)/s;

function recordingStatements() {
  const spans: Tracer.NativeSpan[] = [];

  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);

      return span;
    },
  });

  const statements = () =>
    spans.flatMap((span) => {
      const text = span.attributes.get(DB_QUERY_TEXT);

      return Predicate.isString(text) ? [text] : [];
    });

  return { tracer, statements };
}

const openAgent = Effect.gen(function* () {
  const db = yield* Database;
  const member = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
  yield* connectAgentApiKeys(member);
  const organizationId = yield* openWorkspace(member);

  const task = yield* createTask(member, { organizationId });

  const created = yield* createAgent(member, {
    taskId: task.id,
    descriptionSnapshot: null,
    repository: null,
    prompt: "Fix the flaky test.",
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.API_KEY,
  });

  return Option.getOrThrow(created).agent;
});

it.layer(getTestDB())("a settled turn's listeners", (it) => {
  it.effect("share one read of the turn's agent, the queue hand-on keeping its own", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      const { tracer, statements } = recordingStatements();
      const listener = yield* SettledTurnListener;

      yield* listener
        .heard({
          userId: agent.userId,
          conversationId: agent.conversationId,
          turnId: randomUUID(),
          status: TURN_STATUS.SETTLED,
          failure: null,
          failureDetail: null,
          ranMs: 1_000,
        })
        .pipe(Effect.withTracer(tracer));

      expect(statements().filter((text) => AGENT_OF_CONVERSATION.test(text))).toHaveLength(2);
    }).pipe(
      Effect.provide(
        settledTurnListener.pipe(
          Layer.provide(
            Layer.mergeAll(
              NO_GITHUB,
              Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
              Layer.succeed(SlackBot, slackBotOver(undefined)),
              memorySandbox().layer,
              recordingApnsSender().layer,
            ),
          ),
        ),
      ),
    ),
  );
});
