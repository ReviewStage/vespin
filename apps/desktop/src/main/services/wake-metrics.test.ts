import { EventEmitter } from "node:events";
import { Effect, Exit, Scope } from "effect";
import { expect, test, vi } from "vitest";
import { timeWakes } from "./wake-metrics";

async function watched() {
  const power = new EventEmitter();
  const distribution = vi.fn();
  const answers: PromiseWithResolvers<void>[] = [];
  const clock = { at: 1_000 };
  const scope = Scope.makeUnsafe();

  await Effect.runPromise(
    timeWakes({
      power,
      windowAnswers: () => {
        const answer = Promise.withResolvers<void>();
        answers.push(answer);

        return answer.promise;
      },
      metrics: { distribution },
      appVersion: "1.2.3",
      now: () => clock.at,
    }).pipe(Scope.provide(scope)),
  );

  return { power, distribution, answers, clock, scope };
}

test("a wake is timed from resume until the window answers", async () => {
  const { power, distribution, answers, clock, scope } = await watched();

  power.emit("suspend");
  clock.at += 3_600_000;
  power.emit("resume");
  clock.at += 420;
  answers[0]?.resolve();
  await answers[0]?.promise;

  expect(distribution.mock.calls).toEqual([
    [
      "desktop.wake.interactive",
      420,
      {
        unit: "millisecond",
        attributes: { "app.version": "1.2.3", "os.arch": process.arch },
      },
    ],
  ]);

  await Effect.runPromise(Scope.close(scope, Exit.void));
  expect(power.eventNames()).toEqual([]);
});

test("a wake that slept again, or whose window went away, is not timed", async () => {
  const { power, distribution, answers } = await watched();

  power.emit("resume");
  power.emit("suspend");
  answers[0]?.resolve();
  await answers[0]?.promise;

  power.emit("resume");
  answers[1]?.reject(new Error("the window is gone"));
  await answers[1]?.promise.catch(() => undefined);

  expect(distribution).not.toHaveBeenCalled();
});
