import { type AppStateStore, publishAppStateChanges } from "@repo/host/client";
import { Effect, Fiber } from "effect";

export interface AppStateObserved extends Pick<AppStateStore, "snapshot" | "taskList"> {
  readonly hear: (moved: () => void) => () => void;
}

export function appStateObserved(
  state: AppStateStore,
  runFork: (effect: Effect.Effect<void>) => Fiber.Fiber<void, unknown>,
): AppStateObserved {
  return {
    snapshot: () => state.snapshot(),
    taskList: () => state.taskList(),
    hear: (moved) => {
      let hearing = true;

      const publish = Effect.sync(() => {
        if (hearing) moved();
      });

      const fiber = runFork(
        Effect.scoped(
          Effect.andThen(
            publishAppStateChanges(
              state,
              () => publish,
              (message) => console.error(message),
            ),
            Effect.never,
          ),
        ),
      );

      return () => {
        hearing = false;
        runFork(Fiber.interrupt(fiber));
      };
    },
  };
}
