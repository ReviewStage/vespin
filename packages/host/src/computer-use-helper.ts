import type {
  ComputerApp,
  ComputerCursor,
  ComputerOutcome,
  MacComputerAction,
} from "@repo/features/machine-command-wire";
import { RECORDING_FAILURE, type RecordingFailure } from "@repo/features/recording-wire";
import {
  type Cause,
  Clock,
  Duration,
  Effect,
  Exit,
  Option,
  Queue,
  Schema,
  Scope,
  Semaphore,
  Stream,
} from "effect";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

export const COMPUTER_HELPER_FAILURE = {
  BAD_REQUEST: "bad_request",
  NOT_FOUND: "not_found",
  REFUSED: "refused",
  NO_PERMISSION: "no_permission",
  NO_WINDOW: "no_window",
  NO_STATE: "no_state",
  FAILED: "failed",
  RECORDING_NONE: "recording_none",
  RECORDING_RUNNING: "recording_running",
  RECORDING_EMPTY: "recording_empty",
  RECORDING_ENCODER: "recording_encoder",
  RECORDING_TOO_LARGE: "recording_too_large",
} as const;

const RECORDING_FAILURE_OF: ReadonlyMap<string, RecordingFailure> = new Map([
  [COMPUTER_HELPER_FAILURE.RECORDING_NONE, RECORDING_FAILURE.NONE],
  [COMPUTER_HELPER_FAILURE.RECORDING_RUNNING, RECORDING_FAILURE.RUNNING],
  [COMPUTER_HELPER_FAILURE.RECORDING_EMPTY, RECORDING_FAILURE.EMPTY],
  [COMPUTER_HELPER_FAILURE.RECORDING_ENCODER, RECORDING_FAILURE.ENCODER],
  [COMPUTER_HELPER_FAILURE.RECORDING_TOO_LARGE, RECORDING_FAILURE.TOO_LARGE],
]);

export const COMPUTER_HELPER_OP = {
  DESCRIBE_APP: "describe_app",
  LIST_INSTALLED_APPS: "list_installed_apps",
  PERMISSIONS: "permissions",
  RELEASE_CURSOR: "release_cursor",
} as const;

export interface ComputerAppPin {
  readonly pin_bundle_id?: string;
  readonly pin_pid?: number;
}

export interface ComputerCursorOwner {
  readonly cursor_agent?: string;
  readonly cursor_name?: string;
}

export type ComputerHelperRequest =
  | (MacComputerAction & ComputerAppPin & ComputerCursorOwner)
  | { readonly op: typeof COMPUTER_HELPER_OP.DESCRIBE_APP; readonly app: string }
  | {
      readonly op: typeof COMPUTER_HELPER_OP.RELEASE_CURSOR;
      readonly cursor_agent?: string;
    }
  | {
      readonly op:
        | typeof COMPUTER_HELPER_OP.LIST_INSTALLED_APPS
        | typeof COMPUTER_HELPER_OP.PERMISSIONS;
    };

export interface ComputerPermissions {
  readonly screenRecording: boolean;
  readonly accessibility: boolean;
  readonly fullDiskAccess: boolean;
}

export interface ComputerHelperRecording {
  readonly seconds: number;
  readonly width: number;
  readonly height: number;
  readonly mp4: string;
}

export type ComputerHelperAnswer =
  | { readonly outcome: ComputerOutcome }
  | { readonly recording: ComputerHelperRecording }
  | { readonly described: ComputerApp; readonly pid?: number }
  | { readonly permissions: ComputerPermissions; readonly restarting?: true }
  | { readonly failure: string; readonly message: string };

export interface ComputerUseHelperSeam {
  readonly ask: (
    request: ComputerHelperRequest,
    within: Duration.Duration,
    stillLet?: Effect.Effect<string | undefined>,
  ) => Effect.Effect<ComputerHelperAnswer>;
}

const helperAppSchema = Schema.Struct({
  name: Schema.String,
  pid: Schema.optionalKey(Schema.Int),
  bundle_id: Schema.optionalKey(Schema.String),
  icon_png: Schema.optionalKey(Schema.String),
  refused: Schema.Boolean,
});

const helperCursorSchema = Schema.Struct({ x_fraction: Schema.Number, y_fraction: Schema.Number });

const helperShotSchema = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  jpeg: Schema.String,
});

const helperLineSchema = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(false),
      error: Schema.Struct({ kind: Schema.String, message: Schema.String }),
    }),
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(true),
      apps: Schema.Array(helperAppSchema),
    }),
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(true),
      app: helperAppSchema,
      window: Schema.Struct({
        title: Schema.String,
        x: Schema.Number,
        y: Schema.Number,
        width: Schema.Number,
        height: Schema.Number,
      }),
      elements: Schema.String,
      truncated: Schema.Boolean,
      shots: Schema.Array(helperShotSchema),
      cursor: Schema.optionalKey(helperCursorSchema),
    }),
    Schema.Struct({ id: Schema.Number, ok: Schema.Literal(true), app: helperAppSchema }),
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(true),
      screen_recording: Schema.Boolean,
      accessibility: Schema.Boolean,
      full_disk_access: Schema.optionalKey(Schema.Boolean),
      restarting: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(true),
      done: Schema.String,
      cursor: Schema.optionalKey(helperCursorSchema),
      shot: Schema.optionalKey(helperShotSchema),
    }),
    Schema.Struct({
      id: Schema.Number,
      ok: Schema.Literal(true),
      recorded: Schema.Struct({
        seconds: Schema.Number,
        width: Schema.Number,
        height: Schema.Number,
        mp4: Schema.String,
      }),
    }),
  ]),
);

type HelperLine = typeof helperLineSchema.Type;

const readLine = Schema.decodeUnknownOption(helperLineSchema);

function wireApp(app: typeof helperAppSchema.Type): ComputerApp {
  return {
    name: app.name,
    refused: app.refused,
    ...(app.bundle_id === undefined ? undefined : { bundleId: app.bundle_id }),
    ...(app.icon_png === undefined ? undefined : { iconPng: app.icon_png }),
  };
}

function wireCursor(
  cursor: typeof helperCursorSchema.Type | undefined,
): { readonly cursor: ComputerCursor } | undefined {
  if (cursor === undefined) return undefined;
  const { x_fraction: x, y_fraction: y } = cursor;

  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  const held = (share: number) => Math.max(0, Math.min(1, share));

  return { cursor: { xFraction: held(x), yFraction: held(y) } };
}

function answerOf(line: HelperLine): ComputerHelperAnswer {
  if (!line.ok) {
    const unrecorded = RECORDING_FAILURE_OF.get(line.error.kind);

    return unrecorded === undefined
      ? { failure: line.error.kind, message: line.error.message }
      : { outcome: { unrecorded } };
  }

  if ("recorded" in line) return { recording: line.recorded };

  if ("apps" in line) return { outcome: { apps: line.apps.map(wireApp) } };

  if ("window" in line) {
    const { app, window, elements, truncated, shots, cursor } = line;

    return {
      outcome: { app: wireApp(app), window, elements, truncated, shots, ...wireCursor(cursor) },
    };
  }

  if ("app" in line) {
    const { pid } = line.app;

    return { described: wireApp(line.app), ...(pid === undefined ? undefined : { pid }) };
  }

  if ("screen_recording" in line) {
    return {
      permissions: {
        screenRecording: line.screen_recording,
        accessibility: line.accessibility,
        fullDiskAccess: line.full_disk_access ?? false,
      },
      ...(line.restarting === true ? { restarting: true } : undefined),
    };
  }

  const { done, cursor, shot } = line;

  return {
    outcome: { done, ...wireCursor(cursor), ...(shot === undefined ? undefined : { shot }) },
  };
}

const BUSY = "The computer-use helper was busy with an earlier request and did not answer in time.";

function refusedHere(message: string): ComputerHelperAnswer {
  return { failure: COMPUTER_HELPER_FAILURE.REFUSED, message };
}

function failed(message: string): ComputerHelperAnswer {
  return { failure: COMPUTER_HELPER_FAILURE.FAILED, message };
}

interface Running {
  readonly scope: Scope.Closeable;
  readonly requests: Queue.Queue<string>;
  readonly lines: Queue.Queue<string, Cause.Done>;
}

function answerFor(
  running: Running,
  id: number,
): Effect.Effect<Option.Option<ComputerHelperAnswer>> {
  return Effect.gen(function* () {
    for (;;) {
      const line = yield* Effect.option(Queue.take(running.lines));

      if (Option.isNone(line)) return Option.none();
      const read = readLine(line.value);

      if (Option.isSome(read) && read.value.id === id) return Option.some(answerOf(read.value));
    }
  });
}

export function computerUseHelperProcess(
  binary: string,
): Effect.Effect<
  ComputerUseHelperSeam,
  never,
  Scope.Scope | ChildProcessSpawner.ChildProcessSpawner
> {
  return Effect.gen(function* () {
    const outer = yield* Effect.scope;
    const spawner = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner>();
    const turn = yield* Semaphore.make(1);
    const encoder = new TextEncoder();
    let running: Running | undefined;
    let asked = 0;

    const started = Effect.gen(function* () {
      const scope = yield* Scope.fork(outer);
      const requests = yield* Queue.unbounded<string>();
      const lines = yield* Queue.unbounded<string, Cause.Done>();

      const handle = yield* ChildProcess.make(binary, [], {
        stdin: {
          stream: Stream.fromQueue(requests).pipe(Stream.map((text) => encoder.encode(text))),
          endOnDone: false,
        },
        stderr: "ignore",
      }).pipe(Scope.provide(scope), Effect.provideContext(spawner), Effect.option);

      if (Option.isNone(handle)) {
        yield* Scope.close(scope, Exit.void);

        return Option.none<Running>();
      }

      yield* handle.value.stdout.pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.runForEach((line) => Queue.offer(lines, line)),
        Effect.ignore,
        Effect.ensuring(Queue.end(lines)),
        Effect.forkIn(scope),
      );

      return Option.some<Running>({ scope, requests, lines });
    });

    const ended = (was: Running) =>
      Effect.suspend(() => {
        if (running === was) running = undefined;

        return Scope.close(was.scope, Exit.void);
      });

    const sent = (request: ComputerHelperRequest, deadline: number) =>
      Effect.gen(function* () {
        if (running === undefined) running = Option.getOrUndefined(yield* started);
        const current = running;

        if (current === undefined) return failed("The computer-use helper could not be started.");
        asked += 1;
        const id = asked;
        const left = Math.max(0, deadline - (yield* Clock.currentTimeMillis));

        if (left === 0)
          return failed("The computer-use helper was busy until the request's time ran out.");
        yield* Queue.offer(current.requests, `${JSON.stringify({ ...request, id })}\n`);

        const answer = yield* Effect.timeoutOption(
          answerFor(current, id),
          Duration.millis(left),
        ).pipe(Effect.onInterrupt(() => ended(current)));

        if (Option.isSome(answer) && Option.isSome(answer.value)) {
          const answered = answer.value.value;

          if ("restarting" in answered) yield* ended(current);

          return answered;
        }

        yield* ended(current);

        return failed(
          Option.isNone(answer)
            ? "The computer-use helper did not answer in time, so it was stopped."
            : "The computer-use helper stopped before it answered.",
        );
      });

    const ask = (
      request: ComputerHelperRequest,
      within: Duration.Duration,
      stillLet?: Effect.Effect<string | undefined>,
    ) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const deadline = (yield* Clock.currentTimeMillis) + Duration.toMillis(within);
          const took = yield* restore(Effect.timeoutOption(Semaphore.take(turn, 1), within));

          if (Option.isNone(took)) return failed(BUSY);

          const handed = Effect.gen(function* () {
            const why = stillLet === undefined ? undefined : yield* stillLet;

            if (why !== undefined) return refusedHere(why);

            return yield* sent(request, deadline);
          });

          return yield* restore(handed).pipe(Effect.ensuring(Semaphore.release(turn, 1)));
        }),
      );

    return { ask } satisfies ComputerUseHelperSeam;
  });
}
