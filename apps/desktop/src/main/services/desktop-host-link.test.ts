import { it } from "@effect/vitest";
import { portTable, servePortTable } from "@repo/host/port-table";
import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { Effect } from "effect";
import { expect, vi } from "vitest";
import {
  HOST_POST,
  type HostAnswers,
  type HostPost,
  type MainAnswers,
} from "../../host/host-contract";
import { mainChannel } from "../../testing/main-ports";
import { type HostLink, hostLink, type RunHost } from "./desktop-host-link";

type Opened = Extract<HostPost, { readonly kind: typeof HOST_POST.OPEN }>;

const running = Effect.fnUntraced(function* (
  stands: (opened: number) => boolean,
  {
    recovers = false,
    spawns = () => true,
    quitsWhenLost = false,
  }: {
    readonly recovers?: boolean;
    readonly spawns?: (run: number) => boolean;
    readonly quitsWhenLost?: boolean;
  } = {},
) {
  const opened: Opened[] = [];
  const exits: ((code: number) => void)[] = [];
  const lines: number[] = [];
  const heard: Parameters<HostAnswers["shell"]>[0][] = [];
  const seen = { lost: 0, restarted: 0, gaveUp: 0, stopped: 0 };
  const settled: { readonly recovered: boolean; readonly opened: number }[] = [];
  let runs = 0;
  let microphone: string = MICROPHONE_STATUS.NOT_DETERMINED;

  const run: RunHost = (exited) => {
    runs += 1;

    if (!spawns(runs)) throw new Error("no process");
    const nth = runs;
    let gone = false;

    const exit = (code: number) => {
      if (gone) return;
      gone = true;
      exited(code);
    };

    exits.push(exit);

    return {
      kill: () => exit(15),
      post: (post, ports) => {
        if (post.kind === HOST_POST.STOP) {
          seen.stopped += 1;
          exit(0);

          return;
        }

        if (post.kind === HOST_POST.LINE) lines.push(nth);
        const [toMain, toHost] = ports;

        if (post.kind !== HOST_POST.OPEN || toMain === undefined || toHost === undefined) return;
        opened.push(post);
        const main = portTable<MainAnswers>(toMain);

        if (!stands(opened.length)) {
          void main.stood({ failed: { message: "no store", stack: undefined } });

          return;
        }

        servePortTable<Pick<HostAnswers, "shell">>(toHost, {
          shell: (moved) => void heard.push(moved),
        });
        void main.stood({});
      },
    };
  };

  const link: HostLink = yield* hostLink({
    run,
    runAtFailedLaunch: recovers ? run : undefined,
    // SAFETY: the link only posts, starts and listens on these ports, which the test's ports do.
    channel: mainChannel as never,
    // SAFETY: the test's host reads only the shell it is opened with.
    opening: () => ({ shell: { audio: { microphoneStatus: microphone } } }) as never,
    // SAFETY: the test's host asks main for nothing but `stood`, which the link serves itself.
    main: {} as never,
    now: () => 0,
    onLost: () => {
      seen.lost += 1;

      if (quitsWhenLost) void Effect.runPromise(link.stop);
    },
    onLossSettled: (recovered) => void settled.push({ recovered, opened: opened.length }),
    onRestarted: () => {
      seen.restarted += 1;
    },
    onGaveUp: () => {
      seen.gaveUp += 1;
    },
  });

  return {
    link,
    opened,
    heard,
    lines,
    connect: () => {
      // SAFETY: the test's host reads only the kind of a line.
      link.onceStood((post) => post({ kind: HOST_POST.LINE, window: {} as never }, []));
    },
    seen,
    settled,
    crash: () => exits.at(-1)?.(9),
    grant: () => {
      microphone = MICROPHONE_STATUS.GRANTED;
    },
  };
});

it.live("opens a new host with the shell as it stands when the host goes", () =>
  Effect.gen(function* () {
    const { link, opened, heard, seen, settled, crash, grant } = yield* running(() => true);
    yield* link.stood;
    grant();
    crash();
    yield* Effect.promise(() => vi.waitFor(() => expect(seen.restarted).toBe(1)));
    expect(settled).toEqual([{ recovered: true, opened: 2 }]);
    expect(opened.map(({ shell }) => shell.audio.microphoneStatus)).toEqual([
      MICROPHONE_STATUS.NOT_DETERMINED,
      MICROPHONE_STATUS.GRANTED,
    ]);
    yield* Effect.promise(() => link.answers().shell({ voiceCall: null }));
    expect(heard).toEqual([{ voiceCall: null }]);
  }).pipe(Effect.scoped),
);

it.live(
  "measures each call main makes to the host by its name, its wait apart from its work",
  () => {
    const telemetry = recordingTelemetry();

    return Effect.gen(function* () {
      const { link } = yield* running(() => true);
      yield* link.stood;
      yield* Effect.promise(() => link.answers().shell({ voiceCall: null }));

      expect(telemetry.named("ipc.act.duration_ms").map(({ attributes }) => attributes)).toEqual([
        { link: "main_to_host", act: "shell", phase: "queue" },
        { link: "main_to_host", act: "shell", phase: "work" },
      ]);
    }).pipe(Effect.scoped, Effect.provide(telemetry.layer));
  },
);

it.live("asks after the third restart fails, and opens again when told to", () =>
  Effect.gen(function* () {
    const { link, opened, seen, settled, crash } = yield* running((nth) => nth === 1 || nth > 5);
    yield* link.stood;
    crash();
    yield* Effect.promise(() => vi.waitFor(() => expect(seen.gaveUp).toBe(1)));
    expect(opened.length).toBe(4);
    expect(settled).toEqual([]);
    link.restart();
    yield* Effect.promise(() => vi.waitFor(() => expect(seen.restarted).toBe(1)));
    expect(settled).toEqual([{ recovered: false, opened: 6 }]);
  }).pipe(Effect.scoped),
);

it.live("fails the launch when the first host does not stand", () =>
  Effect.gen(function* () {
    const { link, seen } = yield* running(() => false);
    const exit = yield* Effect.exit(link.stood);
    expect(String(exit)).toContain("no store");
    expect(seen).toMatchObject({ lost: 0, restarted: 0 });
  }).pipe(Effect.scoped),
);

it.live("launches with the host main runs itself when its own process does not stand", () =>
  Effect.gen(function* () {
    const { link, opened, seen, settled } = yield* running((nth) => nth === 2, {
      recovers: true,
    });

    yield* link.stood;
    expect(settled).toEqual([{ recovered: true, opened: 2 }]);
    expect(opened.length).toBe(2);
    expect(seen).toMatchObject({ lost: 1, restarted: 0, gaveUp: 0 });
  }).pipe(Effect.scoped),
);

it.live("connects a window that was ready first to the host that launches, once it stands", () =>
  Effect.gen(function* () {
    const { link, connect, lines } = yield* running((nth) => nth === 2, { recovers: true });
    connect();
    expect(lines).toEqual([]);
    yield* link.stood;
    yield* Effect.promise(() => vi.waitFor(() => expect(lines).toEqual([2])));
  }).pipe(Effect.scoped),
);

it.live("connects a window that was ready last to the host that stands now", () =>
  Effect.gen(function* () {
    const { link, connect, crash, lines, seen } = yield* running(() => true);
    yield* link.stood;
    connect();
    yield* Effect.promise(() => vi.waitFor(() => expect(lines).toEqual([1])));
    crash();
    yield* Effect.promise(() => vi.waitFor(() => expect(seen.restarted).toBe(1)));
    connect();
    yield* Effect.promise(() => vi.waitFor(() => expect(lines).toEqual([1, 2])));
  }).pipe(Effect.scoped),
);

it.live("connects no window when the app quits while its host starts", () =>
  Effect.gen(function* () {
    const { link, connect, lines } = yield* running(() => true);
    connect();
    yield* link.stop;
    yield* link.stood;
    yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(lines).toEqual([]);
  }).pipe(Effect.scoped),
);

it.live("launches with the host main runs itself when its own process cannot be spawned", () =>
  Effect.gen(function* () {
    const { link, opened, seen } = yield* running(() => true, {
      recovers: true,
      spawns: (nth) => nth === 2,
    });

    yield* link.stood;
    expect(opened.length).toBe(1);
    expect(seen).toMatchObject({ lost: 1, restarted: 0, gaveUp: 0 });
  }).pipe(Effect.scoped),
);

it.live("opens no host in main when the app quits as its own process fails to stand", () =>
  Effect.gen(function* () {
    const { link, opened, seen } = yield* running(() => false, {
      recovers: true,
      quitsWhenLost: true,
    });

    const exit = yield* Effect.exit(link.stood);
    expect(String(exit)).toContain("no store");
    expect(seen.lost).toBe(1);
    expect(opened.length).toBe(1);
  }).pipe(Effect.scoped),
);

it.live("stops the host with the app, and does not count that as a loss", () =>
  Effect.gen(function* () {
    const seen = yield* Effect.scoped(
      Effect.gen(function* () {
        const host = yield* running(() => true);
        yield* host.link.stood;
        yield* host.link.stop;

        return host.seen;
      }),
    );

    expect(seen).toEqual({ lost: 0, restarted: 0, gaveUp: 0, stopped: 1 });
  }),
);
