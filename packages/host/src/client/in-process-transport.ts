import { Effect, FiberSet, type Scope } from "effect";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { HOST_ACTS, isLiveFollow } from "../contract/index.js";
import { defectReported } from "../defect-reported.js";
import type { HostAssembly } from "../effect/host.js";
import type { HostActTable } from "../host-acts.js";
import type { SliceKeyed } from "../live-collection.js";
import type {
  HostReadTransport,
  LiveReadAsked,
  LiveReadName,
  LiveReadSource,
  ReadSource,
} from "../read-transport.js";
import type { AppStateStore } from "./app-state-store.js";
import { stateReads, type WindowState } from "./state-reads.js";

interface InProcessTransportDependencies {
  readonly assembly: Pick<HostAssembly, "acts" | "inboxRows" | "liveReads">;
  readonly state: AppStateStore | WindowState;
  readonly report: (message: string) => void;
}

interface FollowHandler {
  readonly hold: (key: never) => Effect.Effect<void, never, Scope.Scope>;
  readonly retry?: (key: never) => Effect.Effect<void>;
}

function followHandlers(acts: HostActTable): ReadonlyMap<string, FollowHandler> {
  return new Map(
    Object.entries(HOST_ACTS).flatMap(([name, act]) =>
      isLiveFollow(act)
        ? // SAFETY: the table holds each follow's handler under the follow's own name, by `HostActTable`'s mapping.
          [[act.kind, acts[name as keyof HostActTable] as FollowHandler] as const]
        : [],
    ),
  );
}

export function inProcessTransport({
  assembly,
  state,
  report,
}: InProcessTransportDependencies): Effect.Effect<HostReadTransport, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberSet.make<void>();
    const run = yield* FiberSet.runtime(fibers)();
    const runPromise = yield* FiberSet.runtimePromise(fibers)();
    const handlers = followHandlers(assembly.acts);
    const { guarded, rows, shell, taskList, window } = yield* stateReads(state, report);

    const rowsSource = <Read extends LiveReadName>(
      read: Read,
      ids: LiveReadAsked<Read>["ids"],
    ): ReadSource<AppHostRead<AppHostReads[Read]> | undefined> => {
      const laidInDocumentAlone = window.snapshot()?.run.fixtureMode === true;

      const handle = laidInDocumentAlone
        ? undefined
        : // SAFETY: the hub answers undefined for a read that no held slice gathered.
          assembly.liveReads.of(read as LiveReadName & SliceKeyed);

      if (handle === undefined) return rows(read, ids);

      // SAFETY: a query's ids are its own slice's whole key path, by `LiveReadAsked`.
      const path = ids as Parameters<typeof handle.readKey>[0];

      return {
        snapshot: () =>
          // SAFETY: what a read's slice holds at its whole path of ids is that read (`HOST_READ_SLICE`).
          handle.readKey(path) as AppHostRead<AppHostReads[Read]> | undefined,
        subscribe: (listener) => handle.subscribeKey(path, guarded(listener)),
      };
    };

    const liveRead = <Read extends LiveReadName>(
      read: Read,
      { ids, follow, rests }: LiveReadAsked<Read>,
    ): LiveReadSource<AppHostReads[Read]> => {
      const { snapshot, subscribe } = rowsSource(read, ids);
      const handler = follow === undefined ? undefined : handlers.get(follow.kind);
      // SAFETY: a follow is asked with its own key, by `LiveReadFollow`'s mapping.
      const key = follow?.key as never;

      return {
        snapshot,
        subscribe: (listener) => {
          const unhear = subscribe(listener);

          if (handler === undefined || rests === true) return unhear;

          const held = run(
            defectReported(
              Effect.scoped(Effect.andThen(handler.hold(key), Effect.never)),
              "a host read's follow failed",
              report,
            ),
          );

          return () => {
            unhear();
            held.interruptUnsafe();
          };
        },
        retry: async () => {
          if (handler?.retry === undefined) return;
          await runPromise(
            defectReported(handler.retry(key), "a host read's retry failed", report),
          );
        },
      };
    };

    return { liveRead, taskList, inboxRows: assembly.inboxRows, shell };
  });
}
