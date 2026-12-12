import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { AGENT_USER } from "@repo/agent-runner/pins";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import {
  claimAgentRunnerLease,
  releaseAgentRunnerLease,
} from "@repo/database/models/agent-runner-lease";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import {
  claimIdleHostSandbox,
  hostSandboxNamed,
  markHostSandboxWanted,
} from "@repo/database/models/host-sandboxes";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { readFirewallClones } from "@repo/database/models/sandbox-firewall-store";
import { sandboxRequestsWaiting } from "@repo/database/models/sandbox-request-store";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openHost } from "@repo/database/testing";
import { AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY, DEVICE_VMS_UNAVAILABLE } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
} from "@repo/features/sandbox-request-wire";
import {
  SANDBOX_CAPABILITY,
  Sandbox,
  type SandboxCreate,
  type SandboxError,
  type SandboxService,
  SandboxUnavailable,
  SandboxUnsupported,
} from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq, sql } from "drizzle-orm";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Tracer,
} from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, dueCheckMoved } from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import {
  answeredUntilDone,
  DEVICE_POLL,
  fakeMac,
  macAnswered,
  macSeenNow,
  requestOf,
} from "../../testing/host-mac-fake.js";
import { removeAccountHost } from "../hosts-procedures.js";
import { sandboxFirewall } from "../sandbox-firewall.js";
import {
  HOST_SANDBOX_IDLE,
  HostSandbox,
  hostSandboxOf,
  stopIdleHostSandboxes,
} from "./host-sandbox.js";
import { providedSandboxLayer } from "./sandbox-providers.js";

const KEYS = Redacted.make(`1:${randomBytes(32).toString("base64")}`);

const RING = Result.getOrThrow(parseKeyRing(KEYS));

const DIGEST = `sha256:${"ab".repeat(32)}`;

const PINNED_IMAGE = `ghcr.io/reviewstage/agent-image@${DIGEST}`;

const PLACEHOLDER_IMAGE = `ghcr.io/reviewstage/agent-image@sha256:${"0".repeat(64)}`;

const SECRET = "fixture-secret-7c41e9";

const GITHUB_TOKEN = "ghs_fixtureInstallationToken7c41e9";

const CLONE_TOKEN = "ghs_fixtureCloneToken41e97c0d2b";

const GITCONFIG = "/home/agent/.config/vespin/github.gitconfig";

const CLONES_GITCONFIG = "/home/agent/.config/vespin/clones.gitconfig";

const GITHUB_TOKEN_FILE = "/home/agent/.config/vespin/github-token";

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

    const ask: SandboxCreate = {
      name: `agent-sandbox-${randomUUID()}`,
      provider: SANDBOX_PROVIDER.HOST,
      from: { image: "vcr.vercel.com/cloud-image" },
      drive: { own: true, at: "/workspace" },
      tags: { sessionId: randomUUID(), agentId, organizationId: host.organizationId },
      env: {},
    };

    const answering = macAnswered(RING, userId, host.deviceId, mac);

    return { ...host, agentId, mac, api, unsealed, pinnedTo, ask, answering };
  });

it.layer(getTestDB())("a host sandbox", (it) => {
  it.effect(
    "makes a host agent's VM on its own Mac from the pinned digest, with the create's own env and its secrets only sealed",
    () =>
      Effect.gen(function* () {
        const host = yield* openHostAgent(true);
        const { api, mac, answering, userId, deviceId } = host;
        const ask = { ...host.ask, env: { NO_COLOR: "1" } };

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);

        yield* answeredUntilDone(
          api.run(opened, { command: "true", args: [], env: { WORKSPACE_VARIABLE: "set" } }),
          answering,
        );

        const commandId = yield* answeredUntilDone(
          api.start(opened, {
            command: "node",
            args: ["runner.mjs"],
            env: { MODEL_KEY: SECRET },
            user: "agent",
          }),
          answering,
        );

        yield* answeredUntilDone(api.writeStdin(opened, commandId, `${SECRET}\n`), answering);

        const create = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.CREATE);
        const started = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.START_COMMAND);
        const row = yield* hostSandboxNamed(ask.name);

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

  it.effect("hands a command stdin longer than one frame whole and in order", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);
      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      const text = Array.from({ length: 200_000 }, (_, line) => `${line} é\n`).join("");

      const commandId = yield* answeredUntilDone(
        api.start(opened, { command: "node", args: ["runner.mjs"], env: {}, user: "agent" }),
        answering,
      );

      yield* answeredUntilDone(api.writeStdin(opened, commandId, text), answering);

      const frames = mac.seen.flatMap((each) => {
        const request = requestOf(each);

        return request.kind === SANDBOX_REQUEST_KIND.WRITE_STDIN ? [request.args.data] : [];
      });

      assert.ok(frames.length > 1);
      assert.ok(frames.every((frame) => frame.length <= SANDBOX_REQUEST_BOUNDS.STDIN_FRAME_BYTES));
      assert.equal(Buffer.concat(frames).toString("utf8"), text);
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
        api.create({ ...seeded, name: `agent-sandbox-${randomUUID()}` }),
        answering,
      );

      assert.deepEqual(seedsOf(), [
        undefined,
        { base: "ws-acme-g3.qcow2", mountPath: "/workspace" },
      ]);
    }),
  );

  it.effect("makes no VM for an agent that was not started on its Mac's VMs", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(false);

      const made = yield* Effect.result(answeredUntilDone(api.getOrCreate(ask), answering));

      assert.equal(Result.isFailure(made) && made.failure._tag, "SandboxUnavailable");
      assert.deepEqual(mac.seen, []);
      assert.deepEqual(yield* hostSandboxNamed(ask.name), Option.none());
    }),
  );

  it.effect(
    "says which of its Mac's own codes refused a run, never the Mac's words, and stays plain for a Mac that sends none",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);
        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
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

  it.effect("deletes a VM with its disk, and forgets it only once its Mac answers the delete", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);

      mac.refuses.add(SANDBOX_REQUEST_KIND.DELETE);
      yield* Effect.result(answeredUntilDone(api.delete(ask.name), answering));
      const refused = yield* api.ownDriveStands(ask.name);

      mac.refuses.delete(SANDBOX_REQUEST_KIND.DELETE);
      yield* answeredUntilDone(api.delete(ask.name), answering);

      assert.equal(refused, true);
      assert.equal(mac.vms.has(ask.name), false);
      assert.equal(yield* api.ownDriveStands(ask.name), false);
    }),
  );

  it.effect("stops a VM only through its current run, and records it stopped once its Mac is", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const before = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* answeredUntilDone(api.stop(before), answering);
      const resumed = yield* answeredUntilDone(api.resume(ask.name), answering);
      yield* answeredUntilDone(api.stop(before), answering);
      const afterStale = mac.vms.get(ask.name);

      mac.refuses.add(SANDBOX_REQUEST_KIND.PAUSE);
      yield* Effect.result(answeredUntilDone(api.stop(resumed), answering));
      const listed = yield* answeredUntilDone(api.get(ask.name), answering);

      assert.equal(afterStale, SANDBOX_VM_STATE.RUNNING);
      assert.equal(listed?.status, "running");
    }),
  );

  it.effect(
    "puts a VM away by pausing it and wakes it by resuming, each wake a new runner session",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
        yield* answeredUntilDone(api.stop(opened), answering);
        const away = mac.vms.get(ask.name);
        const awayRead = yield* answeredUntilDone(api.get(ask.name), answering);
        const woken = yield* answeredUntilDone(api.getOrCreate(ask), answering);
        const read = yield* answeredUntilDone(api.get(ask.name), answering);

        assert.equal(away, SANDBOX_VM_STATE.PAUSED);
        assert.equal(awayRead?.running, undefined);
        assert.deepEqual(
          [opened.running, woken.running, read?.running],
          ["vmm-1", "vmm-2", "vmm-2"],
        );
        assert.deepEqual(
          mac.seen.map((each) => each.kind),
          [
            SANDBOX_REQUEST_KIND.CREATE,
            SANDBOX_REQUEST_KIND.PAUSE,
            SANDBOX_REQUEST_KIND.GET,
            SANDBOX_REQUEST_KIND.RESUME,
            SANDBOX_REQUEST_KIND.GET,
          ],
        );
      }),
  );

  it.effect("makes a fresh VM for a put-away agent whose VM is gone from its Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* answeredUntilDone(api.stop(opened), answering);
      mac.vms.delete(ask.name);
      const resumed = yield* Effect.result(answeredUntilDone(api.resume(ask.name), answering));
      const reopened = yield* answeredUntilDone(api.getOrCreate(ask), answering);

      assert.equal(Result.isFailure(resumed) && resumed.failure._tag, "SandboxGone");
      assert.equal(reopened.running, "vmm-2");
      assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.RUNNING);
      assert.deepEqual(
        mac.seen.map((each) => each.kind),
        [
          SANDBOX_REQUEST_KIND.CREATE,
          SANDBOX_REQUEST_KIND.PAUSE,
          SANDBOX_REQUEST_KIND.RESUME,
          SANDBOX_REQUEST_KIND.RESUME,
          SANDBOX_REQUEST_KIND.CREATE,
        ],
      );
    }),
  );

  it.effect("counts an idle stop of a VM gone from its Mac as done, and forgets the VM", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      mac.vms.delete(ask.name);
      yield* answeredUntilDone(api.stop(opened), answering);
      const row = yield* hostSandboxNamed(ask.name);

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

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
        yield* answeredUntilDone(api.stop(opened), answering);
        mac.vms.set(ask.name, SANDBOX_VM_STATE.RUNNING);
        const drifted = yield* answeredUntilDone(api.get(ask.name), answering);
        yield* TestClock.adjust(
          Duration.sum(Duration.millis(MAC_PRESENCE.FRESH_MS), Duration.minutes(1)),
        );
        const away = yield* answeredUntilDone(api.get(ask.name), answering);

        assert.deepEqual([drifted?.status, away?.status], ["running", "stopped"]);
      }),
  );

  it.effect("keeps a VM put away when the put-away lands while a read of it is out", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      mac.boots += 1;
      mac.beforeGet = Effect.asVoid(markHostSandboxWanted(ask.name, HOST_SANDBOX_STATE.STOPPED));
      const read = yield* answeredUntilDone(api.get(ask.name), answering);
      const row = yield* hostSandboxNamed(ask.name);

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
      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      const read = yield* answeredUntilDone(api.get(ask.name), answering);

      assert.equal(read?.running, opened.running);
    }),
  );

  it.effect("runs a command on a resumed VM through the session its open handed out", () =>
    Effect.gen(function* () {
      const { api, ask, answering } = yield* openHostAgent(true);

      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* answeredUntilDone(api.stop(opened), answering);
      const woken = yield* answeredUntilDone(api.getOrCreate(ask), answering);

      const ran = yield* answeredUntilDone(
        api.run(woken, { command: "true", args: [] }),
        answering,
      );

      assert.equal(ran.exitCode, 0);
    }),
  );

  it.effect("resumes a VM its Mac reports paused rather than making it again", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      mac.vms.set(ask.name, SANDBOX_VM_STATE.PAUSED);
      const woken = yield* answeredUntilDone(api.getOrCreate(ask), answering);

      assert.equal(woken.running, "vmm-2");
      assert.deepEqual(
        mac.seen.map((each) => each.kind),
        [SANDBOX_REQUEST_KIND.CREATE, SANDBOX_REQUEST_KIND.GET, SANDBOX_REQUEST_KIND.RESUME],
      );
    }),
  );

  it.effect("stops and starts a VM on a Mac whose host cannot pause yet", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      mac.knowsPause = false;
      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* answeredUntilDone(api.stop(opened), answering);
      const away = mac.vms.get(ask.name);
      const woken = yield* answeredUntilDone(api.resume(ask.name), answering);

      assert.equal(away, SANDBOX_VM_STATE.STOPPED);
      assert.equal(woken.running, "vmm-2");
      assert.deepEqual(
        mac.seen.map((each) => each.kind),
        [
          SANDBOX_REQUEST_KIND.CREATE,
          SANDBOX_REQUEST_KIND.PAUSE,
          SANDBOX_REQUEST_KIND.STOP,
          SANDBOX_REQUEST_KIND.RESUME,
          SANDBOX_REQUEST_KIND.START,
        ],
      );
    }),
  );

  it.effect(
    "runs a command as the VM's own user unless it asks for root, in that user's home",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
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

  it.effect("leaves no VM behind when its set-up fails or no key ring can seal its create", () =>
    Effect.gen(function* () {
      const { api, unsealed, ask, mac, answering } = yield* openHostAgent(true);

      const failingSetUp = () => Promise.reject(new Error("set-up failed"));
      yield* Effect.result(answeredUntilDone(api.getOrCreate(ask, failingSetUp), answering));
      const afterSetUp = yield* api.ownDriveStands(ask.name);

      const other = { ...ask, name: `agent-sandbox-${randomUUID()}` };
      yield* Effect.result(answeredUntilDone(unsealed.create(other), answering));

      assert.equal(afterSetUp, false);
      assert.equal(mac.vms.size, 0);
      assert.deepEqual(yield* hostSandboxNamed(other.name), Option.none());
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
      assert.deepEqual(yield* hostSandboxNamed(ask.name), Option.none());
    }),
  );

  it.effect("puts away a VM left idle past its window, and keeps one a touch holds up", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId } = yield* openHostAgent(true);

      const swept = Effect.flatMap(Clock.currentTimeMillis, (now) =>
        answeredUntilDone(
          Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
          answering,
        ),
      );

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      const now = yield* Clock.currentTimeMillis;
      const holdUntil = now + 3 * Duration.toMillis(HOST_SANDBOX_IDLE);
      const held = yield* api.touch(ask.name, { until: holdUntil });

      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      yield* swept;
      const whileHeld = mac.vms.get(ask.name);

      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      yield* swept;

      assert.equal(held, true);
      assert.equal(whileHeld, SANDBOX_VM_STATE.RUNNING);
      assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.PAUSED);
      assert.equal(yield* api.touch(ask.name), false);
    }),
  );

  it.effect(
    "puts away an idle VM through its due check with no sweep, re-armed past a touch and a held runner",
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
              Effect.provideService(idleCheck.handle(ask.name, dueAt), Sandbox, api),
              answering,
            );
          });

        yield* answeredUntilDone(api.getOrCreate(ask), answering);
        const made = yield* hostSandboxNamed(ask.name);
        const first = Option.getOrThrow(made).lastUsedAt.getTime() + idle;

        yield* TestClock.adjust(Duration.minutes(2));
        const touchedAt = yield* Clock.currentTimeMillis;
        yield* api.touch(ask.name);
        const pastTouch = yield* deliveredAt(first);

        yield* TestClock.adjust(
          Duration.millis(touchedAt + idle - (yield* Clock.currentTimeMillis)),
        );

        const heldAt = yield* Clock.currentTimeMillis;
        const holder = randomUUID();
        yield* claimAgentRunnerLease(agentId, holder, new Date(heldAt), new Date(heldAt + 60_000));

        const whileHeld = yield* Effect.provideService(
          idleCheck.handle(ask.name, heldAt),
          Sandbox,
          api,
        );

        const stateWhileHeld = mac.vms.get(ask.name);
        yield* releaseAgentRunnerLease(agentId, holder);
        const afterRelease = yield* deliveredAt(heldAt + idle);

        assert.deepEqual(
          armed.filter((check) => check.kind === DUE_CHECK_KIND.HOST_VM_IDLE),
          [{ kind: DUE_CHECK_KIND.HOST_VM_IDLE, id: ask.name, dueAt: first }],
        );
        assert.deepEqual(pastTouch, dueCheckMoved(touchedAt + idle));
        assert.deepEqual(
          [whileHeld, stateWhileHeld],
          [dueCheckMoved(heldAt + idle), SANDBOX_VM_STATE.RUNNING],
        );
        assert.deepEqual(
          [afterRelease, mac.vms.get(ask.name)],
          [DUE_CHECK_ACTED, SANDBOX_VM_STATE.PAUSED],
        );
      }).pipe(
        Effect.provideService(DueCheckListener, {
          heard: (check) => Effect.sync(() => void armed.push(check)),
        }),
        Effect.provide(noNetwork),
      );
    },
  );

  it.effect("keeps a VM up when the sweep comes right after its wake or a slow create", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      const swept = Effect.flatMap(Clock.currentTimeMillis, (now) =>
        answeredUntilDone(
          Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
          answering,
        ),
      );

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* answeredUntilDone(api.stop(ask.name), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      const afterWake = [yield* swept, mac.vms.get(ask.name)];
      yield* answeredUntilDone(api.delete(ask.name), answering);

      const slow = { ...ask, name: `agent-sandbox-${randomUUID()}` };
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
      yield* swept;
      const afterSlowCreate = mac.vms.get(slow.name);

      assert.deepEqual(afterWake, [0, SANDBOX_VM_STATE.RUNNING]);
      assert.equal(afterSlowCreate, SANDBOX_VM_STATE.RUNNING);
    }),
  );

  it.effect("leaves an idle VM up while its agent's runner lease is held", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering, deviceId, agentId } = yield* openHostAgent(true);

      const swept = Effect.flatMap(Clock.currentTimeMillis, (now) =>
        answeredUntilDone(
          Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
          answering,
        ),
      );

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      const now = yield* Clock.currentTimeMillis;
      const holder = randomUUID();
      yield* claimAgentRunnerLease(agentId, holder, new Date(now), new Date(now + 60_000));
      const whileHeld = yield* swept;
      const stateWhileHeld = mac.vms.get(ask.name);

      yield* releaseAgentRunnerLease(agentId, holder);
      const afterRelease = yield* swept;

      assert.deepEqual([whileHeld, stateWhileHeld], [0, SANDBOX_VM_STATE.RUNNING]);
      assert.deepEqual([afterRelease, mac.vms.get(ask.name)], [1, SANDBOX_VM_STATE.PAUSED]);
    }),
  );

  it.effect("pauses an idle VM off its runner lease, leaving a wake standing", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId, agentId } = yield* openHostAgent(true);

      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.PAUSE);
      const now = yield* Clock.currentTimeMillis;

      const sweeping = yield* Effect.forkChild(
        Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
      );

      yield* answering;
      yield* TestClock.adjust(DEVICE_POLL);
      const holder = randomUUID();

      const leaseFree = yield* claimAgentRunnerLease(
        agentId,
        holder,
        new Date(now),
        new Date(now + 60_000),
      );

      yield* releaseAgentRunnerLease(agentId, holder);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.PAUSE);

      while (sweeping.pollUnsafe() === undefined) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* Fiber.join(sweeping);
      const row = yield* hostSandboxNamed(ask.name);

      assert.equal(leaseFree, true);
      assert.equal(
        Option.getOrUndefined(Option.map(row, (each) => each.desiredState)),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect.each([
    { kind: SANDBOX_REQUEST_KIND.PAUSE, knowsPause: true },
    { kind: SANDBOX_REQUEST_KIND.STOP, knowsPause: false },
  ])(
    "withdraws a sweep's $kind its Mac has not claimed once the VM is woken",
    ({ kind, knowsPause }) =>
      Effect.gen(function* () {
        const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
        mac.knowsPause = knowsPause;
        const answering = Effect.andThen(macSeenNow(deviceId), answered);

        yield* answeredUntilDone(api.getOrCreate(ask), answering);
        yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
        yield* macSeenNow(deviceId);
        mac.silentOn.add(kind);
        const now = yield* Clock.currentTimeMillis;

        const sweeping = yield* Effect.forkChild(
          Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
        );

        const putAwayWaiting = Effect.map(sandboxRequestsWaiting(userId, deviceId), (waiting) =>
          waiting.some((each) => each.kind === kind),
        );

        while (!(yield* putAwayWaiting)) {
          yield* answering;
          yield* TestClock.adjust(DEVICE_POLL);
        }

        yield* answeredUntilDone(api.getOrCreate(ask), answering);
        mac.silentOn.delete(kind);

        while (sweeping.pollUnsafe() === undefined) {
          yield* answering;
          yield* TestClock.adjust(DEVICE_POLL);
        }

        const row = yield* hostSandboxNamed(ask.name);

        assert.ok(mac.seen.every((each) => each.kind !== kind));
        assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.RUNNING);
        assert.equal(
          Option.map(row, (each) => each.desiredState).pipe(Option.getOrUndefined),
          HOST_SANDBOX_STATE.RUNNING,
        );
      }),
  );

  it.effect("hands an idle VM's claim back when the sweep is cut off waiting on its Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      mac.silentOn.add(SANDBOX_REQUEST_KIND.PAUSE);
      const now = yield* Clock.currentTimeMillis;

      const sweeping = yield* Effect.forkChild(
        Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
      );

      const pauseWaiting = Effect.map(sandboxRequestsWaiting(userId, deviceId), (waiting) =>
        waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.PAUSE),
      );

      while (!(yield* pauseWaiting)) {
        yield* answering;
        yield* TestClock.adjust(DEVICE_POLL);
      }

      yield* Fiber.interrupt(sweeping);
      const row = yield* hostSandboxNamed(ask.name);

      assert.equal(
        Option.map(row, (each) => each.desiredState).pipe(Option.getOrUndefined),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect("queues no stop for the run a wake began after the sweep's claim", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);

      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
      yield* macSeenNow(deviceId);
      const now = yield* Clock.currentTimeMillis;
      const claimedRun = yield* hostSandboxNamed(ask.name);
      yield* claimIdleHostSandbox(ask.name, new Date(now - Duration.toMillis(HOST_SANDBOX_IDLE)));

      mac.silentOn.add(SANDBOX_REQUEST_KIND.RESUME);
      const waking = yield* Effect.forkChild(api.getOrCreate(ask));
      yield* answering;
      yield* TestClock.adjust(DEVICE_POLL);

      const running = Option.getOrThrow(
        Option.map(claimedRun, (row) => String(row.startedAt.getTime())),
      );

      yield* answeredUntilDone(api.stop({ name: ask.name, running }), answering);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.RESUME);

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
      assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.RUNNING);
    }),
  );

  it.effect(
    "keeps a VM's row running when a wake withdraws the sweep's pause and goes unanswered",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering: answered, deviceId, userId } = yield* openHostAgent(true);
        const answering = Effect.andThen(macSeenNow(deviceId), answered);

        yield* answeredUntilDone(api.getOrCreate(ask), answering);
        yield* TestClock.adjust(Duration.times(HOST_SANDBOX_IDLE, 2));
        yield* macSeenNow(deviceId);
        mac.silentOn.add(SANDBOX_REQUEST_KIND.PAUSE);
        mac.silentOn.add(SANDBOX_REQUEST_KIND.RESUME);
        const now = yield* Clock.currentTimeMillis;

        const sweeping = yield* Effect.forkChild(
          Effect.provideService(stopIdleHostSandboxes(now), Sandbox, api),
        );

        const pauseWaiting = Effect.map(sandboxRequestsWaiting(userId, deviceId), (waiting) =>
          waiting.some((each) => each.kind === SANDBOX_REQUEST_KIND.PAUSE),
        );

        while (!(yield* pauseWaiting)) {
          yield* answering;
          yield* TestClock.adjust(DEVICE_POLL);
        }

        const waking = yield* Effect.forkChild(Effect.result(api.getOrCreate(ask)));

        while (sweeping.pollUnsafe() === undefined || waking.pollUnsafe() === undefined) {
          yield* answering;
          yield* TestClock.adjust(DEVICE_POLL);
        }

        const row = yield* hostSandboxNamed(ask.name);

        assert.ok(mac.seen.every((each) => each.kind !== SANDBOX_REQUEST_KIND.PAUSE));
        assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.RUNNING);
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
      const unsettled = yield* hostSandboxNamed(ask.name);

      mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);
      mac.refuses.add(SANDBOX_REQUEST_KIND.CREATE);
      const other = { ...ask, name: `agent-sandbox-${randomUUID()}` };
      yield* Effect.result(answeredUntilDone(api.create(other), answering));

      assert.ok(Option.isSome(unsettled));
      assert.equal(yield* api.ownDriveStands(other.name), false);
      assert.ok(mac.seen.every((each) => each.kind !== SANDBOX_REQUEST_KIND.DELETE));
    }),
  );

  it.effect("waits out a create in flight, then opens a fresh VM and runs its set-up", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering: answered, deviceId } = yield* openHostAgent(true);
      const answering = Effect.andThen(macSeenNow(deviceId), answered);
      const setUps: string[] = [];

      const setUp = (made: { readonly running: string }) =>
        Promise.resolve(void setUps.push(made.running));

      const unanswered = (name: string) =>
        Effect.gen(function* () {
          mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
          const opened = { ...ask, name };
          yield* Effect.result(
            answeredUntilDone(api.getOrCreate(opened, setUp), answering, Duration.minutes(1)),
          );
          mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);

          return opened;
        });

      mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
      const pending = yield* Effect.forkChild(Effect.result(api.getOrCreate(ask, setUp)));
      yield* answering;
      yield* TestClock.adjust(Duration.minutes(1));
      const askedBefore = mac.seen.length;
      const early = yield* Effect.flip(api.getOrCreate(ask, setUp));
      assert.ok(early instanceof SandboxUnavailable && early.retryable);
      assert.equal(mac.seen.length, askedBefore);
      yield* Fiber.interrupt(pending);
      mac.silentOn.delete(SANDBOX_REQUEST_KIND.CREATE);

      const lateAnswer = yield* unanswered(`agent-sandbox-${randomUUID()}`);
      mac.vms.set(lateAnswer.name, SANDBOX_VM_STATE.RUNNING);
      yield* answeredUntilDone(api.getOrCreate(lateAnswer, setUp), answering);

      const deadlineHit = yield* unanswered(`agent-sandbox-${randomUUID()}`);
      yield* answeredUntilDone(api.getOrCreate(deadlineHit, setUp), answering);

      const kinds = (name: string) =>
        mac.seen
          .filter((each) => each.kind !== SANDBOX_REQUEST_KIND.GET && each.sandboxName === name)
          .map((each) => each.kind);

      assert.equal(setUps.length, 2);
      assert.deepEqual(kinds(lateAnswer.name), [
        SANDBOX_REQUEST_KIND.DELETE,
        SANDBOX_REQUEST_KIND.CREATE,
      ]);
      assert.deepEqual(kinds(deadlineHit.name), [SANDBOX_REQUEST_KIND.CREATE]);
      assert.equal(mac.vms.get(lateAnswer.name), SANDBOX_VM_STATE.RUNNING);
      assert.equal(yield* api.ownDriveStands(deadlineHit.name), true);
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

      const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);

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
      yield* answeredUntilDone(api.getOrCreate(ask), answering);
      const asked = mac.seen.length;
      yield* Database.use((db) =>
        db
          .update(device)
          .set({ secretHash: `secret-${randomUUID()}` })
          .where(eq(device.id, deviceId)),
      );

      yield* removeAccountHost(userId, deviceId);
      const refused = yield* Effect.flip(api.getOrCreate(ask));

      assert.ok(refused instanceof SandboxUnavailable);
      assert.equal(refused.hostRemoved, true);
      assert.equal(refused.retryable, false);
      assert.equal(mac.seen.length, asked);
      assert.deepEqual(
        Option.map(yield* hostSandboxNamed(ask.name), (row) => row.desiredState),
        Option.some(HOST_SANDBOX_STATE.DELETED),
      );
    }),
  );

  it.effect(
    "hands GitHub's tokens to the VM's own user as 0600 git and gh config through the provided layer, and keeps the cloud's policy as it was",
    () =>
      Effect.gen(function* () {
        const host = yield* openHostAgent(true);
        const { api, ask, mac, answering, userId } = host;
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

        const database = Layer.succeedContext(yield* Effect.context<DatabaseServices>());

        const provided = providedSandboxLayer(Layer.succeed(Sandbox, cloud.service)).pipe(
          Layer.provide(Layer.succeed(HostSandbox, api)),
          Layer.provideMerge(database),
        );

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);
        const session = { name: ask.name, userId, sandboxSessionId: opened.running };
        const app = { kind: GITHUB_ACCESS.APP } as const;
        const github = { token: Redacted.make(GITHUB_TOKEN), fullName: "acme/shop", access: app };
        const clone = { token: Redacted.make(CLONE_TOKEN), fullName: "acme/tools", access: app };

        const through = <A, E>(
          firewall: (api: SandboxService) => Effect.Effect<A, E, DatabaseServices>,
        ) =>
          answeredUntilDone(
            Effect.flatMap(Sandbox, firewall).pipe(Effect.provide(provided)),
            answering,
          ).pipe(Effect.provide(logger), Effect.withTracer(tracer));

        yield* through((sandbox) => sandboxFirewall(sandbox).write(session, { github }));
        yield* through((sandbox) =>
          sandboxFirewall(sandbox).keepClones(session, host.agentId, [clone]),
        );
        const written = mac.seen.length;
        yield* through((sandbox) => sandboxFirewall(sandbox).write(session, {}));

        const inCloud = cloud.stand({ name: "agent-sandbox-cloud" });
        yield* through((sandbox) =>
          sandboxFirewall(sandbox).write(
            { name: inCloud.name, userId, sandboxSessionId: inCloud.running ?? "" },
            { github },
          ),
        );

        const requests = mac.seen.map((each) => requestOf(each));
        const writtenRequests = requests.slice(0, written);
        const create = requests.find((request) => request.kind === SANDBOX_REQUEST_KIND.CREATE);

        const files = new Map(
          writtenRequests.flatMap((request) =>
            request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
              ? request.args.files.map(
                  (file) =>
                    [
                      file.path,
                      {
                        text: new TextDecoder().decode(file.contents),
                        mode: file.mode,
                        owner: file.owner,
                      },
                    ] as const,
                )
              : [],
          ),
        );

        const commands = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.RUN ? [request.args.command.join(" ")] : [],
        );

        const spanned = spans.flatMap((span) =>
          [span.name, ...span.attributes.values()].map(String),
        );

        const basic = `Basic ${Buffer.from(`x-access-token:${GITHUB_TOKEN}`).toString("base64")}`;
        const cloneBasic = `Basic ${Buffer.from(`x-access-token:${CLONE_TOKEN}`).toString("base64")}`;

        assert.ok(create !== undefined && create.kind === SANDBOX_REQUEST_KIND.CREATE);
        assert.match(files.get(GITCONFIG)?.text ?? "", /\[http "https:\/\/github\.com\/"\]/u);
        assert.ok(files.get(GITCONFIG)?.text.includes(`authorization: ${basic}`));
        assert.ok(files.get(GITCONFIG)?.text.includes("path = clones.gitconfig"));
        assert.match(
          files.get(CLONES_GITCONFIG)?.text ?? "",
          /\[http "https:\/\/github\.com\/acme\/tools\.git"\]/u,
        );
        assert.ok(files.get(CLONES_GITCONFIG)?.text.includes(`authorization: ${cloneBasic}`));
        assert.equal(files.get(GITHUB_TOKEN_FILE)?.text, GITHUB_TOKEN);
        assert.deepEqual(
          requests.flatMap((request) =>
            request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
              ? request.args.files.map((file) => file.path).filter((path) => path.includes("/gh/"))
              : [],
          ),
          [],
        );
        assert.ok(commands.includes(`rm -f ${GITHUB_TOKEN_FILE}`), commands.join("\n"));
        assert.deepEqual(
          [...files.values()].map(({ mode, owner }) => [mode, owner]),
          [
            [0o600, create.args.user],
            [0o600, create.args.user],
            [0o600, create.args.user],
          ],
        );
        assert.equal(create.args.user, AGENT_USER);
        assert.equal(yield* readFirewallClones(session), undefined);
        assert.deepEqual(
          cloud.state.policies.map((each) => each.policy),
          [
            {
              hosts: {
                "github.com": [{ set: { authorization: basic } }],
                "api.github.com": [{ set: { authorization: basic } }],
              },
            },
          ],
        );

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
        yield* capabilityOf(api.updatePorts(ask.name, [3000])),
        yield* capabilityOf(api.openInteractive(ask.name)),
        yield* capabilityOf(api.snapshot(ask.name, Duration.days(1))),
        yield* capabilityOf(
          api.create({ ...ask, drive: { fork: { ownedBy: "workspace" }, at: "/workspace" } }),
        ),
        yield* capabilityOf(
          api.updateNetworkPolicy(
            { name: ask.name, running: "unopened" },
            {
              hosts: {
                "api.anthropic.com": [
                  { headers: { "x-api-key": "placeholder" }, set: { "x-api-key": "real" } },
                ],
              },
            },
          ),
        ),
        yield* capabilityOf(
          api.updateNetworkPolicy(
            { name: ask.name, running: "unopened" },
            { hosts: { "github.com": [{ set: { authorization: "Basic eDp5" } }] } },
          ),
        ),
      ];

      assert.deepEqual(refusals, [
        SANDBOX_CAPABILITY.PORTS,
        SANDBOX_CAPABILITY.INTERACTIVE,
        SANDBOX_CAPABILITY.SNAPSHOT,
        SANDBOX_CAPABILITY.DRIVE_FORK,
        SANDBOX_CAPABILITY.EGRESS_SWAP,
        SANDBOX_CAPABILITY.EGRESS_SWAP,
      ]);
      assert.deepEqual(mac.seen, []);
    }),
  );
});
