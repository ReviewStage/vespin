import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { DEVICE_BEAT } from "@repo/features/agent-wire";
import { DEVICE_AGENT_LINE_KIND, DEVICE_ARCH } from "@repo/features/device-agent-wire";
import {
  HOST_PAIRING_POLL_STATUS,
  HOST_WIRE,
  type HostPairingStartAnswer,
} from "@repo/features/host-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  jsonResponse,
  type RecordedRequest,
  type RecordingHttpClient,
  recordingHttpClient,
} from "@repo/wire/testing";
import { ConfigProvider, Duration, Effect, Fiber, Layer, Option } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { Environment, reporterLayer } from "../effect/seams.js";
import { readHostDevice, writeHostDevice } from "../host-device-record.js";
import { fakeClis } from "../testing/fake-clis.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { hostDaemon } from "./host-daemon.js";
import { type HostOs, LINUX_HOST } from "./host-os.js";
import { connectHostDevice, HOST_CONNECT_OUTCOME, type HostPairingCode } from "./host-pairing.js";
import { hostPlatform } from "./host-platform.js";

const SERVICE = "https://app.test";
const VERSION = "0.1.0";
const DEVICE_ID = "6bbcb1b9-6706-4c97-9197-374756ceee07";
const AGENT_ID = "0b6f9a4e-1c1d-4d2e-9f3a-5b7c8d9e0f12";
const LINE_ID = "d1c2b3a4-0000-4000-8000-000000000001";
const DEVICE_SECRET = `lkd_${"a".repeat(43)}`;
const POLL_SECRET = `lkp_${"c".repeat(43)}`;

/** What a pairing's start answers beside its poll secret: the service's own numbers, ten minutes and five seconds. */
const PAIRING_CODE: Omit<HostPairingStartAnswer, "pollSecret"> = {
  userCode: "BCDF-GHJK",
  url: `${SERVICE}/connect/BCDF-GHJK`,
  expiresInMs: 600_000,
  intervalMs: 5_000,
};

/** Where a pairing stands as a poll answers it. */
type HostPairingPollStatus =
  (typeof HOST_PAIRING_POLL_STATUS)[keyof typeof HOST_PAIRING_POLL_STATUS];

const RUNNER_TOKEN = "sk-ant-oat01-fixture-not-a-real-token";

/** The Node the daemon runs on, which its runners run on too. */
const NODE = "/opt/vespin-host/node/bin/node";

/** The runner's bundle every OS runs: the release's own. */
const RUNNER_BUNDLE = "/opt/vespin-host/lib/agent-runner.mjs";

const HTTP = {
  OK: 200,
  UNAUTHORIZED: 401,
  UPGRADE_REQUIRED: 426,
  SERVER_ERROR: 500,
} as const;

/** What anything else on the service's origin may answer: a 401 that says nothing of the host. */
const BARE_REFUSAL = { error: "invalid-token" } as const;

/** The box's device, as its record keeps it. */
const DEVICE = {
  deviceId: DEVICE_ID,
  deviceSecret: DEVICE_SECRET,
  serviceOrigin: SERVICE,
} as const;

/** Which machine fra-01 is, as its host reports it: a Linux box names no model. */
const FRA_01_MACHINE = { machineId: "e".repeat(64) } as const;

/** A Linux box named fra-01. */
const FRA_01: HostOs = { ...LINUX_HOST, deviceName: () => "fra-01", machine: () => FRA_01_MACHINE };

/** A box's platform on the OS given, as its daemon builds it, running as the user given. */
const platformOn = (os: HostOs, stateRoot: string, uid = 990) =>
  hostPlatform({
    os,
    installFolder: "/opt/vespin-host",
    arch: DEVICE_ARCH.X64,
    stateRoot,
    tempFolder: `${stateRoot}/machine-temp`,
    node: NODE,
    user: { uid, gid: uid },
    clis: fakeClis(),
  });

/** Every request the fake saw at the path given. */
const at = (requests: readonly RecordedRequest[], method: string, path: string) =>
  requests.filter((request) => request.method === method && request.pathname === path);

/** Yields until `done` holds, so the daemon's fibers and its file writes, which wait on no clock, run. */
const settled = (done: () => boolean) =>
  Effect.yieldNow.pipe(
    Effect.repeat({ until: done, times: 20_000 }),
    Effect.andThen(Effect.sync(() => expect(done()).toBe(true))),
  );

/** The clock moved on by `total`, a beat at a time, each step's fibers and file writes let run before the next. */
const elapsed = (total: Duration.Duration) =>
  Effect.forEach(
    Array.from({ length: Math.ceil(Duration.toMillis(total) / DEVICE_BEAT.EVERY_MS) }),
    () =>
      Effect.andThen(
        TestClock.adjust(Duration.millis(DEVICE_BEAT.EVERY_MS)),
        Effect.yieldNow.pipe(Effect.repeat({ times: 200 })),
      ),
    { discard: true },
  );

/** A box's state root and its home, under a folder of its own. */
const box = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped("host-daemon-");

  return { home: `${root}/home`, stateRoot: `${root}/state` };
});

/** Whether a spawn is the runner, started straight on the box on the daemon's own Node. */
const isRunner = (each: { readonly program: string; readonly args: readonly string[] }) =>
  each.program === NODE && each.args.includes(RUNNER_BUNDLE);

/** The daemon's world: its home and shell, a spawner whose login shell answers a PATH and whose runners run, and the reports it makes. */
const world = (home: string, reports: string[]) => {
  const spawner = scriptedSpawner((program, args) => {
    if (program === "/bin/bash" && args[0] === "-l")
      return { stdout: "/usr/bin:/bin", exitCode: 0 };

    if (isRunner({ program, args })) return {};

    return undefined;
  });

  const layer = Layer.mergeAll(
    NodeFileSystem.layer,
    NodePath.layer,
    spawner.layer,
    reporterLayer((line) => reports.push(line)),
    Layer.succeed(Environment, ConfigProvider.fromUnknown({ HOME: home, SHELL: "/bin/bash" })),
  );

  return { spawner, layer };
};

/** A service that hands the box one launch, then answers each call as `refusing` says where it says, and takes it otherwise. */
const launchingService = (
  home: string,
  refusing: (request: RecordedRequest) => Response | undefined,
) => {
  let linesRead = 0;

  return recordingHttpClient((request) => {
    switch (`${request.method} ${request.pathname}`) {
      case `GET ${HOSTED_SERVICE_PATH.DEVICE_AGENT_LINES}`:
        linesRead += 1;

        if (linesRead === 1) {
          return jsonResponse({
            lines: [
              {
                id: LINE_ID,
                agentId: AGENT_ID,
                seq: 1,
                kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
                payload: {},
              },
            ],
          });
        }

        break;
      case `POST ${HOSTED_SERVICE_PATH.DEVICE_AGENT_LINE_CLAIM}`:
        return jsonResponse({
          line: {
            id: LINE_ID,
            agentId: AGENT_ID,
            seq: 1,
            kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
            payload: {
              checkoutPath: `${home}/.vespin/agents/${AGENT_ID}/repository`,
              repository: null,
              startBranch: null,
              firstSequence: 1,
            },
          },
          secrets: { env: { CLAUDE_CODE_OAUTH_TOKEN: RUNNER_TOKEN }, stdin: "{}\n" },
        });
    }

    return refusing(request) ?? jsonResponse({ done: true });
  });
};

describe("a host's daemon", () => {
  it.effect(
    "refused by every route with a 401 unmarked, register and beat included, says so once and keeps its runner and its record",
    () =>
      Effect.gen(function* () {
        const { home, stateRoot } = yield* box;
        const reports: string[] = [];
        const { spawner, layer } = world(home, reports);
        let refused = false;

        const http = launchingService(home, () =>
          refused ? jsonResponse(BARE_REFUSAL, HTTP.UNAUTHORIZED) : undefined,
        );

        yield* writeHostDevice(stateRoot, DEVICE);

        const daemon = yield* hostDaemon({
          stateRoot,
          pid: process.pid,
          device: DEVICE,
          version: VERSION,
          platform: platformOn(FRA_01, stateRoot),
        }).pipe(Effect.provide(Layer.merge(layer, http.layer)), Effect.forkScoped);

        yield* settled(() => spawner.spawned.some(isRunner));
        refused = true;
        yield* elapsed(Duration.minutes(3));

        const [runner] = spawner.spawned.filter(isRunner);
        expect(daemon.pollUnsafe()).toBeUndefined();
        expect(runner?.ended).toBe("running");
        expect(Option.getOrUndefined(yield* readHostDevice(stateRoot))?.refused).toBeUndefined();
        expect(reports.filter((line) => line.includes("refused this box's calls"))).toHaveLength(1);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );
});

describe("a host's connect with a code", () => {
  /** A service that starts a pairing and answers each poll with the next status given, the device's id and secret with an approve. */
  const pairingService = (statuses: HostPairingPollStatus[]) =>
    recordingHttpClient((request) => {
      if (request.pathname === HOSTED_SERVICE_PATH.HOST_PAIRING_START) {
        return jsonResponse({ pollSecret: POLL_SECRET, ...PAIRING_CODE });
      }

      const status = statuses.shift() ?? HOST_PAIRING_POLL_STATUS.PENDING;

      return jsonResponse(
        status === HOST_PAIRING_POLL_STATUS.APPROVED
          ? { status, deviceId: DEVICE_ID, deviceSecret: DEVICE_SECRET }
          : { status },
      );
    });

  /** Yields a few hundred times, so a connect the fake answered reads the answer and goes on to its next wait on the clock. */
  const drained = Effect.yieldNow.pipe(Effect.repeat({ times: 300 }));

  /** A Linux box's connect to the service given, each code it shows kept. */
  const connectOn = (stateRoot: string, http: RecordingHttpClient, shown: HostPairingCode[]) =>
    connectHostDevice({
      stateRoot,
      serviceOrigin: SERVICE,
      name: "fra-01",
      platform: LINUX_HOST.platform,
      arch: DEVICE_ARCH.X64,
      machine: FRA_01_MACHINE,
      version: VERSION,
      shown: (code) => Effect.sync(() => shown.push(code)),
    }).pipe(Effect.provide(http.layer));

  it.effect(
    "shows the code before it polls, polls at the interval it was given and slower once told to, writes its record readable by its user alone once approved, and pairs nothing once connected",
    () =>
      Effect.gen(function* () {
        const { stateRoot } = yield* box;
        const fileSystem = yield* FileSystem.FileSystem;

        const http = pairingService([
          HOST_PAIRING_POLL_STATUS.SLOW_DOWN,
          HOST_PAIRING_POLL_STATUS.PENDING,
          HOST_PAIRING_POLL_STATUS.APPROVED,
        ]);

        const shown: HostPairingCode[] = [];
        const polls = () => at(http.requests, "POST", HOSTED_SERVICE_PATH.HOST_PAIRING_POLL);

        const connecting = yield* Effect.forkScoped(connectOn(stateRoot, http, shown));
        yield* settled(() => shown.length === 1);
        expect(shown).toEqual([PAIRING_CODE]);
        expect(polls()).toHaveLength(0);
        yield* TestClock.adjust(Duration.seconds(5));
        yield* settled(() => polls().length === 1);
        yield* drained;
        // Note that a slow down adds five seconds to the wait before every poll after it.
        yield* TestClock.adjust(Duration.seconds(5));
        yield* drained;
        expect(polls()).toHaveLength(1);
        yield* TestClock.adjust(Duration.seconds(5));
        yield* settled(() => polls().length === 2);
        yield* drained;
        yield* TestClock.adjust(Duration.seconds(5));
        yield* drained;
        expect(polls()).toHaveLength(2);
        yield* TestClock.adjust(Duration.seconds(5));

        expect(yield* Fiber.join(connecting)).toEqual({
          outcome: HOST_CONNECT_OUTCOME.CONNECTED,
          deviceId: DEVICE_ID,
        });
        const [start] = at(http.requests, "POST", HOSTED_SERVICE_PATH.HOST_PAIRING_START);
        expect(start?.authorization).toBeUndefined();
        expect(JSON.parse(start?.body ?? "{}")).toEqual({
          name: "fra-01",
          platform: "linux",
          arch: "x64",
          ...FRA_01_MACHINE,
        });
        expect(new Set(polls().map((poll) => poll.authorization))).toEqual(
          new Set([`Bearer ${POLL_SECRET}`]),
        );
        expect(
          new Set(http.requests.map((request) => request.headers.get(HOST_WIRE.VERSION_HEADER))),
        ).toEqual(new Set([VERSION]));
        expect(Option.getOrUndefined(yield* readHostDevice(stateRoot))).toEqual({
          deviceId: DEVICE_ID,
          deviceSecret: DEVICE_SECRET,
          serviceOrigin: SERVICE,
        });
        expect(
          ((yield* fileSystem.stat(`${stateRoot}/device.json`)).mode & 0o777).toString(8),
        ).toBe("600");
        expect(((yield* fileSystem.stat(stateRoot)).mode & 0o777).toString(8)).toBe("700");

        const again = yield* connectOn(stateRoot, http, shown);
        expect(again).toEqual({
          outcome: HOST_CONNECT_OUTCOME.ALREADY_CONNECTED,
          serviceOrigin: SERVICE,
        });
        expect(http.requests).toHaveLength(4);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );
});
