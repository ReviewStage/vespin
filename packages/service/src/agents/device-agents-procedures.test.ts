import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent, latestTurnsOf } from "@repo/database/models/agent-store";
import { queueDeviceAgentLine } from "@repo/database/models/device-agent-store";
import { hostSandboxNamed, recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { lapsedTurnsOf } from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, openWorkspace, startTask } from "@repo/database/testing";
import { AGENT_MACHINE, DEVICE_LEASE } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_ARCH,
  DEVICE_CAPABILITY,
  DEVICE_LAUNCH_STEP,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  type DeviceSetup,
} from "@repo/features/device-agent-wire";
import { HOST_RELEASE } from "@repo/features/host-release";
import { HOST_WIRE } from "@repo/features/host-wire";
import { SANDBOX_VM_STATE, SANDBOX_VM_WANTED } from "@repo/features/sandbox-request-wire";
import { Clock, type Context, Duration, Effect, Layer, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOST_VERSION } from "../auth/device-secret.js";
import { TURN_ORIGIN, TURN_STATUS } from "../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_HOST_PAIRING_ACTION,
} from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { connectWorkspaceGitHub, githubReaching } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { deviceAgentsProcedures } from "./device-agents-procedures.js";
import { HostSeedBuilds } from "./host-workspace-seed.js";
import { hostsProcedures } from "./hosts-procedures.js";

const ORIGIN = "https://app.test";

const PATH = {
  DEVICES: "/api/device-agents/devices",
  PRESENCE: "/api/device-agents/presence",
  LINES: "/api/device-agents/lines",
  LINE_CLAIM: "/api/device-agents/lines/claim",
  LINE_STEP: "/api/device-agents/lines/step",
  ENROLL_OWN: "/api/device-agents/devices/enroll",
  LEAVE: "/api/device-agents/devices/leave",
  HOSTS: "/api/hosts",
  HOST_REMOVE: "/api/hosts/remove",
  PAIRING_START: "/api/device-agents/pairing",
  PAIRING_POLL: "/api/device-agents/pairing/poll",
  PAIRING: "/api/hosts/pairing",
  PAIRING_APPROVE: "/api/hosts/pairing/approve",
  PAIRING_DENY: "/api/hosts/pairing/deny",
  SANDBOX_REPORT: "/api/device-agents/sandbox-report",
  REQUESTS: "/api/device-agents/requests",
  SANDBOX_REQUESTS: "/api/device-agents/sandbox-requests",
} as const;

const BELOW_FLOOR = "0.10.0";

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(`1:${Buffer.alloc(32, 9).toString("base64")}`),
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

const ANALYTICS = recordingProductAnalytics();

const countedProperties = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

function request(
  bearer: string | undefined,
  path: string,
  init: {
    readonly body?: object;
    readonly deviceId?: string;
    readonly version?: string;
    readonly ip?: string;
    readonly post?: true;
  } = {},
): Request {
  const url = new URL(path, ORIGIN);

  if (init.deviceId !== undefined) url.searchParams.set("deviceId", init.deviceId);

  return new Request(url, {
    method: init.body === undefined && init.post === undefined ? "GET" : "POST",
    headers: {
      ...(bearer !== undefined && { authorization: `Bearer ${bearer}` }),
      ...(init.version !== undefined && { [HOST_WIRE.VERSION_HEADER]: init.version }),
      ...(init.ip !== undefined && { "x-real-ip": init.ip }),
      ...(init.body !== undefined && { "content-type": "application/json" }),
    },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });
}

const answerOf = (incoming: Request, extra: Layer.Layer<never> = Layer.empty) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, yield* HostedEnvironment),
      ANALYTICS.layer,
      extra,
    );

    const context = yield* Effect.context<SqlClient.SqlClient>().pipe(Effect.provide(services));

    const seams = {
      resolveUserId: (asked: Request) =>
        Effect.succeed(
          Option.fromNullishOr(
            asked.headers.get("authorization")?.match(/^Bearer (user-.+)$/u)?.[1],
          ),
        ),
    };

    const handle = hostedFetchAsClient({
      deviceAgents: deviceAgentsProcedures(seams),
      hosts: hostsProcedures(seams),
    });

    // SAFETY: the procedures yield the database, the clock, the environment, and the analytics alone, which is all a test provides of the web runtime's services.
    const response = yield* Effect.promise(() =>
      handle(incoming, context as Context.Context<WebServices>),
    );

    const text = yield* Effect.promise(() => response.text());

    return { status: response.status, body: text.length === 0 ? undefined : JSON.parse(text) };
  });

const statusOf = (incoming: Request) => Effect.map(answerOf(incoming), (answer) => answer.status);

const account = () =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

    return userId;
  });

function registered(deviceId: string) {
  return { deviceId, name: "Studio", ...DEVICE_LAYOUT };
}

function enrollOwn(bearer: string, deviceId: string, machineId?: string) {
  return request(bearer, PATH.ENROLL_OWN, {
    version: HOST_VERSION.FLOOR,
    body: {
      deviceId,
      name: "Studio",
      platform: DEVICE_PLATFORM.DARWIN,
      arch: DEVICE_ARCH.ARM64,
      ...(machineId === undefined ? undefined : { machineId }),
    },
  });
}

function macRegister(
  secret: string,
  deviceId: string,
  setup: { readonly setup?: DeviceSetup; readonly setupFailure?: string } = {},
) {
  return request(secret, PATH.DEVICES, {
    version: HOST_VERSION.FLOOR,
    body: { ...registered(deviceId), ...setup },
  });
}

function hostBeat(secret: string, deviceId: string, version: string = HOST_VERSION.FLOOR) {
  return request(secret, PATH.PRESENCE, { version, body: { deviceId } });
}

function publishedRelease() {
  assert.ok(HOST_RELEASE !== undefined, "a release is published");

  return HOST_RELEASE;
}

function startPairing(
  init: { readonly version?: string; readonly ip?: string; readonly name?: string } = {},
) {
  return request(undefined, PATH.PAIRING_START, {
    version: init.version ?? HOST_VERSION.FLOOR,
    ...(init.ip !== undefined && { ip: init.ip }),
    body: { name: init.name ?? "fra-01", platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
  });
}

function pollPairing(pollSecret: string) {
  return answerOf(
    request(pollSecret, PATH.PAIRING_POLL, { version: HOST_VERSION.FLOOR, post: true }),
  );
}

function byCode(bearer: string, path: string, code: string) {
  return answerOf(request(bearer, path, { body: { code } }));
}

const startedPairing = Effect.gen(function* () {
  const started = yield* answerOf(startPairing());
  assert.equal(started.status, HOSTED_HTTP_STATUS.OK);
  const { pollSecret, userCode }: { pollSecret: string; userCode: string } = started.body;

  return { pollSecret, userCode };
});

const pairedHost = (userId: string) =>
  Effect.gen(function* () {
    const { pollSecret, userCode } = yield* startedPairing;
    const approved = yield* byCode(userId, PATH.PAIRING_APPROVE, userCode);
    assert.equal(approved.status, HOSTED_HTTP_STATUS.OK);
    const handed = yield* pollPairing(pollSecret);
    const deviceId: string = handed.body.deviceId;
    const secret: string = handed.body.deviceSecret;

    const register = yield* statusOf(
      request(secret, PATH.DEVICES, {
        version: HOST_VERSION.FLOOR,
        body: {
          ...registered(deviceId),
          platform: DEVICE_PLATFORM.LINUX,
          home: "/var/lib/vespin-host",
        },
      }),
    );

    assert.equal(register, HOSTED_HTTP_STATUS.OK);

    return { deviceId, secret };
  });

const agentOn = (userId: string, deviceId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: null,
      machine: AGENT_MACHINE.DEVICE,
      deviceId,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    return Option.getOrThrow(started).agent;
  });

function unusedCode(last: string) {
  return `BBBB-BBB${last}`;
}

const SERVICES = Layer.mergeAll(getTestDB(), Layer.succeed(HostedEnvironment, ENVIRONMENT));

it.layer(SERVICES)("a local agent's Mac", (it) => {
  it.effect(
    "a member's own sign-in is refused as unauthenticated on the register, the beat, the follow reads and a claim, as is a bearer naming no one, while its Mac registers on its secret",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const deviceId = randomUUID();
        const secret: string = (yield* answerOf(enrollOwn(owner, deviceId))).body.deviceSecret;

        const unauthenticated = {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: "invalid-token" },
        };

        const answers = [
          yield* answerOf(request(owner, PATH.DEVICES, { body: registered(deviceId) })),
          yield* answerOf(request(owner, PATH.PRESENCE, { body: { deviceId } })),
          yield* answerOf(request(owner, PATH.LINES, { deviceId })),
          yield* answerOf(
            request(owner, PATH.LINE_CLAIM, { body: { deviceId, id: randomUUID() } }),
          ),
        ];

        const unknown = yield* answerOf(request("nobody", PATH.LINES, { deviceId }));

        assert.deepEqual(answers, [
          unauthenticated,
          unauthenticated,
          unauthenticated,
          unauthenticated,
        ]);
        assert.deepEqual(
          unknown,
          unauthenticated,
          "a bearer naming no one is unauthenticated, and says no host was removed",
        );
        assert.equal(yield* statusOf(macRegister(secret, deviceId)), HOSTED_HTTP_STATUS.OK);

        assert.equal((yield* answerOf(enrollOwn(owner, deviceId))).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(countedProperties(owner, SERVER_EVENT.HOST_INSTALL), [
          { kind: "this_mac" },
        ]);
      }),
  );

  it.effect(
    "a host's report reads the wanted state of its own member's VMs on it alone, and changes none",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const other = yield* account();
        const [mine, theirs] = [randomUUID(), randomUUID()];
        const secret: string = (yield* answerOf(enrollOwn(owner, mine))).body.deviceSecret;
        const theirSecret: string = (yield* answerOf(enrollOwn(other, theirs))).body.deviceSecret;
        yield* statusOf(macRegister(secret, mine));
        yield* statusOf(macRegister(theirSecret, theirs));
        const at = new Date("2026-12-07T12:00:00Z");

        const vmOf = (userId: string, deviceId: string, name: string, deleted = false) => ({
          name,
          userId,
          deviceId,
          organizationId: null,
          kind: HOST_SANDBOX_KIND.AGENT,
          tags: {},
          imageDigest: "sha256:fixture",
          arch: DEVICE_ARCH.ARM64,
          desiredState: deleted ? HOST_SANDBOX_STATE.DELETED : HOST_SANDBOX_STATE.CREATING,
          lastUsedAt: at,
          startedAt: at,
          session: null,
        });

        const creating = vmOf(owner, mine, `agent-a-${randomUUID()}`);
        const deleted = vmOf(owner, mine, `agent-b-${randomUUID()}`, true);
        const theirVm = vmOf(other, theirs, `agent-c-${randomUUID()}`);
        yield* Effect.forEach([creating, deleted, theirVm], recordHostSandbox);

        const vms = [creating, deleted, theirVm, vmOf(owner, mine, "agent-stray")].map(
          ({ name }) => ({ name, state: SANDBOX_VM_STATE.STOPPED }),
        );

        const report = (deviceId: string) =>
          answerOf(
            request(secret, PATH.SANDBOX_REPORT, {
              version: HOST_VERSION.FLOOR,
              body: { deviceId, vms },
            }),
          );

        expect(yield* report(mine)).toEqual({
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            wanted: [
              { name: creating.name, state: SANDBOX_VM_WANTED.RUNNING },
              { name: deleted.name, state: SANDBOX_VM_WANTED.DELETED },
            ],
          },
        });
        expect((yield* report(theirs)).status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
        expect(yield* hostSandboxNamed(deleted.name)).toEqual(Option.some(deleted));
        expect(yield* hostSandboxNamed(theirVm.name)).toEqual(Option.some(theirVm));
      }),
  );

  it.effect("a Mac's workspace seed is warmed when its host starts and when it wakes", () =>
    Effect.gen(function* () {
      const owner = yield* account();
      const organizationId = yield* openWorkspace(owner);
      const deviceId = randomUUID();
      const installation = { id: randomInt(100_000, 1_000_000_000), login: "Acme" };
      yield* connectWorkspaceGitHub(organizationId, {
        ...installation,
        repositories: [{ owner: "Acme", name: "Relay" }],
      });
      const secret: string = (yield* answerOf(enrollOwn(owner, deviceId))).body.deviceSecret;
      const asked: unknown[] = [];

      const services = Layer.merge(
        githubReaching([{ ...installation, repositories: [{ owner: "Acme", name: "Relay" }] }])
          .layer,
        Layer.succeed(HostSeedBuilds, {
          started: (key) => Effect.sync(() => void asked.push(key)),
        }),
      );

      const start = (setup?: DeviceSetup) =>
        answerOf(
          request(secret, PATH.DEVICES, {
            version: HOST_VERSION.FLOOR,
            body: {
              ...registered(deviceId),
              capabilities: [DEVICE_CAPABILITY.VM_SEEDS],
              ...(setup === undefined ? undefined : { setup }),
            },
          }),
          services,
        );

      const key = { userId: owner, deviceId, organizationId };

      yield* start(DEVICE_SETUP.PREPARING);
      expect(asked).toEqual([]);
      yield* start();
      expect(asked).toEqual([key]);
      yield* answerOf(hostBeat(secret, deviceId), services);
      expect(asked).toEqual([key]);
      yield* TestClock.adjust(DEVICE_LEASE.MS + 1);
      yield* answerOf(hostBeat(secret, deviceId), services);
      expect(asked).toEqual([key, key]);
      yield* TestClock.adjust(DEVICE_LEASE.MS + 1);
      yield* start();
      expect(asked).toEqual([key, key, key]);
      yield* TestClock.adjust(DEVICE_LEASE.MS + 1);
      yield* start(DEVICE_SETUP.PREPARING);
      yield* TestClock.adjust(DEVICE_LEASE.MS + 1);
      yield* answerOf(hostBeat(secret, deviceId), services);
      expect(asked).toEqual([key, key, key]);
    }),
  );

  it.effect(
    "a host calls on its own secret for itself alone, and is listed under its own member alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const other = yield* account();
        const host = yield* pairedHost(owner);
        const otherHost = yield* pairedHost(other);

        const ownBeat = yield* answerOf(
          hostBeat(host.secret, host.deviceId, publishedRelease().VERSION),
        );

        const otherDeviceBeat = yield* statusOf(hostBeat(host.secret, otherHost.deviceId));

        const followedByOther = yield* statusOf(
          request(otherHost.secret, PATH.LINES, {
            deviceId: host.deviceId,
            version: HOST_VERSION.FLOOR,
          }),
        );

        const ownerList = yield* answerOf(request(owner, PATH.HOSTS));
        const otherList = yield* answerOf(request(other, PATH.HOSTS));

        assert.deepEqual(ownBeat, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { done: true, openLaunches: [] },
        });
        assert.deepEqual(
          [otherDeviceBeat, followedByOther],
          [HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_HTTP_STATUS.NOT_FOUND],
        );
        assert.deepEqual(
          ownerList.body.hosts.map((each: { readonly id: string }) => each.id),
          [host.deviceId],
        );
        assert.equal(ownerList.body.installScriptUrl, `${ORIGIN}/install.sh`);
        assert.deepEqual(
          otherList.body.hosts.map((each: { readonly id: string }) => each.id),
          [otherHost.deviceId],
        );
      }),
  );

  it.effect(
    "a host below the floor is told the release and settles what it ran, while it stays away, hears of no line, and claims none",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const host = yield* pairedHost(owner);
        const agent = yield* agentOn(owner, host.deviceId);

        const launch = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner, {
            agentId: agent.id,
            kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
            payload: {},
          }),
        );

        const seenAt = Effect.map(
          answerOf(request(owner, PATH.HOSTS)),
          (listed): number => listed.body.hosts[0].seenAt,
        );

        const claimed = request(host.secret, PATH.LINE_CLAIM, {
          version: HOST_VERSION.FLOOR,
          body: { deviceId: host.deviceId, id: launch.id },
        });

        expect(yield* statusOf(claimed)).toBe(HOSTED_HTTP_STATUS.OK);

        const waiting = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner, {
            agentId: agent.id,
            kind: DEVICE_AGENT_LINE_KIND.MESSAGE,
            payload: {},
          }),
        );

        const seenBefore = yield* seenAt;
        yield* TestClock.adjust(DEVICE_LEASE.MS + 1);

        const { deviceId } = host;
        const release = publishedRelease();

        const post = (
          path: string,
          body: { readonly deviceId: string; readonly id?: string; readonly vms?: readonly [] },
        ) => answerOf(request(host.secret, path, { version: BELOW_FLOOR, body }));

        const told = {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            done: true,
            openLaunches: [launch.id],
            release: { version: release.VERSION, sha256: release.SHA256 },
          },
        };

        expect((yield* post(PATH.DEVICES, registered(deviceId))).status).toBe(
          HOSTED_HTTP_STATUS.OK,
        );
        expect(yield* post(PATH.PRESENCE, { deviceId })).toEqual(told);

        for (const [path, nothing] of [
          [PATH.LINES, { lines: [] }],
          [PATH.REQUESTS, { requests: [] }],
          [PATH.SANDBOX_REQUESTS, { requests: [] }],
        ] as const) {
          const askedAt = yield* Clock.currentTimeMillis;

          const answer = yield* Effect.raceFirst(
            answerOf(request(host.secret, path, { deviceId, version: BELOW_FLOOR })),
            Effect.forever(
              Effect.andThen(
                TestClock.adjust("1 second"),
                Effect.promise(() => new Promise((resolve) => setImmediate(resolve))),
              ),
            ),
          );

          expect(answer).toEqual({ status: HOSTED_HTTP_STATUS.OK, body: nothing });
          expect((yield* Clock.currentTimeMillis) - askedAt).toBeGreaterThanOrEqual(20_000);
        }

        expect((yield* post(PATH.LINE_CLAIM, { deviceId, id: waiting.id })).status).toBe(
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
        );
        expect((yield* post(PATH.SANDBOX_REPORT, { deviceId, vms: [] })).status).toBe(
          HOSTED_HTTP_STATUS.OK,
        );
        expect((yield* post(PATH.LINES, { deviceId, id: launch.id })).status).toBe(
          HOSTED_HTTP_STATUS.OK,
        );
        expect(yield* post(PATH.PRESENCE, { deviceId })).toEqual({
          ...told,
          body: { ...told.body, openLaunches: [] },
        });
        expect(yield* seenAt).toBe(seenBefore);
      }),
  );

  it.effect("a removed host's secret is refused at once, and no other account removes it", () =>
    Effect.gen(function* () {
      const owner = yield* account();
      const host = yield* pairedHost(owner);
      const other = yield* account();

      const removedByOther = yield* statusOf(
        request(other, PATH.HOST_REMOVE, { body: { id: host.deviceId } }),
      );

      const removed = yield* statusOf(
        request(owner, PATH.HOST_REMOVE, { body: { id: host.deviceId } }),
      );

      const beat = yield* answerOf(hostBeat(host.secret, host.deviceId));
      const listed = yield* answerOf(request(owner, PATH.HOSTS));

      assert.equal(removedByOther, HOSTED_HTTP_STATUS.NOT_FOUND);
      assert.equal(removed, HOSTED_HTTP_STATUS.OK);
      assert.deepEqual(beat, {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: "invalid-token", hostRemoved: true },
      });
      assert.deepEqual(listed.body.hosts, []);
      assert.deepEqual(countedProperties(owner, SERVER_EVENT.HOST_PAIRING_CHANGE), [
        { action: SERVER_HOST_PAIRING_ACTION.APPROVE },
        { action: SERVER_HOST_PAIRING_ACTION.REMOVE },
      ]);
      assert.deepEqual(countedProperties(other, SERVER_EVENT.HOST_PAIRING_CHANGE), []);
    }),
  );

  it.effect(
    "a desktop enrolls its own Mac on its sign-in, created where Vespin never saw it, which then calls on its secret, is listed as a Mac with its user and why its setup failed, and is removed as any machine; no other account enrolls it",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const other = yield* account();
        const deviceId = randomUUID();

        const unnamed = yield* statusOf(
          request(owner, PATH.ENROLL_OWN, { version: HOST_VERSION.FLOOR, body: { deviceId } }),
        );

        const enrolled = yield* answerOf(enrollOwn(owner, deviceId));
        const byOther = yield* statusOf(enrollOwn(other, deviceId));
        const secret: string = enrolled.body.deviceSecret;

        const register = yield* statusOf(
          macRegister(secret, deviceId, {
            setup: DEVICE_SETUP.FAILED,
            setupFailure: "Claude Code could not be installed",
          }),
        );

        const listed = yield* answerOf(request(owner, PATH.HOSTS));

        const removed = yield* statusOf(
          request(owner, PATH.HOST_REMOVE, { body: { id: deviceId } }),
        );

        const beatAfterRemove = yield* statusOf(hostBeat(secret, deviceId));

        assert.equal(
          unnamed,
          HOSTED_HTTP_STATUS.NOT_FOUND,
          "an enroll naming no machine creates none",
        );
        assert.equal(enrolled.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(byOther, HOSTED_HTTP_STATUS.NOT_FOUND, "another account's id is never taken");
        assert.ok(secret.startsWith(HOST_WIRE.DEVICE_SECRET_PREFIX));
        assert.equal(register, HOSTED_HTTP_STATUS.OK, "the Mac registers on its new secret");
        assert.deepEqual(
          listed.body.hosts.map(
            (each: {
              readonly id: string;
              readonly name: string;
              readonly platform: string;
              readonly setup: string;
              readonly setupFailure: string;
            }) => [each.id, each.name, each.platform, each.setup, each.setupFailure],
          ),
          [
            [
              deviceId,
              "Studio",
              DEVICE_PLATFORM.DARWIN,
              DEVICE_SETUP.FAILED,
              "Claude Code could not be installed",
            ],
          ],
        );
        assert.equal(removed, HOSTED_HTTP_STATUS.OK);
        assert.equal(beatAfterRemove, HOSTED_HTTP_STATUS.UNAUTHORIZED, "Remove refuses its secret");
      }),
  );

  it.effect(
    "an account that named ten codes no pending pairing has is held, a pending code's read included, until its window ends fifteen minutes on, while another account is not",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const other = yield* account();
        const { userCode } = yield* startedPairing;
        const firstGuessAt = yield* Clock.currentTimeMillis;

        const misses = [];

        for (const last of "BCDFGHJKLM") {
          misses.push(
            yield* statusOf(request(owner, PATH.PAIRING, { body: { code: unusedCode(last) } })),
          );
        }

        const held = yield* byCode(owner, PATH.PAIRING, userCode);

        const othersRead = yield* statusOf(
          request(other, PATH.PAIRING, { body: { code: userCode } }),
        );

        yield* TestClock.adjust("15 minutes");
        const fresh = yield* startedPairing;

        const after = yield* statusOf(
          request(owner, PATH.PAIRING, { body: { code: fresh.userCode } }),
        );

        assert.deepEqual(
          misses,
          Array.from({ length: 10 }, () => HOSTED_HTTP_STATUS.NOT_FOUND),
        );
        assert.deepEqual(held, {
          status: HOSTED_HTTP_STATUS.TOO_MANY_REQUESTS,
          body: { error: "host-pairing-held", heldUntil: firstGuessAt + 15 * 60 * 1_000 },
        });
        assert.equal(othersRead, HOSTED_HTTP_STATUS.OK);
        assert.equal(after, HOSTED_HTTP_STATUS.OK);
      }),
  );

  it.effect(
    "a Mac still making an agent's worktree past a pickup keeps its queued turn awaited, through the worktree's bound and a pickup after it, and a repeated report renews nothing",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const host = yield* pairedHost(owner);
        const agent = yield* agentOn(owner, host.deviceId);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const target = { userId: owner, conversationId: agent.conversationId };
        const queuedAt = yield* Clock.currentTimeMillis;
        yield* writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" });

        const line = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner, {
            agentId: agent.id,
            kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
            payload: {},
          }),
        );

        const onHost = (path: string, body: Readonly<Record<string, string>>) =>
          statusOf(request(host.secret, path, { version: HOST_VERSION.FLOOR, body }));

        const claimed = yield* onHost(PATH.LINE_CLAIM, { deviceId: host.deviceId, id: line.id });
        yield* TestClock.adjust(Duration.minutes(5));

        const fetching = {
          deviceId: host.deviceId,
          id: line.id,
          step: DEVICE_LAUNCH_STEP.FETCHING,
        };

        const stepped = yield* onHost(PATH.LINE_STEP, fetching);
        yield* TestClock.adjust(Duration.minutes(15));
        const repeated = yield* onHost(PATH.LINE_STEP, fetching);

        const lapsedAt = (minutes: number) =>
          Effect.map(
            lapsedTurnsOf(
              agent.conversationId,
              new Date(queuedAt + Duration.toMillis(Duration.minutes(minutes))),
            ),
            (turns) => turns.length,
          );

        assert.equal(claimed, HOSTED_HTTP_STATUS.OK);
        assert.equal(stepped, HOSTED_HTTP_STATUS.OK);
        assert.equal(repeated, HOSTED_HTTP_STATUS.OK);
        assert.equal(yield* lapsedAt(11), 0);
        assert.equal(yield* lapsedAt(39), 0);
        assert.equal(yield* lapsedAt(41), 1);
      }),
  );

  it.effect(
    "a turn queued for a relaunch stays queued when the runner stopped to make way for it ends",
    () =>
      Effect.gen(function* () {
        const owner = yield* account();
        const host = yield* pairedHost(owner);
        const agent = yield* agentOn(owner, host.deviceId);

        const launch = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner, {
            agentId: agent.id,
            kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
            payload: {},
          }),
        );

        const onHost = (path: string, body: Readonly<Record<string, string | number>>) =>
          statusOf(
            request(host.secret, path, {
              version: HOST_VERSION.FLOOR,
              body: { deviceId: host.deviceId, id: launch.id, ...body },
            }),
          );

        expect(yield* onHost(PATH.LINE_CLAIM, {})).toBe(HOSTED_HTTP_STATUS.OK);

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const target = { userId: owner, conversationId: agent.conversationId };
        yield* writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" });
        yield* queueDeviceAgentLine(owner, {
          agentId: agent.id,
          kind: DEVICE_AGENT_LINE_KIND.STOP,
          payload: {},
        });

        expect(yield* onHost(PATH.LINES, { exitCode: 1 })).toBe(HOSTED_HTTP_STATUS.OK);

        const turn = (yield* latestTurnsOf(owner, [agent.conversationId])).get(
          agent.conversationId,
        );

        expect(turn).toMatchObject({ status: TURN_STATUS.QUEUED, failure: null });
      }),
  );
});
