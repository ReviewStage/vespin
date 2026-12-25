import { type Cause, Clock, Effect, Queue, Ref, Result } from "effect";
import { CDP_METHOD, readHistory } from "./cdp-messages.js";
import { standsAt } from "./driving.js";
import { foldMoves } from "./input-commands.js";
import type { LiveTarget, LiveView } from "./view.js";

export function dispatchInput(view: LiveView, target: LiveTarget): Effect.Effect<void, Cause.Done> {
  return Effect.forever(
    Effect.gen(function* () {
      const batch = yield* Queue.takeAll(view.queues.inputs);

      for (const input of foldMoves(batch)) {
        if ("letGo" in input) {
          if (yield* Ref.getAndSet(view.screen.emulated, false)) {
            yield* Effect.ignore(
              target.cdp.send({
                method: CDP_METHOD.CLEAR_DEVICE_METRICS,
                sessionId: target.sessionId,
              }),
            );
          }

          yield* view.deps.letGo(target.cdp, target.sessionId);
          continue;
        }

        if (!(yield* standsAt(view, yield* Clock.currentTimeMillis))) continue;

        if ("activate" in input) {
          const targetId = yield* Ref.get(view.cast.targetId);
          yield* Effect.ignore(
            target.cdp.send({ method: "Target.activateTarget", params: { targetId } }),
          );
          continue;
        }

        if ("step" in input) yield* stepHistory(target, input.step);
        else {
          if (input.command.method === CDP_METHOD.SET_DEVICE_METRICS) {
            yield* Ref.set(view.screen.emulated, true);
          } else if (input.command.method === CDP_METHOD.CLEAR_DEVICE_METRICS) {
            yield* Ref.set(view.screen.emulated, false);
          }

          yield* Effect.ignore(target.cdp.send({ ...input.command, sessionId: target.sessionId }));
        }
      }
    }),
  );
}

function stepHistory(target: LiveTarget, by: -1 | 1): Effect.Effect<void> {
  const { cdp, sessionId } = target;

  return Effect.gen(function* () {
    const answer = yield* cdp.send({ method: CDP_METHOD.HISTORY, sessionId });
    const history = readHistory(answer);

    if (Result.isFailure(history)) return;
    const entry = history.success.entries[history.success.currentIndex + by];

    if (entry === undefined) return;
    yield* cdp.send({
      method: CDP_METHOD.HISTORY_ENTRY,
      params: { entryId: entry.id },
      sessionId,
    });
  }).pipe(Effect.ignore);
}
