import { Effect, FiberSet, type Scope } from "effect";
import type { AppHostReads } from "../app-state.js";
import type { ActPortClient, PortActKind } from "../contract/index.js";
import { defectReported } from "../defect-reported.js";
import { followStream, type OpenedStream } from "../follow-stream.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { KeptFollow } from "../kept-now.js";
import type {
  HostReadTransport,
  LiveReadAsked,
  LiveReadName,
  LiveReadSource,
} from "../read-transport.js";
import { sharedFollows } from "../shared-follows.js";
import type { AppStateStore } from "./app-state-store.js";
import { stateReads } from "./state-reads.js";

interface PortTransportDependencies {
  readonly acts: ActPortClient;
  readonly state: AppStateStore;
  readonly inboxRows: InboxRowsSource;
  readonly report: (message: string) => void;
}

function openFollow(acts: ActPortClient, follow: KeptFollow): Promise<OpenedStream<unknown>> {
  // SAFETY: a follow is opened with its own key, by `KeptFollow`'s mapping.
  const open = acts[follow.kind] as (key: KeptFollow["key"]) => Promise<OpenedStream<unknown>>;

  return open(follow.key);
}

function askRetry(acts: ActPortClient, retry: PortActKind, key: KeptFollow["key"]): Promise<void> {
  // SAFETY: a follow's Try again takes the follow's own key, by `LiveRetryKind`.
  const ask = acts[retry] as (key: KeptFollow["key"]) => Promise<void>;

  return ask(key);
}

export function portTransport({
  acts,
  state,
  inboxRows,
  report,
}: PortTransportDependencies): Effect.Effect<HostReadTransport, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberSet.make<void>();
    const run = yield* FiberSet.runtime(fibers)();
    const { rows, shell, taskList } = yield* stateReads(state, report);

    const holdFollow = sharedFollows((open, take) => {
      const held = run(
        defectReported(followStream(open, take), "a host read's follow failed", report),
      );

      return () => held.interruptUnsafe();
    });

    const liveRead = <Read extends LiveReadName>(
      read: Read,
      { ids, follow, rests }: LiveReadAsked<Read>,
    ): LiveReadSource<AppHostReads[Read]> => {
      const { snapshot, subscribe } = rows(read, ids);

      return {
        snapshot,
        subscribe: (listener) => {
          const unhear = subscribe(listener);

          if (follow === undefined || rests === true) return unhear;

          const release = holdFollow(JSON.stringify([follow.kind, follow.key]), () =>
            openFollow(acts, follow),
          );

          return () => {
            unhear();
            release();
          };
        },
        retry: async () => {
          if (follow?.retry !== undefined) await askRetry(acts, follow.retry, follow.key);
        },
      };
    };

    return { liveRead, taskList, inboxRows, shell };
  });
}
