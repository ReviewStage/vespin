import { KEEP_AWAKE, type KeepAwake } from "@repo/settings";
import { Duration, Effect, type Path, Schedule, Stream } from "effect";
import type * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { keepAwakeChoices } from "../keep-awake-record.js";

const CAFFEINATE = "/usr/bin/caffeinate";

const PMSET = "/usr/bin/pmset";

const ON_BATTERY = "'Battery Power'";

const POWER_EVERY = Duration.minutes(1);

export interface HostKeepAwakeOptions {
  readonly stateRoot: string;
  readonly working: Stream.Stream<boolean>;
  readonly pid: number;
}

type KeepAwakeServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path;

const pluggedInNow = Effect.scoped(
  Effect.gen(function* () {
    const handle = yield* ChildProcess.make(PMSET, ["-g", "ps"], {
      stdin: "ignore",
      stderr: "ignore",
    });

    const printed = yield* Stream.mkString(Stream.decodeText(handle.stdout));

    return !printed.includes(ON_BATTERY);
  }),
).pipe(Effect.orElseSucceed(() => true));

const pluggedIn: Stream.Stream<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =
  Stream.fromEffectSchedule(pluggedInNow, Schedule.spaced(POWER_EVERY)).pipe(Stream.changes);

const heldBy = (
  choice: KeepAwake,
  working: Stream.Stream<boolean>,
): Stream.Stream<boolean, never, ChildProcessSpawner.ChildProcessSpawner> => {
  switch (choice) {
    case KEEP_AWAKE.NEVER:
      return Stream.succeed(false);
    case KEEP_AWAKE.WORKING:
      return working;
    case KEEP_AWAKE.PLUGGED_IN:
      return Stream.zipLatestWith(working, pluggedIn, (running, plugged) => running || plugged);
    default: {
      const unhandled: never = choice;

      return Stream.die(new Error(`Unhandled keep-awake choice: ${String(unhandled)}`));
    }
  }
};

const held = (pid: number) =>
  Stream.fromEffectDrain(
    Effect.scoped(
      Effect.andThen(
        ChildProcess.make(CAFFEINATE, ["-i", "-w", String(pid)], {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        }),
        Effect.never,
      ),
    ).pipe(Effect.ignore),
  );

export const hostKeepAwake = (
  options: HostKeepAwakeOptions,
): Effect.Effect<void, never, KeepAwakeServices> =>
  keepAwakeChoices(options.stateRoot).pipe(
    Stream.switchMap((choice) => heldBy(choice, options.working)),
    Stream.changes,
    Stream.switchMap((hold) => (hold ? held(options.pid) : Stream.empty)),
    Stream.runDrain,
  );
