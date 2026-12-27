import { createHash } from "node:crypto";
import { type Duration, Effect } from "effect";
import type { ComputeSandboxService } from "../compute-sandbox.js";
import type { SandboxService } from "../sandbox.js";
import { SANDBOX_CALL_SPAN, SANDBOX_SPAN_ATTRIBUTE } from "../sandbox-call.js";
import {
  SANDBOX_CALL,
  type SandboxError,
  type SandboxGetOrCreate,
  SandboxGone,
  type SandboxGotOrCreated,
  type SandboxTarget,
  sandboxNameOf,
} from "../vocabulary.js";
import type { SandboxProvider } from "./sandbox-provider.js";

const SANDBOX_ADAPTER = { NATIVE: "native", WRAPPED: "computesdk" } as const;

const SANDBOX_OPENING = { CREATE: "create", WAKE: "wake" } as const;

type SandboxOpening = (typeof SANDBOX_OPENING)[keyof typeof SANDBOX_OPENING];

const OPEN_SPAN = "web/sandboxOpen";

const PERCENT = 100;

const { GET_OR_CREATE } = SANDBOX_CALL;

export interface NativeShare {
  readonly percent: number;
  readonly open: (lifetime: Duration.Duration) => SandboxProvider;
}

export function inNativeShare(name: string, percent: number): boolean {
  return createHash("sha256").update(name).digest().readUInt32BE() % PERCENT < percent;
}

export function nativelyShared(
  wrapped: ComputeSandboxService,
  native: SandboxProvider,
  percent: number,
): SandboxService {
  const { forgetHandle, ...service } = wrapped;

  const on = <A>(
    name: string,
    natively: Effect.Effect<A, SandboxError>,
    otherwise: Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => {
    const isNative = inNativeShare(name, percent);

    return Effect.annotateSpans(isNative ? natively : otherwise, {
      [SANDBOX_SPAN_ATTRIBUTE.PROVIDER]: service.provider,
      [SANDBOX_SPAN_ATTRIBUTE.ADAPTER]: isNative ? SANDBOX_ADAPTER.NATIVE : SANDBOX_ADAPTER.WRAPPED,
    });
  };

  const opening =
    (as: SandboxOpening) =>
    <A>(effect: Effect.Effect<A, SandboxError>) =>
      Effect.withSpan(effect, OPEN_SPAN, {
        attributes: { [SANDBOX_SPAN_ATTRIBUTE.OPENING]: as },
      });

  const forgetting = <A>(name: string, moved: Effect.Effect<A, SandboxError>) =>
    Effect.ensuring(
      moved,
      Effect.sync(() => forgetHandle(name)),
    );

  const started = (name: string) => forgetting(name, native.start(name));

  const destroyed = (name: string) => forgetting(name, native.destroy(name));

  const gotOrCreated = (
    ask: SandboxGetOrCreate,
  ): Effect.Effect<SandboxGotOrCreated, SandboxError> =>
    Effect.gen(function* () {
      if (ask.id !== undefined) {
        const up = yield* started(ask.id);

        if (up !== undefined) return { sandbox: up, created: false };

        if ((yield* native.find(ask.id)) !== undefined) yield* destroyed(ask.id);
      }

      const sandbox = yield* native
        .create(ask)
        .pipe(
          Effect.catchTag("SandboxGone", () =>
            Effect.fail(new SandboxGone({ call: GET_OR_CREATE })),
          ),
        );

      return { sandbox, created: true };
    }).pipe(Effect.withSpan(SANDBOX_CALL_SPAN[GET_OR_CREATE]));

  const onTarget = <A>(
    target: SandboxTarget,
    natively: Effect.Effect<A, SandboxError>,
    otherwise: Effect.Effect<A, SandboxError>,
  ) => on(sandboxNameOf(target), natively, otherwise);

  return {
    ...service,
    get: (name) => on(name, native.find(name), service.get(name)),
    create: (ask) =>
      on(
        ask.label,
        opening(SANDBOX_OPENING.CREATE)(native.create(ask)),
        opening(SANDBOX_OPENING.CREATE)(service.create(ask)),
      ),
    getOrCreate: (ask) => {
      const as = opening(ask.id === undefined ? SANDBOX_OPENING.CREATE : SANDBOX_OPENING.WAKE);

      return on(ask.id ?? ask.label, as(gotOrCreated(ask)), as(service.getOrCreate(ask)));
    },
    resume: (name) => {
      const as = opening(SANDBOX_OPENING.WAKE);

      return on(name, as(started(name)), as(service.resume(name)));
    },
    delete: (name) => on(name, destroyed(name), service.delete(name)),
    pause: (target) =>
      onTarget(
        target,
        forgetting(sandboxNameOf(target), native.stop(target)),
        service.pause(target),
      ),
    route: (target, port) =>
      onTarget(target, native.openPort(target, port), service.route(target, port)),
    run: (target, ask) => onTarget(target, native.run(target, ask), service.run(target, ask)),
    writeFiles: (target, files) =>
      onTarget(target, native.writeFiles(target, files), service.writeFiles(target, files)),
    readFile: (target, path, maxBytes) =>
      onTarget(
        target,
        native.readFile(target, path, maxBytes),
        service.readFile(target, path, maxBytes),
      ),
  };
}
