import { Effect, type Scope, Struct } from "effect";
import type { AppHostRead, AppHostReads, AppState, LiveReadSlices } from "../app-state.js";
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
import { AppStateStore, publishAppStateChanges } from "./app-state-store.js";

export interface WindowState extends ReadSource<AppState | undefined> {
  readonly taskList: HostReadTransport["taskList"];
}

interface StateReads extends Pick<HostReadTransport, "shell" | "taskList"> {
  readonly guarded: (listener: () => void) => () => void;
  readonly whenMoved: <Value>(snapshot: () => Value, listener: () => void) => () => void;
  readonly window: WindowState;
  readonly staged: () => boolean;
  readonly rows: <Read extends LiveReadName>(
    read: Read,
    ids: LiveReadAsked<Read>["ids"],
  ) => ReadSource<AppHostRead<AppHostReads[Read]> | undefined>;
}

function shellReader(state: WindowState): () => ShellState {
  let read: { readonly from: AppState; readonly shell: ShellState } | undefined;

  return () => {
    const now = state.snapshot();

    if (now === undefined) throw new Error("The shell is read before the app state is.");

    if (read?.from === now) return read.shell;
    const held = read?.shell;

    const shell =
      held !== undefined && SHELL_FIELDS.every((field) => held[field] === now[field])
        ? held
        : Struct.pick(now, SHELL_FIELDS);

    read = { from: now, shell };

    return shell;
  };
}

function storeWindow(
  state: AppStateStore,
  report: (message: string) => void,
): Effect.Effect<WindowState, never, Scope.Scope> {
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

    return {
      snapshot: () => state.snapshot(),
      subscribe: (hear) => {
        hearing.add(hear);

        return () => void hearing.delete(hear);
      },
      taskList: following.collections,
    };
  });
}

export function stateReads(
  state: AppStateStore | WindowState,
  report: (message: string) => void,
): Effect.Effect<StateReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const window = state instanceof AppStateStore ? yield* storeWindow(state, report) : state;

    const guarded = (listener: () => void) => () => {
      try {
        listener();
      } catch (error) {
        report(
          `a host read's listener failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    };

    const whenMoved = <Value>(snapshot: () => Value, listener: () => void) => {
      const tell = guarded(listener);
      let told = snapshot();

      return () => {
        const next = snapshot();

        if (next === told) return;
        told = next;
        tell();
      };
    };

    const readFromState = <Value>(snapshot: () => Value): ReadSource<Value> => ({
      snapshot,
      subscribe: (listener) => window.subscribe(whenMoved(snapshot, listener)),
    });

    return {
      guarded,
      whenMoved,
      window,
      staged: () => window.snapshot()?.run.fixtureMode === true,
      rows: <Read extends LiveReadName>(read: Read, ids: LiveReadAsked<Read>["ids"]) =>
        readFromState(() => {
          const now: Partial<LiveReadSlices> | undefined = window.snapshot();

          if (now === undefined) return undefined;

          // SAFETY: what a read's slice holds at its whole path of ids is that read (`HOST_READ_SLICE`).
          return readAt(now[read], ids) as AppHostRead<AppHostReads[Read]> | undefined;
        }),
      shell: readFromState(shellReader(window)),
      taskList: window.taskList,
    };
  });
}
