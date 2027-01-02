import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import {
  claimIdleHostSandbox,
  hostSandboxNamed,
  markHostSandboxWanted,
} from "@repo/database/models/host-sandboxes";
import {
  recordHostWorkspaceSeedImage,
  recordHostWorkspaceSeedLost,
  recordHostWorkspaceSeedPublished,
} from "@repo/database/models/host-workspace-seeds";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { sandboxRequestsWaiting } from "@repo/database/models/sandbox-request-store";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import {
  deviceDb,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "@repo/database/testing";
import { AGENT_FAILURE, AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY, DEVICE_VMS_UNAVAILABLE } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  SANDBOX_FAILURE_CODE,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
} from "@repo/features/sandbox-request-wire";
import {
  SANDBOX_CAPABILITY,
  Sandbox,
  type SandboxError,
  type SandboxGetOrCreate,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
  SandboxUnsupported,
} from "@repo/sandbox";
import { memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq, sql } from "drizzle-orm";
import {
  Brand,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Logger,
  Option,
  Redacted,
  Ref,
  Result,
  Tracer,
} from "effect";
import { TestClock } from "effect/testing";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { HostedEnvironment } from "../../environment.js";
import {
  answeredUntilDone,
  DEVICE_POLL,
  fakeMac,
  macAnswered,
  macSeenNow,
  requestOf,
} from "../../testing/host-mac-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { agentRunnerLease } from "../coder-host/runner-lease.js";
import { agentFailureOf } from "../coder-host/status.js";
import { removeAccountHost } from "../hosts-procedures.js";
import { copyCredentialsWritten } from "../repository-copies.js";
import type { MachineName, MachineRunning } from "./agent-machine.js";
import { HOST_SANDBOX_IDLE, type HostSandboxService, hostSandboxOf } from "./host-sandbox.js";
import { sandboxMachine } from "./sandbox-machine.js";

const KEYS = Redacted.make(`1:${randomBytes(32).toString("base64")}`);

const RING = Result.getOrThrow(parseKeyRing(KEYS));

const DIGEST = `sha256:${"ab".repeat(32)}`;

const READY_DIGEST = `sha256:${"cd".repeat(32)}`;

const PINNED_IMAGE = `ghcr.io/stageinc/agent-image@${DIGEST}`;

const PLACEHOLDER_IMAGE = `ghcr.io/stageinc/agent-image@sha256:${"0".repeat(64)}`;

const SECRET = "fixture-secret-7c41e9";

const GITHUB_TOKEN = "ghs_fixtureInstallationToken7c41e9";

const CLONE_TOKEN = "ghs_fixtureCloneToken41e97c0d2b";

const idleChecked = (api: SandboxService, name: string) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    DUE_CHECK_HANDLERS[DUE_CHECK_KIND.HOST_VM_IDLE].handle(name, now),
  ).pipe(
    Effect.provideService(SandboxRegistry, sandboxRegistryOver(api)),
    Effect.provide(noNetwork),
  );

const vmStands = (name: string) =>
  Effect.map(
    hostSandboxNamed(name),
    Option.exists((row) => row.desiredState !== HOST_SANDBOX_STATE.DELETED),
  );

const openHostAgent = (onHost: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const host = yield* openHost(userId);
    const agentId = yield* openAgentOnOwnTask(userId, host.organizationId);

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.deviceId,
          sandboxProvider: onHost ? SANDBOX_PROVIDER.HOST : null,
        })
        .where(eq(agentTable.id, agentId)),
    );

    const mac = fakeMac();
    const context = yield* Effect.context<DatabaseServices>();
    const image = Effect.succeed(PINNED_IMAGE);
    const api = hostSandboxOf({ context, keys: KEYS, image });
    const unsealed: SandboxService = hostSandboxOf({ context, keys: undefined, image });

    const pinnedTo = (pinned: string): SandboxService =>
      hostSandboxOf({ context, keys: KEYS, image: Effect.succeed(pinned) });

    const name = `agent-sandbox-${randomUUID()}`;

    const ask: Parameters<HostSandboxService["create"]>[0] & { readonly id: string } = {
      id: name,
      label: name,
      provider: SANDBOX_PROVIDER.HOST,
      from: { blank: true },
      tags: { sessionId: randomUUID(), agentId, organizationId: host.organizationId },
      env: {},
    };

    const answering = macAnswered(RING, userId, host.deviceId, mac);

    return { ...host, agentId, mac, api, unsealed, pinnedTo, ask, answering };
  });

const renamed = <Ask extends { readonly id: string; readonly label: string }>(
  ask: Ask,
  name: string,
): Ask => ({ ...ask, id: name, label: name });

const openedOn = (api: SandboxService, ask: SandboxGetOrCreate) =>
  Effect.map(api.getOrCreate(ask), ({ sandbox }) => sandbox);

it.layer(getTestDB())("a host sandbox", (it) => {
  it.effect(
    "makes a host agent's VM on its own Mac from the pinned digest, with the create's own env and its secrets only sealed",
    () =>
      Effect.gen(function* () {
        const host = yield* openHostAgent(true);
        const { api, mac, answering, userId, deviceId } = host;
        const ask = { ...host.ask, env: { NO_COLOR: "1" } };

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);

        yield* answeredUntilDone(
          api.run(opened, { command: "true", args: [], env: { WORKSPACE_VARIABLE: "set" } }),
          answering,
        );

        yield* answeredUntilDone(
          api.start(opened, {
            command: "node",
            args: ["runner.mjs"],
            env: { MODEL_KEY: SECRET },
            user: "agent",
          }),
          answering,
        );

        const create = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.CREATE);
        const started = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.START_COMMAND);
        const row = yield* hostSandboxNamed(ask.label);

        assert.equal(create?.args["image"], DIGEST);
        assert.equal(create?.args["user"], "agent");
        assert.deepEqual(create?.args["env"], { NO_COLOR: "1" });
        const ran = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.RUN);
        assert.deepEqual(ran?.args["env"], { HOME: "/home/agent", WORKSPACE_VARIABLE: "set" });
        assert.deepEqual(started?.args["env"], { HOME: "/home/agent", MODEL_KEY: SECRET });
        assert.ok(mac.seen.every((each) => !each.sealed.includes(SECRET)));
        assert.deepEqual(
          Option.map(row, (each) => [each.userId, each.deviceId]),
          Option.some([userId, deviceId]),
        );
      }),
  );

  it.effect("makes a VM from its Mac's workspace seed only on a Mac that takes seeds", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId } = yield* openHostAgent(true);
      const seeded = { ...ask, drive: { fork: { base: "ws-acme-g3.qcow2" }, at: "/workspace" } };

      const seedsOf = () =>
        mac.seen.flatMap((each) => {
          const request = requestOf(each);

          return request.kind === SANDBOX_REQUEST_KIND.CREATE ? [request.args.seed] : [];
        });

      yield* answeredUntilDone(api.create(seeded), answering);
      yield* Database.use((db) =>
        db
          .update(device)
          .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS, DEVICE_CAPABILITY.VM_SEEDS] })
          .where(eq(device.id, deviceId)),
      );
      yield* answeredUntilDone(
        api.create({ ...seeded, label: `agent-sandbox-${randomUUID()}` }),
        answering,
      );

      assert.deepEqual(seedsOf(), [
        undefined,
        { base: "ws-acme-g3.qcow2", mountPath: "/workspace" },
      ]);
    }),
  );

  it.effect(
    "makes a VM from the image its Mac's ready seed was opened on, else the pinned one",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering, ...host } = yield* openHostAgent(true);

        const key = {
          userId: host.userId,
          deviceId: host.deviceId,
          organizationId: host.organizationId,
        };

        const imageOfNext = Effect.gen(function* () {
          yield* answeredUntilDone(
            api.create({ ...ask, label: `agent-sandbox-${randomUUID()}` }),
            answering,
          );

          return mac.seen.findLast((each) => each.kind === SANDBOX_REQUEST_KIND.CREATE)?.args[
            "image"
          ];
        });

        yield* Database.use((db) =>
          db
            .update(device)
            .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS, DEVICE_CAPABILITY.VM_SEEDS] })
            .where(eq(device.id, host.deviceId)),
        );
        expect(yield* imageOfNext).toBe(DIGEST);

        yield* recordHostWorkspaceSeedPublished({
          ...key,
          generation: 1,
          base: "seed-1.qcow2",
          repositories: [],
          sizeBytes: 1_000,
          imageDigest: READY_DIGEST,
          at: new Date(0),
        });
        expect(yield* imageOfNext).toBe(READY_DIGEST);

        yield* recordHostWorkspaceSeedLost(key, "seed-1.qcow2");
        expect(yield* imageOfNext).toBe(DIGEST);

        yield* recordHostWorkspaceSeedImage(key, "seed-1.qcow2", READY_DIGEST);
        yield* Database.use((db) =>
          db
            .update(device)
            .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS] })
            .where(eq(device.id, host.deviceId)),
        );
        expect(yield* imageOfNext).toBe(DIGEST);
      }),
  );

  it.effect("makes no VM for an agent that was not started on its Mac's VMs", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(false);

      const made = yield* Effect.result(answeredUntilDone(openedOn(api, ask), answering));

      assert.equal(Result.isFailure(made) && made.failure._tag, "SandboxUnavailable");
      assert.deepEqual(mac.seen, []);
      assert.deepEqual(yield* hostSandboxNamed(ask.label), Option.none());
    }),
  );

  it.effect(
    "says its Mac is still downloading the agent image, then makes the VM once asked again",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        mac.nextOutcomes.set(SANDBOX_REQUEST_KIND.CREATE, [
          {
            outcome: SANDBOX_OUTCOME.FAILED,
            code: SANDBOX_FAILURE_CODE.IMAGE_DOWNLOADING,
            reason: "the agent image is still downloading",
          },
        ]);

        const waiting = yield* Effect.flip(answeredUntilDone(openedOn(api, ask), answering));
        expect(waiting).toBeInstanceOf(SandboxUnavailable);
        expect(waiting).toMatchObject({ imageDownloading: true });

        yield* answeredUntilDone(openedOn(api, ask), answering);
        expect(Option.getOrThrow(yield* hostSandboxNamed(ask.label)).desiredState).toBe(
          HOST_SANDBOX_STATE.RUNNING,
        );
      }),
  );

  it.effect(
    "says which of its Mac's own codes refused a run, never the Mac's words, and stays plain for a Mac that sends none",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);
        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        const run = api.run(opened, { command: "true", args: [] });

        mac.refuses.add(SANDBOX_REQUEST_KIND.RUN);
        const coded = yield* Effect.flip(answeredUntilDone(run, answering));
        mac.refusesUncoded = true;
        const uncoded = yield* Effect.flip(answeredUntilDone(run, answering));

        expect(coded).toBeInstanceOf(SandboxUnavailable);
        expect(coded).toMatchObject({ detail: "the machine could not do it (smolvm_refused)" });
        expect(uncoded).toMatchObject({ detail: "the machine could not do it" });
      }),
  );

  it.effect("says its Mac's disk is full when smolvm refuses a create or a write for it", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const refused = (reason: string) => ({
        outcome: SANDBOX_OUTCOME.FAILED,
        code: SANDBOX_FAILURE_CODE.SMOLVM_REFUSED,
        reason,
      });

      mac.nextOutcomes.set(SANDBOX_REQUEST_KIND.CREATE, [refused("ENOSPC")]);
      const create = yield* Effect.flip(answeredUntilDone(openedOn(api, ask), answering));

      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.nextOutcomes.set(SANDBOX_REQUEST_KIND.WRITE_FILES, [
        refused('No space left on device (os error 28) at path "/tmp/ks-D797mc"'),
      ]);

      const write = yield* Effect.flip(
        answeredUntilDone(
          api.writeFiles(opened, [
            { path: "/tmp/note", contents: new TextEncoder().encode("hello"), mode: 0o644 },
          ]),
          answering,
        ),
      );

      for (const failure of [create, write]) {
        expect(failure).toMatchObject({
          detail: "the machine's disk is full (no space left on device)",
        });
        expect(
          agentFailureOf({
            status: TURN_STATUS.FAILED,
            failure: TURN_FAILURE.SANDBOX,
            failureDetail: failure.message,
          }),
        ).toBe(AGENT_FAILURE.DISK_FULL);
      }
    }),
  );

  it.effect(
    "retries a run that smolvm refuses as not running right after a resume, gives up past the bound, and stops retrying after the settle window",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering, deviceId } = yield* openHostAgent(true);

        const notRunning = {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.SMOLVM_REFUSED,
          reason: "machine is not running and autoStart is false",
        } as const;

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        yield* answeredUntilDone(api.pause(opened), answering);
        const resumed = yield* answeredUntilDone(openedOn(api, ask), answering);

        mac.nextOutcomes.set(SANDBOX_REQUEST_KIND.RUN, [notRunning, notRunning]);

        const settled = yield* answeredUntilDone(
          api.run(resumed, { command: "true", args: [] }),
          answering,
        );

        expect(settled.exitCode).toBe(0);
        expect(mac.seen.filter((each) => each.kind === SANDBOX_REQUEST_KIND.RUN)).toHaveLength(3);

        mac.nextOutcomes.set(
          SANDBOX_REQUEST_KIND.RUN,
          Array.from({ length: 10 }, () => notRunning),
        );

        const runsBeforeExhaust = mac.seen.filter(
          (each) => each.kind === SANDBOX_REQUEST_KIND.RUN,
        ).length;

        const exhausted = yield* Effect.flip(
          answeredUntilDone(api.run(resumed, { command: "true", args: [] }), answering),
        );

        const runsForExhaust =
          mac.seen.filter((each) => each.kind === SANDBOX_REQUEST_KIND.RUN).length -
          runsBeforeExhaust;

        expect(exhausted).toBeInstanceOf(SandboxUnavailable);
        expect(exhausted).toMatchObject({
          detail: "the machine could not do it (smolvm_refused)",
        });
        expect(runsForExhaust).toBeGreaterThan(1);
        expect(runsForExhaust).toBeLessThan(10);

        yield* TestClock.adjust(Duration.minutes(2));
        yield* macSeenNow(deviceId);
        mac.nextOutcomes.set(SANDBOX_REQUEST_KIND.RUN, [notRunning]);

        const runsBeforeStale = mac.seen.filter(
          (each) => each.kind === SANDBOX_REQUEST_KIND.RUN,
        ).length;

        const stale = yield* Effect.flip(
          answeredUntilDone(api.run(resumed, { command: "true", args: [] }), answering),
        );

        const runsForStale =
          mac.seen.filter((each) => each.kind === SANDBOX_REQUEST_KIND.RUN).length -
          runsBeforeStale;

        expect(stale).toBeInstanceOf(SandboxUnavailable);
        expect(stale).toMatchObject({
          detail: "the machine could not do it (smolvm_refused)",
        });
        expect(runsForStale).toBe(1);
      }),
  );

  it.effect("deletes a VM with its disk, and forgets it only once its Mac answers the delete", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(openedOn(api, ask), answering);

      mac.refuses.add(SANDBOX_REQUEST_KIND.DELETE);
      yield* Effect.result(answeredUntilDone(api.delete(ask.label), answering));
      const refused = yield* vmStands(ask.label);

      mac.refuses.delete(SANDBOX_REQUEST_KIND.DELETE);
      yield* answeredUntilDone(api.delete(ask.label), answering);

      assert.equal(refused, true);
      assert.equal(mac.vms.has(ask.label), false);
      assert.equal(yield* vmStands(ask.label), false);
    }),
  );

  it.effect("stops a VM only through its current run, and records it stopped once its Mac is", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const before = yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* answeredUntilDone(api.pause(before), answering);
      const resumed = yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* answeredUntilDone(api.pause(before), answering);
      const afterStale = mac.vms.get(ask.label);

      mac.refuses.add(SANDBOX_REQUEST_KIND.STOP);
      yield* Effect.result(answeredUntilDone(api.pause(resumed), answering));
      const listed = yield* answeredUntilDone(api.get(ask.label), answering);

      assert.equal(afterStale, SANDBOX_VM_STATE.RUNNING);
      assert.equal(listed?.status, "running");
    }),
  );

  it.effect(
    "puts a VM away by stopping it and wakes it by starting, each wake a new runner session",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        yield* answeredUntilDone(api.pause(opened), answering);
        const away = mac.vms.get(ask.label);
        const awayRead = yield* answeredUntilDone(api.get(ask.label), answering);
        const woken = yield* answeredUntilDone(openedOn(api, ask), answering);
        const read = yield* answeredUntilDone(api.get(ask.label), answering);

        assert.equal(away, SANDBOX_VM_STATE.STOPPED);
        assert.equal(awayRead?.running, undefined);
        assert.deepEqual(
          [opened.running, woken.running, read?.running],
          ["vmm-1", "vmm-2", "vmm-2"],
        );
        assert.deepEqual(
          mac.seen.map((each) => each.kind),
          [
            SANDBOX_REQUEST_KIND.CREATE,
            SANDBOX_REQUEST_KIND.STOP,
            SANDBOX_REQUEST_KIND.GET,
            SANDBOX_REQUEST_KIND.START,
            SANDBOX_REQUEST_KIND.GET,
          ],
        );
      }),
  );

  it.effect("makes a fresh VM for a put-away agent whose VM is gone from its Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* answeredUntilDone(api.pause(opened), answering);
      mac.vms.delete(ask.label);
      const reopened = yield* answeredUntilDone(openedOn(api, ask), answering);

      assert.equal(reopened.running, "vmm-2");
      assert.equal(mac.vms.get(ask.label), SANDBOX_VM_STATE.RUNNING);
      assert.deepEqual(
        mac.seen.map((each) => each.kind),
        [
          SANDBOX_REQUEST_KIND.CREATE,
          SANDBOX_REQUEST_KIND.STOP,
          SANDBOX_REQUEST_KIND.START,
          SANDBOX_REQUEST_KIND.CREATE,
        ],
      );
    }),
  );

  it.effect("counts an idle stop of a VM gone from its Mac as done, and forgets the VM", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.vms.delete(ask.label);
      yield* answeredUntilDone(api.pause(opened), answering);
      const row = yield* hostSandboxNamed(ask.label);

      assert.deepEqual(
        Option.map(row, (each) => each.desiredState),
        Option.some(HOST_SANDBOX_STATE.DELETED),
      );
    }),
  );

  it.effect(
    "reads a VM recorded put away from its Mac, keeping the record while the Mac is away",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        yield* answeredUntilDone(api.pause(opened), answering);
        mac.vms.set(ask.label, SANDBOX_VM_STATE.RUNNING);
        const drifted = yield* answeredUntilDone(api.get(ask.label), answering);
        yield* TestClock.adjust(
          Duration.sum(Duration.millis(MAC_PRESENCE.FRESH_MS), Duration.minutes(1)),
        );
        const away = yield* answeredUntilDone(api.get(ask.label), answering);

        assert.deepEqual([drifted?.status, away?.status], ["running", "stopped"]);
      }),
  );

  it.effect("keeps a VM put away when the put-away lands while a read of it is out", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.boots += 1;
      mac.beforeGet = Effect.asVoid(markHostSandboxWanted(ask.label, HOST_SANDBOX_STATE.STOPPED));
      const read = yield* answeredUntilDone(api.get(ask.label), answering);
      const row = yield* hostSandboxNamed(ask.label);

      assert.equal(read?.status, "stopped");
      assert.deepEqual(
        Option.map(row, (each) => each.desiredState),
        Option.some(HOST_SANDBOX_STATE.STOPPED),
      );
    }),
  );

  it.effect("hands out the same run to a read of a VM whose make gave no session", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      mac.createsSessionless = true;
      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
      const read = yield* answeredUntilDone(api.get(ask.label), answering);

      assert.equal(read?.running, opened.running);
    }),
  );

  it.effect("runs a command on a resumed VM through the session its open handed out", () =>
    Effect.gen(function* () {
      const { api, ask, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* answeredUntilDone(api.pause(opened), answering);
      const woken = yield* answeredUntilDone(openedOn(api, ask), answering);

      const ran = yield* answeredUntilDone(
        api.run(woken, { command: "true", args: [] }),
        answering,
      );

      assert.equal(ran.exitCode, 0);
    }),
  );

  it.effect("starts a VM its Mac reports paused rather than making it again", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.vms.set(ask.label, SANDBOX_VM_STATE.PAUSED);
      const woken = yield* answeredUntilDone(openedOn(api, ask), answering);

      assert.equal(woken.running, "vmm-2");
      assert.deepEqual(
        mac.seen.map((each) => each.kind),
        [SANDBOX_REQUEST_KIND.CREATE, SANDBOX_REQUEST_KIND.GET, SANDBOX_REQUEST_KIND.START],
      );
    }),
  );

  it.effect(
    "runs a command as the VM's own user unless it asks for root, in that user's home",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        const asked = { command: "true", args: [] };
        yield* answeredUntilDone(api.start(opened, { ...asked, sudo: false }), answering);
        yield* answeredUntilDone(api.start(opened, { ...asked, sudo: true }), answering);
        yield* answeredUntilDone(api.start(opened, { ...asked, user: "agent" }), answering);
        yield* answeredUntilDone(
          api.start(opened, { ...asked, sudo: false, env: { HOME: "/workspace" } }),
          answering,
        );
        yield* answeredUntilDone(api.run(opened, asked), answering);

        const commands = mac.seen
          .map(requestOf)
          .flatMap((request) =>
            request.kind === SANDBOX_REQUEST_KIND.START_COMMAND ||
            request.kind === SANDBOX_REQUEST_KIND.RUN
              ? [[request.args.user, request.args.env?.["HOME"]]]
              : [],
          );

        assert.deepEqual(commands, [
          ["agent", "/home/agent"],
          ["root", "/root"],
          ["agent", "/home/agent"],
          ["agent", "/workspace"],
          ["agent", "/home/agent"],
        ]);
      }),
  );

  it.effect("leaves no VM behind when no key ring can seal its create", () =>
    Effect.gen(function* () {
      const { unsealed, ask, mac, answering } = yield* openHostAgent(true);

      const label = `agent-sandbox-${randomUUID()}`;
      const other = { ...ask, id: label, label };
      yield* Effect.result(answeredUntilDone(unsealed.create(other), answering));

      assert.equal(mac.vms.size, 0);
      assert.deepEqual(yield* hostSandboxNamed(other.label), Option.none());
    }),
  );

  it.effect("refuses for good to make a VM from a placeholder pin or another repository's", () =>
    Effect.gen(function* () {
      const { pinnedTo, ask, mac, answering } = yield* openHostAgent(true);

      const refusals = yield* Effect.forEach(
        [PLACEHOLDER_IMAGE, `ghcr.io/someone-else/agent-image@${DIGEST}`],
        (pinned) =>
          Effect.map(
            Effect.flip(answeredUntilDone(pinnedTo(pinned).create(ask), answering)),
            (made) => made instanceof SandboxUnavailable && made.retryable,
          ),
      );

      assert.deepEqual(refusals, [false, false]);
      assert.deepEqual(mac.seen, []);
      assert.deepEqual(yield* hostSandboxNamed(ask.label), Option.none());
    }),
  );

  it.effect("puts away a VM left idle past its window, and keeps one a touch holds up", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId } = yield* openHostAgent(true);

      const checked = answeredUntilDone(idleChecked(api, ask.label), answering);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      const now = yield* Clock.currentTimeMillis;
      const holdUntil = now + 3 * Duration.toMillis(HOST_SANDBOX_IDLE);
      const held = yield* api.touch(ask.label, { until: holdUntil });

      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      yield* checked;
      const whileHeld = mac.vms.get(ask.label);

      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      yield* checked;

      assert.equal(held, true);
      assert.equal(whileHeld, SANDBOX_VM_STATE.RUNNING);
      assert.equal(mac.vms.get(ask.label), SANDBOX_VM_STATE.STOPPED);
      assert.equal(yield* api.touch(ask.label), false);
    }),
  );

  it.effect(
    "puts away an idle VM through its due check, re-armed past a touch and a held runner",
    () => {
      const armed: DueCheck[] = [];

      return Effect.gen(function* () {
        const {
          api,
          ask,
          mac,
          answering: answered,
          deviceId,
          agentId,
        } = yield* openHostAgent(true);

        const answering = Effect.andThen(macSeenNow(deviceId), answered);
        const idle = Duration.toMillis(HOST_SANDBOX_IDLE);
        const idleCheck = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.HOST_VM_IDLE];

        const deliveredAt = (dueAt: number) =>
          Effect.gen(function* () {
            yield* TestClock.adjust(Duration.millis(dueAt - (yield* Clock.currentTimeMillis)));

            return yield* answeredUntilDone(
              idleCheck
                .handle(ask.label, dueAt)
                .pipe(
                  Effect.provideService(Sandbox, api),
                  Effect.provideService(SandboxRegistry, sandboxRegistryOver(api)),
                ),
              answering,
            );
          });

        yield* answeredUntilDone(openedOn(api, ask), answering);
        const made = yield* hostSandboxNamed(ask.label);
        const first = Option.getOrThrow(made).lastUsedAt.getTime() + idle;

        yield* TestClock.adjust(Duration.minutes(2));
        const touchedAt = yield* Clock.currentTimeMillis;
        yield* api.touch(ask.label);
        const pastTouch = yield* deliveredAt(first);

        yield* TestClock.adjust(
          Duration.millis(touchedAt + idle - (yield* Clock.currentTimeMillis)),
        );

        const heldAt = yield* Clock.currentTimeMillis;
        const lease = yield* agentRunnerLease(agentId, Duration.minutes(1));
        assert.ok(yield* lease.acquire());
        yield* macSeenNow(deviceId);

        const whileHeld = yield* idleCheck
          .handle(ask.label, heldAt)
          .pipe(
            Effect.provideService(Sandbox, api),
            Effect.provideService(SandboxRegistry, sandboxRegistryOver(api)),
          );

        const stateWhileHeld = mac.vms.get(ask.label);
        yield* lease.release;
        const afterRelease = yield* deliveredAt(heldAt + idle);

        assert.deepEqual(
          armed.filter((check) => check.kind === DUE_CHECK_KIND.HOST_VM_IDLE),
          [{ kind: DUE_CHECK_KIND.HOST_VM_IDLE, id: ask.label, dueAt: first }],
        );
        assert.deepEqual(pastTouch, dueCheckMoved(touchedAt + idle));
        assert.deepEqual(
          [whileHeld, stateWhileHeld],
          [dueCheckMoved(heldAt + idle), SANDBOX_VM_STATE.RUNNING],
        );
        assert.deepEqual(
          [afterRelease, mac.vms.get(ask.label)],
          [DUE_CHECK_ACTED, SANDBOX_VM_STATE.STOPPED],
        );
      }).pipe(
        Effect.provideService(DueCheckListener, {
          heard: (check) => Effect.sync(() => void armed.push(check)),
        }),
        Effect.provide(noNetwork),
      );
    },
  );

  it.effect("leaves an idle VM alone until its Mac can stop it, then puts it away", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId } = yield* openHostAgent(true);
      const idleCheck = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.HOST_VM_IDLE];

      const onRegistry = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.provideService(effect, SandboxRegistry, sandboxRegistryOver(api));

      const checked = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const answer = yield* onRegistry(idleCheck.handle(ask.label, now));
        const overdue = yield* onRegistry(idleCheck.overdue(now, 0, 1_000));

        return [answer, overdue.some(({ id }) => id === ask.label)];
      });

      const stands = (vmsUnavailable: typeof DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED | null) =>
        Database.use((db) =>
          db.update(device).set({ vmsUnavailable }).where(eq(device.id, deviceId)),
        );

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      const whileAway = yield* checked;

      yield* macSeenNow(deviceId);
      yield* stands(DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED);
      const whileRefusing = yield* checked;

      yield* stands(null);
      const stopped = yield* answeredUntilDone(idleChecked(api, ask.label), answering);

      assert.deepEqual(whileAway, [DUE_CHECK_SETTLED, false]);
      assert.deepEqual(whileRefusing, [DUE_CHECK_SETTLED, false]);
      assert.deepEqual(
        [stopped, mac.vms.get(ask.label)],
        [DUE_CHECK_ACTED, SANDBOX_VM_STATE.STOPPED],
      );
    }).pipe(Effect.provide(noNetwork)),
  );

  it.effect("keeps a VM up when its idle check comes right after its wake or a slow create", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      const checked = (name: string) => answeredUntilDone(idleChecked(api, name), answering);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* answeredUntilDone(api.pause(ask.label), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* checked(ask.label);
      const afterWake = mac.vms.get(ask.label);
      yield* answeredUntilDone(api.delete(ask.label), answering);

      const slow = renamed(ask, `agent-sandbox-${randomUUID()}`);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
      const creating = yield* Effect.forkChild(api.getOrCreate(slow));

      for (let minute = 0; minute < 7; minute += 1) {
        yield* answering;
        yield* TestClock.adjust(Duration.minutes(1));
      }

      mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);

      while (creating.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* Fiber.join(creating);
      yield* checked(slow.label);
      const afterSlowCreate = mac.vms.get(slow.label);

      assert.equal(afterWake, SANDBOX_VM_STATE.RUNNING);
      assert.equal(afterSlowCreate, SANDBOX_VM_STATE.RUNNING);
    }),
  );

  it.effect("counts opening or resuming a VM already up as a use of it", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);
      const almostIdle = Duration.subtract(HOST_SANDBOX_IDLE, Duration.minutes(1));
      const checked = answeredUntilDone(idleChecked(api, ask.label), answering);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(almostIdle);
      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(almostIdle);
      yield* checked;
      const afterOpen = mac.vms.get(ask.label);

      yield* answeredUntilDone(api.resume(ask.label), answering);
      yield* TestClock.adjust(almostIdle);
      yield* checked;
      const afterResume = mac.vms.get(ask.label);

      assert.equal(afterOpen, SANDBOX_VM_STATE.RUNNING);
      assert.equal(afterResume, SANDBOX_VM_STATE.RUNNING);
    }),
  );

  it.effect("leaves an idle VM up while its agent's runner lease is held", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId, agentId } = yield* openHostAgent(true);

      const checked = answeredUntilDone(idleChecked(api, ask.label), answering);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      const lease = yield* agentRunnerLease(agentId, Duration.minutes(1));
      assert.ok(yield* lease.acquire());
      yield* checked;
      const stateWhileHeld = mac.vms.get(ask.label);

      yield* lease.release;
      const afterRelease = yield* checked;

      assert.equal(stateWhileHeld, SANDBOX_VM_STATE.RUNNING);
      assert.deepEqual(
        [afterRelease, mac.vms.get(ask.label)],
        [DUE_CHECK_ACTED, SANDBOX_VM_STATE.STOPPED],
      );
    }),
  );

  it.effect("pauses an idle VM off its runner lease, leaving a wake standing", () =>
    Effect.gen(function* () {
      const host = yield* openHostAgent(true);
      const { api, ask, mac, deviceId, userId, agentId } = host;
      const answering = Effect.andThen(macSeenNow(deviceId), host.answering);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.STOP);

      const stopping = yield* Effect.forkChild(idleChecked(api, ask.label));

      const putAwayWaiting = Effect.map(
        sandboxRequestsWaiting(yield* deviceDb(userId, deviceId)),
        (waiting) => waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.STOP),
      );

      while (!(yield* putAwayWaiting)) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      const lease = yield* agentRunnerLease(agentId, Duration.minutes(1));
      const leaseFree = yield* lease.acquire();

      yield* lease.release;

      yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.STOP);

      while (stopping.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* Fiber.await(stopping);
      const row = yield* hostSandboxNamed(ask.label);

      assert.equal(leaseFree, true);
      assert.equal(
        Option.getOrUndefined(Option.map(row, (each) => each.desiredState)),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect("withdraws an idle stop its Mac has not claimed once the VM is woken", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.STOP);

      const stopping = yield* Effect.forkChild(idleChecked(api, ask.label));

      const putAwayWaiting = Effect.map(
        sandboxRequestsWaiting(yield* deviceDb(userId, deviceId)),
        (waiting) => waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.STOP),
      );

      while (!(yield* putAwayWaiting)) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* answeredUntilDone(openedOn(api, ask), answering);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.STOP);

      while (stopping.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      const row = yield* hostSandboxNamed(ask.label);

      assert.ok(mac.seen.every((each) => each.kind !== SANDBOX_REQUEST_KIND.STOP));
      assert.equal(mac.vms.get(ask.label), SANDBOX_VM_STATE.RUNNING);
      assert.equal(
        Option.map(row, (each) => each.desiredState).pipe(Option.getOrUndefined),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect("hands an idle VM's claim back when its idle check is cut off waiting on its Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.STOP);

      const stopping = yield* Effect.forkChild(idleChecked(api, ask.label));

      const stopWaiting = Effect.map(
        sandboxRequestsWaiting(yield* deviceDb(userId, deviceId)),
        (waiting) => waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.STOP),
      );

      while (!(yield* stopWaiting)) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* Fiber.interrupt(stopping);
      const row = yield* hostSandboxNamed(ask.label);

      assert.equal(
        Option.map(row, (each) => each.desiredState).pipe(Option.getOrUndefined),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect("fails its idle check, to run again, when a silent Mac leaves the VM up", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.STOP);

      const checked = yield* Effect.exit(answeredUntilDone(idleChecked(api, ask.label), answering));
      const row = yield* hostSandboxNamed(ask.label);

      assert.equal(Exit.isFailure(checked), true);
      assert.deepEqual(
        Option.map(row, (each) => each.desiredState),
        Option.some(HOST_SANDBOX_STATE.RUNNING),
      );
    }),
  );

  it.effect("queues no stop for the run a wake began after an idle claim", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      const now = yield* Clock.currentTimeMillis;
      const claimedRun = yield* hostSandboxNamed(ask.label);
      yield* claimIdleHostSandbox(ask.label, new Date(now - Duration.toMillis(HOST_SANDBOX_IDLE)));

      mac.silentOn.add(SANDBOX_REQUEST_KIND.START);
      const waking = yield* Effect.forkChild(api.getOrCreate(ask));
      yield* answering;
      yield* TestClock.adjust(DEVICE_POLL);

      const running = Option.getOrThrow(
        Option.map(claimedRun, (row) => String(row.startedAt.getTime())),
      );

      yield* answeredUntilDone(api.pause({ name: ask.label, running }), answering);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.START);

      while (waking.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      assert.ok(
        mac.seen.every(
          (each) =>
            each.kind !== SANDBOX_REQUEST_KIND.STOP && each.kind !== SANDBOX_REQUEST_KIND.PAUSE,
        ),
      );
      assert.equal(mac.vms.get(ask.label), SANDBOX_VM_STATE.RUNNING);
    }),
  );

  it.effect("keeps a VM's row running when a wake withdraws an idle stop and goes unanswered", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(openedOn(api, ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.STOP);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.START);

      const stopping = yield* Effect.forkChild(idleChecked(api, ask.label));

      const stopWaiting = Effect.map(
        sandboxRequestsWaiting(yield* deviceDb(userId, deviceId)),
        (waiting) => waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.STOP),
      );

      while (!(yield* stopWaiting)) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      const waking = yield* Effect.forkChild(Effect.result(api.getOrCreate(ask)));

      while (stopping.pollUnsafe() === undefined || waking.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      const row = yield* hostSandboxNamed(ask.label);

      assert.ok(mac.seen.every((each) => each.kind !== SANDBOX_REQUEST_KIND.STOP));
      assert.equal(mac.vms.get(ask.label), SANDBOX_VM_STATE.RUNNING);
      assert.equal(
        Option.map(row, (each) => each.desiredState).pipe(Option.getOrUndefined),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect("asks no delete for a create its Mac never settled, and forgets one it refused", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
      yield* Effect.result(answeredUntilDone(api.create(ask), answering, Duration.minutes(1)));
      const unsettled = yield* hostSandboxNamed(ask.label);

      mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);
      mac.refuses.add(SANDBOX_REQUEST_KIND.CREATE);
      const other = renamed(ask, `agent-sandbox-${randomUUID()}`);
      yield* Effect.result(answeredUntilDone(api.create(other), answering));

      assert.ok(Option.isSome(unsettled));
      assert.equal(yield* vmStands(other.label), false);
      assert.ok(mac.seen.every((each) => each.kind !== SANDBOX_REQUEST_KIND.DELETE));
    }),
  );

  it.effect(
    "makes one VM for two first opens of a session that both found no row, and the second's retry opens it",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);
        const context = yield* Effect.context<DatabaseServices>();
        const arrived = yield* Ref.make(0);
        const bothArrived = yield* Deferred.make<void>();

        const image = Effect.gen(function* () {
          if ((yield* Ref.updateAndGet(arrived, (count) => count + 1)) === 2) {
            yield* Deferred.succeed(bothArrived, undefined);
          }

          yield* Deferred.await(bothArrived);

          return PINNED_IMAGE;
        });

        const racing = hostSandboxOf({ context, keys: KEYS, image });

        const opens = yield* answeredUntilDone(
          Effect.all([Effect.result(openedOn(racing, ask)), Effect.result(openedOn(racing, ask))], {
            concurrency: "unbounded",
          }),
          answering,
        );

        const lost = opens.flatMap((each) => (Result.isFailure(each) ? [each.failure] : []));
        const retried = yield* answeredUntilDone(openedOn(api, ask), answering);

        assert.deepEqual(
          lost.map((each) => each instanceof SandboxUnavailable && each.retryable),
          [true],
        );
        assert.equal(retried.name, ask.label);
        assert.deepEqual(
          mac.seen.filter((each) => each.kind === SANDBOX_REQUEST_KIND.CREATE).length,
          1,
        );
      }),
  );

  it.effect("waits out a create in flight, then opens a fresh VM", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      const unanswered = (name: string) =>
        Effect.gen(function* () {
          mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
          const asked = renamed(ask, name);
          yield* Effect.result(
            answeredUntilDone(api.getOrCreate(asked), answering, Duration.minutes(1)),
          );
          mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);

          return asked;
        });

      mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
      const pending = yield* Effect.forkChild(Effect.result(api.getOrCreate(ask)));
      yield* answering;
      yield* TestClock.adjust(Duration.minutes(1));
      const askedBefore = mac.seen.length;
      const early = yield* Effect.flip(api.getOrCreate(ask));
      assert.ok(early instanceof SandboxUnavailable && early.retryable);
      assert.equal(mac.seen.length, askedBefore);
      yield* Fiber.interrupt(pending);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);

      const lateAnswer = yield* unanswered(`agent-sandbox-${randomUUID()}`);
      mac.vms.set(lateAnswer.label, SANDBOX_VM_STATE.RUNNING);
      yield* answeredUntilDone(api.getOrCreate(lateAnswer), answering);

      const deadlineHit = yield* unanswered(`agent-sandbox-${randomUUID()}`);
      yield* answeredUntilDone(api.getOrCreate(deadlineHit), answering);

      const kinds = (name: string) =>
        mac.seen
          .filter((each) => each.kind !== SANDBOX_REQUEST_KIND.GET && each.sandboxName === name)
          .map((each) => each.kind);

      assert.deepEqual(kinds(lateAnswer.label), [
        SANDBOX_REQUEST_KIND.DELETE,
        SANDBOX_REQUEST_KIND.CREATE,
      ]);
      assert.deepEqual(kinds(deadlineHit.label), [SANDBOX_REQUEST_KIND.CREATE]);
      assert.equal(mac.vms.get(lateAnswer.label), SANDBOX_VM_STATE.RUNNING);
      assert.equal(yield* vmStands(deadlineHit.label), true);
    }),
  );

  it.effect.each([
    { why: "a reason it knows", stored: sql`${DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED}` },
    { why: "a reason this build does not know", stored: sql`'no-nested-virtualization'` },
  ])(
    "refuses for good, asking nothing, on an online Mac that says it cannot run VMs for $why",
    ({ stored }) =>
      Effect.gen(function* () {
        const { api, ask, mac, deviceId } = yield* openHostAgent(true);

        yield* Database.use((db) =>
          db.update(device).set({ vmsUnavailable: stored }).where(eq(device.id, deviceId)),
        );

        const refused = yield* Effect.flip(api.create(ask));

        assert.ok(refused instanceof SandboxUnavailable);
        assert.equal(refused.retryable, false);
        assert.match(refused.detail ?? "", /^VMs unavailable on this Mac/u);
        assert.deepEqual(mac.seen, []);
      }),
  );

  it.effect("hands a VM's many files to its Mac in one write rather than one a file", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(openedOn(api, ask), answering);

      const before = mac.seen.length;

      const paths = Array.from(
        { length: 40 },
        (_, index) => `/home/agent/.claude/skills/skill-${index}/SKILL.md`,
      );

      yield* answeredUntilDone(
        api.writeFiles(
          opened,
          paths.map((path) => ({ path, contents: new TextEncoder().encode(path), mode: 0o644 })),
        ),
        answering,
      );

      assert.deepEqual(
        mac.seen
          .slice(before)
          .map((each) => requestOf(each))
          .map((request) =>
            request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
              ? request.args.files.map((file) => file.path)
              : request.kind,
          ),
        [paths],
      );
    }),
  );

  it.effect("refuses for good, asking nothing, once its Mac is removed from its account", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, userId, deviceId } = yield* openHostAgent(true);
      yield* answeredUntilDone(openedOn(api, ask), answering);
      const asked = mac.seen.length;
      yield* Database.use((db) =>
        db
          .update(device)
          .set({ secretHash: `secret-${randomUUID()}` })
          .where(eq(device.id, deviceId)),
      );

      yield* removeAccountHost(yield* memberDb(userId), deviceId);
      const refused = yield* Effect.flip(api.getOrCreate(ask));

      assert.ok(refused instanceof SandboxUnavailable);
      assert.equal(refused.hostRemoved, true);
      assert.equal(refused.retryable, false);
      assert.equal(mac.seen.length, asked);
      assert.deepEqual(
        Option.map(yield* hostSandboxNamed(ask.label), (row) => row.desiredState),
        Option.some(HOST_SANDBOX_STATE.DELETED),
      );
    }),
  );

  it.effect(
    "hands GitHub's tokens to the VM through its session's placed provider in written files and a sealed request's env, never a command's words, a log or a span, and asks the cloud nothing",
    () =>
      Effect.gen(function* () {
        const host = yield* openHostAgent(true);
        const { api, ask, mac, answering } = host;
        const cloud = memorySandbox();
        const logged: string[] = [];
        const spans: Tracer.NativeSpan[] = [];

        const tracer = Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        });

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        const context = Context.add(
          yield* Effect.context<DatabaseServices>(),
          SandboxRegistry,
          sandboxRegistryOver(cloud.service, api),
        );

        const opened = yield* answeredUntilDone(openedOn(api, ask), answering);
        const session = randomUUID();

        yield* adoptedSessionSandbox(
          { sessionId: session, agentId: host.agentId, recordedAt: new Date(0) },
          { provider: SANDBOX_PROVIDER.HOST, namespace: "", instanceId: ask.label },
        );

        const place = {
          machine: AGENT_MACHINE.VERCEL,
          session,
          name: Brand.nominal<MachineName>()(ask.label),
          running: Brand.nominal<MachineRunning>()(opened.running),
        };

        const app = { kind: GITHUB_ACCESS.APP } as const;
        const github = { token: Redacted.make(GITHUB_TOKEN), fullName: "acme/shop", access: app };
        const clone = { token: Redacted.make(CLONE_TOKEN), fullName: "acme/tools", access: app };

        const through = <A, E>(written: Effect.Effect<A, E>) =>
          answeredUntilDone(written, answering).pipe(
            Effect.provide(logger),
            Effect.withTracer(tracer),
          );

        yield* through(
          sandboxMachine(() => assert.fail("no checkout runs"), context)
            .writeGitHubCredentials(place, Effect.succeed([github]))
            .pipe(Effect.provideService(HostedEnvironment, noHostedEnvironment)),
        );
        yield* through(copyCredentialsWritten(api, place, "run-1", [clone]));

        const requests = mac.seen.map((each) => requestOf(each));

        const files = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
            ? request.args.files.map((file) => new TextDecoder().decode(file.contents))
            : [],
        );

        const runs = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.RUN ? [request.args] : [],
        );

        const commands = runs.map((run) => run.command.join(" "));

        const spanned = spans.flatMap((span) =>
          [span.name, ...span.attributes.values()].map(String),
        );

        const basic = `Basic ${Buffer.from(`x-access-token:${GITHUB_TOKEN}`).toString("base64")}`;
        const cloneBasic = `Basic ${Buffer.from(`x-access-token:${CLONE_TOKEN}`).toString("base64")}`;

        assert.ok(files.includes(GITHUB_TOKEN));
        assert.ok(
          files.some(
            (text) =>
              text.includes('[http "https://github.com/"]') &&
              text.includes(`Authorization: ${basic}`),
          ),
        );
        assert.ok(
          files.some(
            (text) =>
              text.includes('[http "https://github.com/acme/tools.git"]') &&
              text.includes(`Authorization: ${cloneBasic}`),
          ),
        );
        assert.deepEqual(cloud.state.commands, []);

        for (const said of [
          ...commands,
          ...logged,
          ...spanned,
          ...mac.seen.map((each) => each.sealed),
        ]) {
          for (const secret of [GITHUB_TOKEN, CLONE_TOKEN, basic, cloneBasic]) {
            assert.ok(!said.includes(secret), said);
          }
        }
      }),
  );

  it.effect("refuses what a VM on a Mac cannot do as unsupported, before asking the Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const capabilityOf = <A>(refused: Effect.Effect<A, SandboxError>) =>
        Effect.map(Effect.flip(answeredUntilDone(refused, answering)), (failure) =>
          failure instanceof SandboxUnsupported ? failure.capability : failure._tag,
        );

      const refusals = [
        yield* capabilityOf(api.route(ask.label, 3000)),
        yield* capabilityOf(api.snapshot(ask.label)),
      ];

      assert.deepEqual(refusals, [SANDBOX_CAPABILITY.PORTS, SANDBOX_CAPABILITY.SNAPSHOT]);
      assert.deepEqual(mac.seen, []);
    }),
  );
});
