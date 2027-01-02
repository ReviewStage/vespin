import path from "node:path";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { actsTimed, IPC_LINK } from "@repo/host/ipc-metrics";
import { type PortTable, portTable, servePortTable, told } from "@repo/host/port-table";
import { Effect, type Scope } from "effect";
import { type MessagePortMain, utilityProcess } from "electron";
import { type HostPlace, openDesktopHost, type PostToHost } from "../../host/desktop-host";
import {
  HOST_POST,
  type HostAnswers,
  type HostPost,
  type MainAnswers,
} from "../../host/host-contract";

const HOST_ENTRY = "desktop-host.js";

const MAXIMUM_RESTARTS = 3;

const RESTARTS_COUNTED_WITHIN_MS = 5 * 60 * 1_000;

interface RunningHost {
  readonly post: PostToHost;
  readonly kill: () => void;
}

const NOT_RUNNING: RunningHost = { post: () => undefined, kill: () => undefined };

export type RunHost = (exited: (code: number) => void) => RunningHost;

export function hostInMain(place: HostPlace): RunHost {
  return () => ({ post: openDesktopHost(() => place), kill: () => undefined });
}

export function hostInUtilityProcess(resourceDirectory: string): RunHost {
  return (exited) => {
    const child = utilityProcess.fork(path.join(resourceDirectory, HOST_ENTRY), [], {
      serviceName: `${PRODUCT_NAME} Host`,
    });

    child.on("exit", exited);

    return {
      // SAFETY: every port main hands over is Electron's own.
      post: (post, ports) => child.postMessage(post, [...ports] as MessagePortMain[]),
      kill: () => {
        child.kill();
      },
    };
  };
}

interface PortPair {
  readonly port1: MessagePortMain;
  readonly port2: MessagePortMain;
}

interface HostLinkDependencies {
  readonly run: RunHost;
  readonly runAtFailedLaunch?: RunHost | undefined;
  readonly channel: () => PortPair;
  readonly opening: () => Omit<Extract<HostPost, { readonly kind: typeof HOST_POST.OPEN }>, "kind">;
  readonly main: Omit<MainAnswers, "stood" | "stopped">;
  readonly now: () => number;
  readonly onLost: (lost: Error) => void;
  readonly onLossSettled: (recovered: boolean) => void;
  readonly onRestarted: () => void;
  readonly onGaveUp: () => void;
}

export interface HostLink {
  readonly answers: () => PortTable<HostAnswers>;
  readonly tell: <Answer>(say: (host: PortTable<HostAnswers>) => Promise<Answer>) => void;
  readonly onceStood: (then: (post: PostToHost) => void) => void;
  readonly stood: Effect.Effect<void>;
  readonly stop: Effect.Effect<void>;
  readonly restart: () => void;
}

interface Link {
  readonly running: RunningHost;
  readonly answers: PortTable<HostAnswers>;
  readonly stood: Promise<void>;
  readonly ended: Promise<void>;
}

export const hostLink = Effect.fnUntraced(function* (
  dependencies: HostLinkDependencies,
): Effect.fn.Return<HostLink, never, Scope.Scope> {
  const {
    runAtFailedLaunch,
    channel,
    opening,
    main,
    now,
    onLost,
    onLossSettled,
    onRestarted,
    onGaveUp,
  } = dependencies;

  const timed = yield* actsTimed(IPC_LINK.MAIN_TO_HOST);
  let run = dependencies.run;
  let stopping = false;
  let losses: number[] = [];
  let unsettled: { readonly recovered: boolean } | undefined;

  const settleLoss = (): void => {
    const settled = unsettled;
    unsettled = undefined;

    if (settled !== undefined) onLossSettled(settled.recovered);
  };

  const open = (): Link => {
    const toMain = channel();
    const toHost = channel();
    const stood = Promise.withResolvers<void>();
    const ended = Promise.withResolvers<void>();
    let standing = false;
    stood.promise.catch(() => undefined);

    servePortTable<MainAnswers>(toMain.port1, {
      ...main,
      stood: ({ failed }) => {
        if (failed !== undefined) {
          stood.reject(Object.assign(new Error(failed.message), { stack: failed.stack }));

          return;
        }

        standing = true;
        stood.resolve();
        settleLoss();
      },
      stopped: ended.resolve,
    });

    const exited = (code: number): void => {
      ended.resolve();

      if (stopping) return;
      const lost = new Error(`The host process exited with code ${code}`);

      if (standing) lose(lost);
      else stood.reject(lost);
    };

    const started = (): RunningHost => {
      try {
        return run(exited);
      } catch (cause) {
        ended.resolve();
        stood.reject(new Error("The host process could not be started", { cause }));

        return NOT_RUNNING;
      }
    };

    const running = started();

    running.post({ kind: HOST_POST.OPEN, ...opening() }, [toMain.port2, toHost.port2]);

    return {
      running,
      answers: portTable<HostAnswers>(toHost.port1, timed),
      stood: stood.promise,
      ended: ended.promise,
    };
  };

  const restart = (): void => {
    link = open();
    link.stood.then(onRestarted, lose);
  };

  const lose = (lost: Error): void => {
    if (stopping) return;
    link.running.kill();
    onLost(lost);
    unsettled ??= { recovered: true };
    const at = now();
    losses = [...losses.filter((earlier) => at - earlier < RESTARTS_COUNTED_WITHIN_MS), at];

    if (losses.length > MAXIMUM_RESTARTS) {
      unsettled = { recovered: false };
      onGaveUp();
    } else restart();
  };

  let link = open();

  const launched = link.stood.catch(async (lost: Error) => {
    if (runAtFailedLaunch === undefined || stopping) throw lost;
    onLost(lost);
    unsettled = { recovered: true };
    link.running.kill();
    await link.ended;

    if (stopping) throw lost;
    run = runAtFailedLaunch;
    link = open();

    return link.stood;
  });

  launched.catch(() => undefined);

  const stop = Effect.promise(() => {
    const { running, ended } = link;

    if (!stopping) {
      stopping = true;
      running.post({ kind: HOST_POST.STOP }, []);
    }

    return ended;
  });

  yield* Effect.addFinalizer(() =>
    Effect.andThen(
      stop,
      Effect.sync(() => link.running.kill()),
    ),
  );

  return {
    answers: () => link.answers,
    tell: (say) => {
      if (!stopping) told(say(link.answers));
    },
    onceStood: (then) => {
      void launched.then(
        () => {
          if (!stopping) then(link.running.post);
        },
        () => undefined,
      );
    },
    stood: Effect.promise(() => launched),
    stop,
    restart: () => {
      losses = [];
      restart();
    },
  };
});
