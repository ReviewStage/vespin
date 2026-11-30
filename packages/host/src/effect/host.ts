/**
 * The host as it stands once every composer has started, as a `Layer` over
 * its assembly.
 *
 * The assembly is the construction the merge already performs — every
 * composer built and linked, the method tables folded, the service composed —
 * and holds nothing that has begun. The standing layer is what begins it: the
 * composers' layers in the launch's order, the arming of the loops after the
 * last of them, and the drain registered last of all, so that closing the one
 * scope the layer was built in runs the drain first, disarms the loops, and
 * stops every composer in the reverse of the order it started. That close is
 * the whole quit, and there is no other order to run it in.
 */

import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type GatewayHost,
  type GatewayShutdownOptions,
  type GatewayShutdownReport,
  type GatewayShutdownSteps,
  type NodeRegistry,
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
import type { HostActTable } from "../host-acts.js";
import type { HostConcern } from "../host-concerns.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { TaskListRowsSource } from "../task-list-kept-rows.js";
import type { TaskListMoved } from "../task-list-moved.js";
import { layersInOrder } from "./composer.js";

/** The drain's steps did not run to their end; what they could not settle is what the next launch marks interrupted. */
export class HostDrainError extends Data.TaggedError("HostDrainError")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return `the drain did not finish: ${this.cause instanceof Error ? this.cause.message : String(this.cause)}`;
  }
}

/**
 * The explicit quit's steps, run once whichever door asks for them: the
 * adaptor's `stop` with the caller's own deadline, or the scope's own close
 * with the defaults. A second ask joins the first rather than closing the
 * admissions and canceling the runs again.
 */
export type HostDrain = (
  options?: GatewayShutdownOptions,
) => Effect.Effect<GatewayShutdownReport, HostDrainError>;

/**
 * The explicit quit's steps as the one drain both doors run: the first ask
 * runs them under its own options and reports what became of them, and every
 * later ask, whatever its options, is answered with that outcome, so the
 * admissions close and the runs are canceled once however many times the
 * quit arrives.
 */
export const hostDrain = /* @__PURE__ */ Effect.fn("host/hostDrain")(function* (
  steps: GatewayShutdownSteps,
  report: (message: string) => void,
): Effect.fn.Return<HostDrain> {
  const claimed = yield* Ref.make(false);
  const outcome = yield* Deferred.make<GatewayShutdownReport, HostDrainError>();

  const run = (options: GatewayShutdownOptions) =>
    shutdownGatewayEffect(steps, options).pipe(
      // A step that died is a defect of the coordinator's own effect, since
      // what the steps reach is work it did not write; it is the drain's
      // named refusal here rather than a defect that would take the close
      // down with it.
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

/** Everything constructed and linked, and nothing yet begun. */
export interface HostAssembly {
  /** The one boundary a client reaches this host through. */
  readonly gateway: GatewayHost;
  /** Every declared act's handler, which a window's act port answers directly. */
  readonly acts: HostActTable;
  /** Where the client offers this machine's native capabilities and the host asks for them. */
  readonly nodes: NodeRegistry;
  /** The concerns this host runs: every one but the platform concerns it was built without. */
  readonly concerns: ReadonlySet<HostConcern>;
  /** The composers in the order the launch has to keep; the quit is this order reversed. */
  readonly startOrder: readonly Composer[];
  /**
   * What the launch arms once every owner of a cadence has started, in the
   * scope the host stands in: the account gate opened where it already stands
   * open, and the scope's own close is what disarms it, before any composer
   * stops.
   */
  readonly armed: Effect.Effect<void, never, Scope.Scope>;
  readonly drain: HostDrain;
  /** The account's task list as each drawing of it moves its tasks and agents, followed while the caller's scope stands, the list as last drawn told whole first: what a client's notices read the tasks and agents from (`client/client-notices.ts`). */
  readonly taskListMoves: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  /** Every agent on a task as the account's task list last drew it, the archived among them; none before it first drew: what the desktop counts the agents at work by. */
  readonly agentsListed: () => readonly ListedAgent[] | undefined;
  /** The pool's Inbox kind as the iPhone's screens read it where its items are kept on disk (`inbox-rows.ts`). */
  readonly inboxRows: InboxRowsSource;
  /** The task list's plans and agents as the iPhone's screens read them where they are kept on disk (`task-list-kept-rows.ts`). */
  readonly taskListRows: TaskListRowsSource;
}

export class HostAssemblyTag extends Context.Service<HostAssemblyTag, HostAssembly>()(
  "@repo/host/HostAssembly",
) {}

/** The host with every composer started: what a client operates and what the quit drains. */
export interface StandingHost {
  readonly gateway: GatewayHost;
  readonly drain: HostDrain;
}

export class HostTag extends Context.Service<HostTag, StandingHost>()("@repo/host/Host") {}

/**
 * The account's opening (`HostAssembly.armed`) as a host stands it beside
 * itself rather than before (`hostStandingBesideOpeningLayer`): `begin` lets
 * it run, once the launch has read what its screens draw first, and
 * `opened` answers once it ran to its end, dying with whatever ended it.
 */
export interface HostOpening {
  readonly begin: Effect.Effect<void>;
  readonly opened: Effect.Effect<void>;
}

export class HostOpeningTag extends Context.Service<HostOpeningTag, HostOpening>()(
  "@repo/host/HostOpening",
) {}

/**
 * The composers started in the assembly's order, then `arming`, then the
 * drain registered as the last finalizer, so the scope this layer is built
 * in closes as the quit: drain, disarm, then every composer's stop in the
 * reverse of its start.
 */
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

/**
 * The composers started in the assembly's order, the loops armed after the
 * last of them, and the drain registered as the last finalizer, so the scope
 * this layer is built in closes as the quit: drain, disarm, then every
 * composer's stop in the reverse of its start.
 */
export const hostStandingLayer: Layer.Layer<HostTag, never, HostAssemblyTag> = Layer.unwrap(
  Effect.map(HostAssemblyTag, (assembly) =>
    standingOver(assembly, Layer.effectDiscard(assembly.armed)),
  ),
);

/**
 * The host standing as `hostStandingLayer` stands it, but that the account's
 * opening runs beside the standing host rather than before it: the iPhone's,
 * whose host shares the one JavaScript thread with its screens, so they draw
 * what the phone keeps while the account's concerns open, as they already do
 * while a sign-in opens them. Note that the opening waits on its `begin`
 * (`HostOpening`), so the launch reads its first document before any concern
 * opens and no answer of theirs lands under it, and that it stands where the
 * arming stands, so the quit still drains first and disarms before any
 * composer stops. The opening cannot fail (`HostAssembly.armed`); a defect in
 * it is answered by `opened`, which the launch says as a host that could not
 * start.
 */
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
