import { Effect, FiberSet, type Scope, Struct } from "effect";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { HOST_ACTS, isLiveFollow } from "../contract/index.js";
import { defectReported } from "../defect-reported.js";
import type { HostAssembly } from "../effect/host.js";
import type { HostActTable } from "../host-acts.js";
import { readAt, type SliceKeyed } from "../live-collection.js";
import {
  type HostReadTransport,
  type LiveReadAsked,
  type LiveReadName,
  type LiveReadSource,
  type ReadSource,
  SHELL_FIELDS,
  type ShellState,
} from "../read-transport.js";
import { taskListFollowing } from "../task-list-following.js";
import { type AppStateStore, publishAppStateChanges } from "./app-state-store.js";

interface InProcessTransportDependencies {
  readonly assembly: Pick<HostAssembly, "acts" | "inboxRows" | "liveReads">;
  readonly state: AppStateStore;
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

function shellReader(state: AppStateStore): () => ShellState {
  let from = state.snapshot();

  let shell: ShellState = Struct.pick(from, SHELL_FIELDS);

  return () => {
    const now = state.snapshot();

    if (now === from) return shell;
    from = now;

    if (SHELL_FIELDS.some((field) => shell[field] !== now[field]))
      shell = Struct.pick(now, SHELL_FIELDS);

    return shell;
  };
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
    const hearing = new Set<() => void>();
    const following = taskListFollowing();
    let lists = state.taskList();
    following.write(state.snapshot().version, lists);
    yield* Effect.addFinalizer(() => Effect.sync(following.stop));

    const layTaskList = () => {
      const next = state.taskList();

      if (next === lists) return;
      lists = next;
      following.write(state.snapshot().version, next);
    };

    yield* publishAppStateChanges(
      state,
      () =>
        Effect.sync(() => {
          try {
            layTaskList();
          } finally {
            for (const hear of [...hearing]) hear();
          }
        }),
      report,
    );

    const guarded = (listener: () => void) => () => {
      try {
        listener();
      } catch (error) {
        report(
          `a host read's listener failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    };

    const readFromState = <Value>(snapshot: () => Value): ReadSource<Value> => ({
      snapshot,
      subscribe: (listener) => {
        const tell = guarded(listener);
        let told = snapshot();

        const hear = () => {
          const next = snapshot();

          if (next === told) return;
          told = next;
          tell();
        };

        hearing.add(hear);

        return () => void hearing.delete(hear);
      },
    });

    const rowsSource = <Read extends LiveReadName>(
      read: Read,
      ids: LiveReadAsked<Read>["ids"],
    ): ReadSource<AppHostRead<AppHostReads[Read]> | undefined> => {
      const laidInDocumentAlone = state.snapshot().run.fixtureMode;

      const handle = laidInDocumentAlone
        ? undefined
        : // SAFETY: the hub answers undefined for a read that no held slice gathered.
          assembly.liveReads.of(read as LiveReadName & SliceKeyed);

      // SAFETY: what a read's slice holds at its whole path of ids is that read (`HOST_READ_SLICE`).
      const own = (at: AppHostRead<unknown> | undefined) =>
        at as AppHostRead<AppHostReads[Read]> | undefined;

      if (handle === undefined) {
        return readFromState(() => own(readAt(state.snapshot()[read], ids)));
      }

      // SAFETY: a query's ids are its own slice's whole key path, by `LiveReadAsked`.
      const path = ids as Parameters<typeof handle.readKey>[0];

      return {
        snapshot: () => own(handle.readKey(path)),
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

    return {
      liveRead,
      taskList: following.collections,
      inboxRows: assembly.inboxRows,
      shell: readFromState(shellReader(state)),
    };
  });
}
