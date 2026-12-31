import { Effect, type Scope, Struct } from "effect";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { readAt } from "../live-collection.js";
import {
  type HostReadTransport,
  type LiveReadAsked,
  type LiveReadName,
  type ReadSource,
  SHELL_FIELDS,
  type ShellState,
} from "../read-transport.js";
import { taskListFollowing } from "../task-list-following.js";
import { type AppStateStore, publishAppStateChanges } from "./app-state-store.js";

interface StateReads extends Pick<HostReadTransport, "shell" | "taskList"> {
  readonly guarded: (listener: () => void) => () => void;
  readonly rows: <Read extends LiveReadName>(
    read: Read,
    ids: LiveReadAsked<Read>["ids"],
  ) => ReadSource<AppHostRead<AppHostReads[Read]> | undefined>;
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

export function stateReads(
  state: AppStateStore,
  report: (message: string) => void,
): Effect.Effect<StateReads, never, Scope.Scope> {
  return Effect.gen(function* () {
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

    return {
      guarded,
      rows: <Read extends LiveReadName>(read: Read, ids: LiveReadAsked<Read>["ids"]) =>
        readFromState(
          () =>
            // SAFETY: what a read's slice holds at its whole path of ids is that read (`HOST_READ_SLICE`).
            readAt(state.snapshot()[read], ids) as AppHostRead<AppHostReads[Read]> | undefined,
        ),
      shell: readFromState(shellReader(state)),
      taskList: following.collections,
    };
  });
}
