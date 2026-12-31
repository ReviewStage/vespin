import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type GatewayHost,
  type GatewayShutdownOptions,
  type GatewayShutdownReport,
  type GatewayShutdownSteps,
  shutdownGatewayEffect,
} from "@repo/gateway";
import {
  Context,
  Data,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Ref,
  type Scope,
  type Stream,
} from "effect";
import type { Composer } from "../composer.js";
import type { FixtureInboxStore } from "../fixture-inbox-stored.js";
import type { HostActTable } from "../host-acts.js";
import type { HostConcern } from "../host-concerns.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { LiveReadHub } from "../live-read-hub.js";
import type { TaskListMoved } from "../task-list-moved.js";
import { layersInOrder } from "./composer.js";

export class HostDrainError extends Data.TaggedError("HostDrainError")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return `the drain did not finish: ${this.cause instanceof Error ? this.cause.message : String(this.cause)}`;
  }
}

export type HostDrain = (
  options?: GatewayShutdownOptions,
) => Effect.Effect<GatewayShutdownReport, HostDrainError>;

export const hostDrain = /* @__PURE__ */ Effect.fn("host/hostDrain")(function* (
  steps: GatewayShutdownSteps,
  report: (message: string) => void,
): Effect.fn.Return<HostDrain> {
  const claimed = yield* Ref.make(false);
  const outcome = yield* Deferred.make<GatewayShutdownReport, HostDrainError>();

  const run = (options: GatewayShutdownOptions) =>
    shutdownGatewayEffect(steps, options).pipe(
      Effect.catchDefect((cause) => new HostDrainError({ cause })),
      Effect.tap((settled) =>
        Effect.sync(() => {
          report(
            `shutting down: ${settled.settled ? "settled" : "unsettled"}, ${settled.canceled.length} canceled, ${settled.unresolved} unresolved`,
          );
        }),
      ),
      Effect.tapError((failure) => Effect.sync(() => report(failure.message))),
    );

  return (options = {}) =>
    Effect.gen(function* () {
      const taken = yield* Ref.getAndSet(claimed, true);

      if (!taken) yield* Deferred.into(run(options), outcome);

      return yield* Deferred.await(outcome);
    });
});

export interface HostAssembly {
  readonly gateway: GatewayHost;
  readonly acts: HostActTable;
  readonly concerns: ReadonlySet<HostConcern>;
  readonly startOrder: readonly Composer[];
  readonly armed: Effect.Effect<void, never, Scope.Scope>;
  readonly drain: HostDrain;
  readonly accountInboxFollow: Effect.Effect<void, never, Scope.Scope>;
  readonly taskListMoves: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  readonly queuedWrites: Effect.Effect<number | undefined>;
  readonly shownWorkspace: () => Effect.Effect<string | undefined>;
  readonly workspaceShown: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
  readonly agentsListed: () => readonly ListedAgent[] | undefined;
  readonly commandPids: () => readonly number[];
  readonly inboxRows: InboxRowsSource;
  readonly liveReads: LiveReadHub;
  readonly fixtureInbox?: Effect.Effect<FixtureInboxStore, never, Scope.Scope>;
}

export class HostAssemblyTag extends Context.Service<HostAssemblyTag, HostAssembly>()(
  "@repo/host/HostAssembly",
) {}

export interface StandingHost {
  readonly gateway: GatewayHost;
  readonly drain: HostDrain;
}

export class HostTag extends Context.Service<HostTag, StandingHost>()("@repo/host/Host") {}

export interface HostOpening {
  readonly begin: Effect.Effect<void>;
  readonly opened: Effect.Effect<void>;
}

export class HostOpeningTag extends Context.Service<HostOpeningTag, HostOpening>()(
  "@repo/host/HostOpening",
) {}

function standingOver<Armed>(
  assembly: HostAssembly,
  arming: Layer.Layer<Armed>,
): Layer.Layer<HostTag | Armed> {
  const composers = layersInOrder(
    assembly.startOrder.map((composer) => Layer.effectDiscard(composer.lifetime)),
  );

  const standing = Layer.effect(
    HostTag,
    Effect.as(
      Effect.addFinalizer(() => Effect.ignore(assembly.drain())),
      { gateway: assembly.gateway, drain: assembly.drain },
    ),
  );

  return standing.pipe(Layer.provideMerge(arming), Layer.provideMerge(composers));
}

export const hostStandingLayer: Layer.Layer<HostTag, never, HostAssemblyTag> = Layer.unwrap(
  Effect.map(HostAssemblyTag, (assembly) =>
    standingOver(assembly, Layer.effectDiscard(assembly.armed)),
  ),
);

export const hostStandingBesideOpeningLayer: Layer.Layer<
  HostTag | HostOpeningTag,
  never,
  HostAssemblyTag
> = Layer.unwrap(
  Effect.map(HostAssemblyTag, (assembly) =>
    standingOver(
      assembly,
      Layer.effect(
        HostOpeningTag,
        Effect.gen(function* () {
          const begun = yield* Deferred.make<void>();

          const opening = yield* Effect.forkScoped(
            Effect.andThen(Deferred.await(begun), assembly.armed),
          );

          return {
            begin: Effect.asVoid(Deferred.succeed(begun, undefined)),
            opened: Fiber.join(opening),
          };
        }),
      ),
    ),
  ),
);
