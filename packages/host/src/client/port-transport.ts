import { keepIdentity } from "@repo/wire";
import { Effect, FiberSet, type Scope } from "effect";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { accountKeyOf } from "../app-state-reads.js";
import type { ActPortClient, LiveReadEvent, PortActKind } from "../contract/index.js";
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
import { stateReads, type WindowState } from "./state-reads.js";

interface PortTransportDependencies {
  readonly acts: ActPortClient;
  readonly state: AppStateStore | WindowState;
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
    const { rows, shell, taskList, whenMoved, window } = yield* stateReads(state, report);

    const streamed = new Map<string, unknown>();

    const holdFollow = sharedFollows((open, take) => {
      const held = run(
        defectReported(followStream(open, take), "a host read's follow failed", report),
      );

      return () => held.interruptUnsafe();
    }, streamed);

    const liveRead = <Read extends LiveReadName>(
      read: Read,
      { ids, follow, rests }: LiveReadAsked<Read>,
    ): LiveReadSource<AppHostReads[Read]> => {
      const stored = rows(read, ids);
      const followed = rests === true ? undefined : follow;
      const askedKey = JSON.stringify([followed?.kind, followed?.key]);

      const followKey = () => {
        const state = window.snapshot();

        return state === undefined ? undefined : `${accountKeyOf(state)} ${askedKey}`;
      };

      const readNow = (): AppHostRead<AppHostReads[Read]> | undefined => {
        const laidInDocumentAlone = window.snapshot()?.run.fixtureMode === true;
        const key = followKey();

        if (followed === undefined || key === undefined || laidInDocumentAlone) {
          return stored.snapshot();
        }

        // SAFETY: a follow's stream yields its own events, by `followProcedureOf`.
        const event = streamed.get(key) as LiveReadEvent | undefined;

        if (event?.slice !== read) return stored.snapshot();

        // SAFETY: an event names its slice, and carries that slice's read at the follow's own key.
        return event.read as AppHostRead<AppHostReads[Read]> | undefined;
      };

      let answered = readNow();
      let drawn = answered;

      const snapshot = (): AppHostRead<AppHostReads[Read]> | undefined => {
        const now = readNow();

        if (now === answered) return drawn;
        answered = now;
        drawn = keepIdentity(drawn, now);

        return drawn;
      };

      return {
        snapshot,
        subscribe: (listener) => {
          if (followed === undefined) return stored.subscribe(listener);
          const hear = whenMoved(snapshot, listener);

          const hold = (key: string | undefined) =>
            key === undefined
              ? () => undefined
              : holdFollow(key, () => openFollow(acts, followed), hear);

          let heldFor = followKey();
          let release = hold(heldFor);

          const unhear = window.subscribe(() => {
            const key = followKey();

            if (key !== heldFor) {
              heldFor = key;
              release();
              release = hold(key);
            }

            hear();
          });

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
