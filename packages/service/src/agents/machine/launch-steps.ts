import { Clock, Effect, Exit, Ref } from "effect";

export const LAUNCH_STEP = {
  SANDBOX_OPENED: "sandbox opened",
  HOST_NAME: "host name",
  DRIVE_TO_DISK: "drive to disk",
  TEMP_UNPACKED: "temp unpacked",
  WORKSPACE_HANDOVER: "workspace handover",
  BOOTSTRAP: "bootstrap",
  CHECKOUT: "checkout",
  REPOSITORY_COPY_START: "repository copy start",
  GIT_IDENTITY: "git identity",
  GITHUB_TOKEN: "github token",
  RUNNER_CHECK: "runner check",
  RUNNER_UPLOAD: "runner upload",
  SKILLS_UPLOAD: "skills upload",
  RUNNER_AND_SKILLS_UPLOAD: "runner and skills upload",
  READY_SCRIPT: "ready script",
  RUNNER_START: "runner start",
  FIRST_LINES: "first lines",
  LAUNCH: "launch",
} as const;

export type LaunchStep = (typeof LAUNCH_STEP)[keyof typeof LAUNCH_STEP];

export const STEP_OUTCOME = { DONE: "done", FAILED: "failed" } as const;

const outcomeOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isSuccess(exit) ? STEP_OUTCOME.DONE : STEP_OUTCOME.FAILED;

type StepOutcome = (typeof STEP_OUTCOME)[keyof typeof STEP_OUTCOME];

export const launchStepLogged = (step: LaunchStep, ms: number, outcome: StepOutcome) =>
  Effect.logInfo(`launch step ${step}: ${ms} ms, ${outcome}`).pipe(
    Effect.annotateLogs({ launchStep: step, ms, outcome }),
  );

export const launchStepTimed =
  (step: LaunchStep) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.flatMap(Clock.currentTimeMillis, (startedAt) =>
      effect.pipe(
        Effect.onExit((exit) =>
          Effect.flatMap(Clock.currentTimeMillis, (endedAt) =>
            launchStepLogged(step, endedAt - startedAt, outcomeOf(exit)),
          ),
        ),
      ),
    );

const summaryLogged = (startedAt: number, launchedAt: number | undefined, outcome: string) =>
  Effect.gen(function* () {
    const endedAt = yield* Clock.currentTimeMillis;
    const totalMs = endedAt - startedAt;

    if (launchedAt === undefined) {
      return yield* Effect.logInfo(
        `launch steps: open ${totalMs} ms, not launched, total ${totalMs} ms, ${outcome}`,
      ).pipe(Effect.annotateLogs({ openMs: totalMs, totalMs, launched: false, outcome }));
    }

    const openMs = launchedAt - startedAt;
    const launchMs = endedAt - launchedAt;

    yield* Effect.logInfo(
      `launch steps: open ${openMs} ms, launch ${launchMs} ms, total ${totalMs} ms, ${outcome}`,
    ).pipe(Effect.annotateLogs({ openMs, launchMs, totalMs, launched: true, outcome }));
  });

export const launchStepsSummed = <A, E, R>(
  opened: (launching: Effect.Effect<void>) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;
    const launchedAt = yield* Ref.make<number | undefined>(undefined);
    const launching = Effect.flatMap(Clock.currentTimeMillis, (at) => Ref.set(launchedAt, at));

    return yield* opened(launching).pipe(
      Effect.onExit((exit) =>
        Effect.flatMap(Ref.get(launchedAt), (at) => summaryLogged(startedAt, at, outcomeOf(exit))),
      ),
    );
  });
