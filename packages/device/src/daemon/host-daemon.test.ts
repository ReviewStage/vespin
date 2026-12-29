import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { DEVICE_BEAT } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_ARCH,
  DEVICE_VMS_UNAVAILABLE,
} from "@repo/features/device-agent-wire";
import {
  HOST_PAIRING_POLL_STATUS,
  HOST_WIRE,
  type HostPairingStartAnswer,
} from "@repo/features/host-wire";
import { readHostDevice, writeHostDevice } from "@repo/host/host-device-record";
import { Environment, reporterLayer } from "@repo/host/seams";
import { sendLineToSentry } from "@repo/host/sentry-line";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  jsonResponse,
  type RecordedRequest,
  type RecordingHttpClient,
  recordingHttpClient,
} from "@repo/wire/testing";
import { ConfigProvider, Duration, Effect, Fiber, Layer, Option, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { fakeClis } from "../testing/fake-clis.js";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import {
  ENV_KEPT_DECIDER,
  SMOLVM_MACHINES,
  type SmolvmAsked,
  smolvmAnswering,
} from "../testing/smolvm-answering.js";
import { HOST_DAEMON_END, hostDaemon } from "./host-daemon.js";
import { type HostOs, LINUX_HOST } from "./host-os.js";
import { connectHostDevice, HOST_CONNECT_OUTCOME, type HostPairingCode } from "./host-pairing.js";
import { hostPlatform } from "./host-platform.js";
import { smolvmPlaces } from "./smolvm-serve.js";

const SERVICE = "https://app.test";
const VERSION = "0.1.0";
const DEVICE_ID = "6bbcb1b9-6706-4c97-9197-374756ceee07";
const AGENT_ID = "0b6f9a4e-1c1d-4d2e-9f3a-5b7c8d9e0f12";
const LINE_ID = "d1c2b3a4-0000-4000-8000-000000000001";
const DEVICE_SECRET = `lkd_${"a".repeat(43)}`;
const POLL_SECRET = `lkp_${"c".repeat(43)}`;

const PAIRING_CODE: Omit<HostPairingStartAnswer, "pollSecret"> = {
  userCode: "BCDF-GHJK",
  url: `${SERVICE}/connect/BCDF-GHJK`,
  expiresInMs: 600_000,
  intervalMs: 5_000,
};

type HostPairingPollStatus =
  (typeof HOST_PAIRING_POLL_STATUS)[keyof typeof HOST_PAIRING_POLL_STATUS];

const RUNNER_TOKEN = "sk-ant-oat01-fixture-not-a-real-token";

const NODE = "/opt/vespin-host/node/bin/node";

const RUNNER_BUNDLE = "/opt/vespin-host/lib/agent-runner.mjs";

const HTTP = {
  OK: 200,
  UNAUTHORIZED: 401,
  UPGRADE_REQUIRED: 426,
  SERVER_ERROR: 500,
} as const;

const BARE_REFUSAL = { error: "invalid-token" } as const;

const HOST_REMOVED = { ...BARE_REFUSAL, hostRemoved: true } as const;

const DEVICE = {
  deviceId: DEVICE_ID,
  deviceSecret: DEVICE_SECRET,
  serviceOrigin: SERVICE,
} as const;

const ROTATED = { ...DEVICE, deviceSecret: `lkd_${"b".repeat(43)}` } as const;

const FRA_01_MACHINE = { machineId: "e".repeat(64) } as const;

const FRA_01: HostOs = {
  ...LINUX_HOST,
  deviceName: Effect.succeed("fra-01"),
  machine: Effect.succeed(FRA_01_MACHINE),
};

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

const at = (requests: readonly RecordedRequest[], method: string, path: string) =>
  requests.filter((request) => request.method === method && request.pathname === path);

const settled = (done: () => boolean) =>
  Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
    Effect.repeat({ until: done }),
    Effect.asVoid,
  );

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

const box = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped("host-daemon-");

  return { home: `${root}/home`, stateRoot: `${root}/state` };
});

const isRunner = (each: { readonly program: string; readonly args: readonly string[] }) =>
  each.program === NODE && each.args.includes(RUNNER_BUNDLE);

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
          platform: yield* Effect.provide(platformOn(FRA_01, stateRoot), layer),
          vms: Effect.succeed({
            unavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
            serve: Stream.empty,
          }),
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

  it.effect(
    "removed while it follows its agents, ends on the first route that says so and raises nothing in Sentry",
    () =>
      Effect.gen(function* () {
        const { home, stateRoot } = yield* box;
        const reports: string[] = [];
        const { spawner, layer } = world(home, reports);
        let removed = false;

        const http = launchingService(home, (request) =>
          removed &&
          request.pathname !== HOSTED_SERVICE_PATH.DEVICE_AGENT_DEVICES &&
          request.pathname !== HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE
            ? jsonResponse(HOST_REMOVED, HTTP.UNAUTHORIZED)
            : undefined,
        );

        yield* writeHostDevice(stateRoot, DEVICE);

        const daemon = yield* hostDaemon({
          stateRoot,
          pid: process.pid,
          device: DEVICE,
          version: VERSION,
          platform: yield* Effect.provide(platformOn(FRA_01, stateRoot), layer),
          vms: Effect.succeed({
            unavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
            serve: Stream.empty,
          }),
        }).pipe(Effect.provide(Layer.merge(layer, http.layer)), Effect.forkScoped);

        yield* settled(() => spawner.spawned.some(isRunner));
        removed = true;
        yield* elapsed(Duration.minutes(1));

        expect(yield* Fiber.join(daemon)).toBe(HOST_DAEMON_END.REMOVED);

        const raised: string[] = [];

        const sentry = {
          captureMessage: (line: string) => {
            raised.push(line);

            return "event";
          },
          logger: { info: () => undefined, warn: () => undefined },
        };

        for (const line of reports) sendLineToSentry(sentry, line);

        expect(raised).toEqual([]);
        expect(reports.filter((line) => line.includes("was removed"))).toHaveLength(1);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect.each([
    {
      case: "deletes every VM its own smolvm holds before it marks its record refused",
      kept: DEVICE,
      deleted: [
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-a` },
        { method: "DELETE", url: `${SMOLVM_MACHINES}/agent-b` },
      ],
      refused: true,
    },
    {
      case: "deletes no VM when its record was enrolled again under a new secret",
      kept: ROTATED,
      deleted: [],
      refused: undefined,
    },
  ])("refused as removed, $case", ({ kept, deleted, refused }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { home, stateRoot } = yield* box;
      const reports: string[] = [];
      const { layer } = world(home, reports);
      const places = smolvmPlaces(stateRoot);
      yield* fileSystem.makeDirectory(places.socketFolder, { recursive: true });
      const asked: SmolvmAsked[] = [];

      yield* smolvmAnswering(places.socket, asked);

      const http = recordingHttpClient((request) =>
        request.method === "POST" &&
        (request.pathname === HOSTED_SERVICE_PATH.DEVICE_AGENT_DEVICES ||
          request.pathname === HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE)
          ? jsonResponse(HOST_REMOVED, HTTP.UNAUTHORIZED)
          : jsonResponse({ done: true }),
      );

      yield* writeHostDevice(stateRoot, kept);

      const daemon = yield* hostDaemon({
        stateRoot,
        pid: process.pid,
        device: DEVICE,
        version: VERSION,
        platform: yield* Effect.provide(platformOn(FRA_01, stateRoot), layer),
        vms: Effect.succeed({
          socket: places.socket,
          decider: ENV_KEPT_DECIDER,
          seeds: places.cacheDisks,
          images: places.images,
          serve: Stream.empty,
        }),
      }).pipe(Effect.provide(Layer.merge(layer, http.layer)), Effect.forkScoped);

      yield* elapsed(Duration.minutes(1));

      expect(yield* Fiber.join(daemon)).toBe(HOST_DAEMON_END.REMOVED);
      expect(asked.filter((each) => each.method === "DELETE")).toEqual(deleted);
      expect(Option.getOrUndefined(yield* readHostDevice(stateRoot))?.refused).toBe(refused);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );
});

describe("a host's pre-warm of its agent image", () => {
  const IMAGE = `sha256:${"ab".repeat(32)}`;

  const imageReads = (image: () => string | undefined) =>
    Effect.gen(function* () {
      const { home, stateRoot } = yield* box;
      const { layer } = world(home, []);
      const places = smolvmPlaces(stateRoot);

      const http = recordingHttpClient(({ pathname }) => {
        if (pathname === "/token") return jsonResponse({ token: "anonymous" });

        if (pathname.startsWith("/v2/")) return new Response(new ReadableStream());

        if (pathname !== HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE) {
          return jsonResponse({ done: true });
        }

        const named = image();

        return jsonResponse({
          done: true,
          openLaunches: [],
          ...(named === undefined ? undefined : { image: named }),
        });
      });

      yield* writeHostDevice(stateRoot, DEVICE);
      yield* hostDaemon({
        stateRoot,
        pid: process.pid,
        device: DEVICE,
        version: VERSION,
        platform: yield* Effect.provide(platformOn(FRA_01, stateRoot), layer),
        vms: Effect.succeed({
          socket: places.socket,
          decider: ENV_KEPT_DECIDER,
          seeds: places.cacheDisks,
          images: places.images,
          serve: Stream.empty,
        }),
      }).pipe(Effect.provide(Layer.merge(layer, http.layer)), Effect.forkScoped);

      const beats = () =>
        at(http.requests, "POST", HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE).length;

      const beaten = Effect.gen(function* () {
        const before = beats();
        yield* elapsed(Duration.minutes(1));
        yield* settled(() => beats() > before);
      });

      const reads = () =>
        http.requests
          .map(({ pathname }) => pathname)
          .filter((pathname) => pathname.startsWith("/v2/"));

      return { beaten, reads };
    });

  const MANIFEST_READ = `/v2/reviewstage/agent-image/manifests/${IMAGE}`;

  it.effect("starts once its first beat names the image, and only once over later beats", () =>
    Effect.gen(function* () {
      const { beaten, reads } = yield* imageReads(() => IMAGE);

      yield* beaten;
      yield* settled(() => reads().length > 0);
      yield* beaten;
      expect(reads()).toEqual([MANIFEST_READ]);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("reads nothing while its agents are switched off, and starts once switched on", () =>
    Effect.gen(function* () {
      let named: string | undefined;
      const { beaten, reads } = yield* imageReads(() => named);

      yield* beaten;
      expect(reads()).toEqual([]);
      named = IMAGE;
      yield* beaten;
      yield* settled(() => reads().length > 0);
      expect(reads()).toEqual([MANIFEST_READ]);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );
});

describe("a host's connect with a code", () => {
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

  const drained = Effect.yieldNow.pipe(Effect.repeat({ times: 300 }));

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

  it.effect(
    "pairs nothing and names the service it is kept for when asked to connect to another",
    () =>
      Effect.gen(function* () {
        const { stateRoot } = yield* box;
        const elsewhere = { ...DEVICE, serviceOrigin: "https://elsewhere.test" };
        yield* writeHostDevice(stateRoot, elsewhere);
        const http = pairingService([]);

        expect(yield* connectOn(stateRoot, http, [])).toEqual({
          outcome: HOST_CONNECT_OUTCOME.CONNECTED_ELSEWHERE,
          serviceOrigin: "https://elsewhere.test",
        });
        expect(http.requests).toHaveLength(0);
        expect(Option.getOrUndefined(yield* readHostDevice(stateRoot))).toEqual(elsewhere);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("counts a record kept for the same service, spelled otherwise, as connected", () =>
    Effect.gen(function* () {
      const { stateRoot } = yield* box;
      yield* writeHostDevice(stateRoot, { ...DEVICE, serviceOrigin: "https://APP.test:443/" });
      const http = pairingService([]);

      expect((yield* connectOn(stateRoot, http, [])).outcome).toBe(
        HOST_CONNECT_OUTCOME.ALREADY_CONNECTED,
      );
      expect(http.requests).toHaveLength(0);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("pairs afresh over a record it cannot read", () =>
    Effect.gen(function* () {
      const { stateRoot } = yield* box;
      const fileSystem = yield* FileSystem.FileSystem;
      yield* fileSystem.makeDirectory(stateRoot, { recursive: true });
      yield* fileSystem.writeFileString(`${stateRoot}/device.json`, "{not json");
      const http = pairingService([HOST_PAIRING_POLL_STATUS.APPROVED]);
      const shown: HostPairingCode[] = [];

      const connecting = yield* Effect.forkScoped(connectOn(stateRoot, http, shown));
      yield* settled(() => shown.length === 1);
      yield* TestClock.adjust(Duration.seconds(5));

      expect(yield* Fiber.join(connecting)).toEqual({
        outcome: HOST_CONNECT_OUTCOME.CONNECTED,
        deviceId: DEVICE_ID,
      });
      expect(Option.getOrUndefined(yield* readHostDevice(stateRoot))?.deviceId).toBe(DEVICE_ID);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
  );
});
