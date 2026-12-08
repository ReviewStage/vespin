import { Clock, Effect, Exit } from "effect";

export const LAUNCH_STEP = {
  SANDBOX_OPENED: "sandbox opened",
  HOST_NAME: "host name",
  CHECKOUT: "checkout",
  REPOSITORY_COPY_START: "repository copy start",
  HOME_FILES: "home files",
  GITHUB_TOKEN: "github token",
  RUNNER_UPLOAD: "runner upload",
  SKILLS_UPLOAD: "skills upload",
  READY_SCRIPT: "ready script",
  RUNNER_START: "runner start",
  FIRST_LINES: "first lines",
  LAUNCH: "launch",
} as const;

type LaunchStep = (typeof LAUNCH_STEP)[keyof typeof LAUNCH_STEP];

const STEP_OUTCOME = { DONE: "done", FAILED: "failed" } as const;

export const launchStepTimed =
  (step: LaunchStep) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.gen(function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      const exit = yield* Effect.exit(effect);
      const ms = (yield* Clock.currentTimeMillis) - startedAt;
      const outcome = Exit.isSuccess(exit) ? STEP_OUTCOME.DONE : STEP_OUTCOME.FAILED;

      yield* Effect.logInfo(`launch step ${step}: ${ms} ms`).pipe(
        Effect.annotateLogs({ launchStep: step, ms, outcome }),
      );

      return yield* exit;
    });

export const launchStepsSummed = <A, E, R>(
  startedAt: number,
  launched: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const openedAt = yield* Clock.currentTimeMillis;
    const exit = yield* Effect.exit(launched);
    const endedAt = yield* Clock.currentTimeMillis;
    const openMs = openedAt - startedAt;
    const launchMs = endedAt - openedAt;
    const totalMs = endedAt - startedAt;

    yield* Effect.logInfo(
      `launch steps: open ${openMs} ms, launch ${launchMs} ms, total ${totalMs} ms`,
    ).pipe(
      Effect.annotateLogs({
        openMs,
        launchMs,
        totalMs,
        outcome: Exit.isSuccess(exit) ? STEP_OUTCOME.DONE : STEP_OUTCOME.FAILED,
      }),
    );

    return yield* exit;
  });
