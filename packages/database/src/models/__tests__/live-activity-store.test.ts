import { expect, it } from "@effect/vitest";
import { Effect, Option, Tracer } from "effect";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
  planOf,
} from "../../testing/index.js";
import { readAgent } from "../agent-store.js";
import { listRunningAgentTurns } from "../live-activity-store.js";

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const { conversationId } = Option.getOrThrow(yield* readAgent(userId, agentId));

  return { userId, agentId, conversationId };
});

it.layer(getTestDB())("a member's running agents", (it) => {
  it.effect(
    "are theirs alone, found through the open turns' index in a cached statement's plan",
    () =>
      Effect.gen(function* () {
        const { agentId, ...target } = yield* openAgent;
        const { agentId: _, ...stranger } = yield* openAgent;
        const turnId = yield* openRunningTurn(target, []);
        yield* openRunningTurn(stranger, []);

        const spans: Tracer.Span[] = [];

        const tracer = Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        });

        const running = yield* listRunningAgentTurns(target.userId).pipe(Effect.withTracer(tracer));

        expect(running.map((turn) => [turn.agentId, turn.turnId])).toEqual([[agentId, turnId]]);

        const statements = spans.flatMap((span) => span.attributes.get("db.query.text") ?? []);

        expect(statements).toHaveLength(1);
        expect(yield* planOf(statements.join())).toMatch(/\bturns_open_deadline\b/);
      }),
  );
});
