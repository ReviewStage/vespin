import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_ARCH,
  DEVICE_LAUNCH_STEP,
  DEVICE_PLATFORM,
  type DeviceAgentAnswer,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import {
  MACHINE_ASK_BOUNDS,
  MACHINE_ASK_DECISION,
  type MachineAskSubject,
} from "@repo/features/machine-ask-wire";
import {
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  type MachineCommand,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import {
  type GitHubLineMetadata,
  MESSAGE_ROLE,
  type MessageRole,
  type SlackLineMetadata,
} from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Exit, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { device } from "../../schemas/device.js";
import { deviceAgentLine } from "../../schemas/device-agent.js";
import { HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { machineCommandDeviceListener } from "../../schemas/machine-command.js";
import { conversations, messages } from "../../schemas/storage.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
  type MessageSender,
} from "../../storage-vocabulary.js";
import {
  DEVICE_LAYOUT,
  getTestDB,
  hostSandboxOn,
  joinWorkspace,
  openAccounts,
  openAgentOnOwnTask,
  openHost,
  openRunningTurn,
  openWorkspace,
  startTask,
} from "../../testing/index.js";
import { createAgent, runningAgentsOnDevices } from "../agent-store.js";
import {
  answerDeviceAgentRequest,
  claimDeviceAgentLine,
  claimDeviceAgentRequest,
  deviceAgentLinesWaiting,
  deviceAgentRequestAnswer,
  deviceAgentRequestsWaiting,
  latestDeviceAgentLaunch,
  liveDeviceAgents,
  queueDeviceAgentLine,
  queueDeviceAgentRequest,
  settleDeviceAgentLine,
  stepDeviceAgentLaunch,
} from "../device-agent-store.js";
import {
  allowedAppsOf,
  beatDevice,
  changeMachine,
  deviceLayout,
  devicesSeenSince,
  isDeviceUsableBy,
  joinCommandDevice,
  registerDevice,
  removeMachine,
  saveDeviceAppLooks,
  teammateDevicesSeenSince,
  workspaceMachinesOf,
} from "../device-store.js";
import {
  approveHostPairing,
  denyHostPairing,
  HOST_PAIRING_GUESS,
  openHostPairing,
  readHostPairing,
} from "../host-pairing-store.js";
import { hostSandboxesWantedOn, hostSandboxNamed, recordHostSandbox } from "../host-sandboxes.js";
import { enrollOwnDevice, hostBySecret, hostRemoved, hostsOf, removeHost } from "../host-store.js";
import {
  answerMachineAsk,
  closeMachineAsk,
  lapseMachineAsk,
  postMachineAsk,
} from "../machine-command-ask-store.js";
import {
  claimMachineCommand,
  claimMachineCommands,
  commandMachinesOf,
  heardFromAnotherAccount,
  machineCommandResult,
  machineCommandsWaiting,
  macListeningSince,
  markMachineListening,
  queueMachineCommand,
  settleMachineCommand,
} from "../machine-command-store.js";
import { createTask } from "../task-store.js";

it.layer(getTestDB())("one account's machines, which no other account reads or drives", (it) => {
  describe("the device store", () => {
    it.effect(
      "a workspace's machines are read by its members alone, and are its members' alone",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const outsider = `user-${randomUUID()}`;
          const db = yield* Database;
          yield* db
            .insert(user)
            .values({ id: outsider, name: "Test User", email: `${outsider}@app.test` });
          const shared = yield* openWorkspace(owner);
          yield* joinWorkspace(shared, other);
          const elsewhere = yield* openWorkspace(outsider);
          const [studio, laptop, theirs] = [randomUUID(), randomUUID(), randomUUID()];
          yield* registerDevice(other, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
          yield* registerDevice(owner, { id: laptop, name: "Laptop", ...DEVICE_LAYOUT });
          yield* registerDevice(outsider, { id: theirs, name: "Outside", ...DEVICE_LAYOUT });
          const darwin = DEVICE_PLATFORM.DARWIN;
          const since = new Date(0);

          assert.deepEqual(yield* workspaceMachinesOf(owner, shared, since), [
            {
              id: laptop,
              name: "Laptop",
              platform: darwin,
              userId: owner,
              online: true,
              shared: false,
            },
            {
              id: studio,
              name: "Studio",
              platform: darwin,
              userId: other,
              online: true,
              shared: false,
            },
          ]);
          assert.deepEqual(yield* workspaceMachinesOf(owner, shared, since, other), [
            {
              id: studio,
              name: "Studio",
              platform: darwin,
              userId: other,
              online: true,
              shared: false,
            },
          ]);
          assert.deepEqual(yield* workspaceMachinesOf(outsider, shared, since), [], "not a member");
          assert.deepEqual(
            yield* workspaceMachinesOf(outsider, elsewhere, since, other),
            [],
            "a workspace the member is not in",
          );
        }),
    );

    it.effect(
      "a teammate is offered and may start on a member's Mac only in a workspace its owner lets teammates use it in, and an outsider never",
      () =>
        Effect.gen(function* () {
          const { owner, other: teammate } = yield* openAccounts;
          const outsider = `user-${randomUUID()}`;
          const db = yield* Database;
          yield* db
            .insert(user)
            .values({ id: outsider, name: "Test User", email: `${outsider}@app.test` });
          const first = yield* openWorkspace(owner);
          const second = yield* openWorkspace(owner);
          yield* joinWorkspace(first, teammate);
          yield* joinWorkspace(second, teammate);
          const elsewhere = yield* openWorkspace(outsider);
          const studio = randomUUID();
          yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
          const since = new Date(0);

          const offered = (reader: string) =>
            Effect.map(teammateDevicesSeenSince(reader, since), (rows) =>
              rows.map((row) => [row.id, row.workspaceId]),
            );

          const usable = (reader: string) =>
            Effect.all([
              isDeviceUsableBy(reader, studio, first),
              isDeviceUsableBy(reader, studio, second),
              isDeviceUsableBy(reader, studio, elsewhere),
            ]);

          assert.deepEqual(yield* offered(teammate), [], "off by default");
          assert.deepEqual(yield* usable(teammate), [false, false, false]);

          const share = (by: string, workspaceId: string, on: boolean) =>
            changeMachine(by, studio, { share: { workspaceId, on } });

          assert.notEqual(yield* share(owner, first, true), undefined);
          assert.equal(
            yield* share(owner, elsewhere, true),
            undefined,
            "not the owner's workspace",
          );
          assert.equal(
            yield* share(outsider, elsewhere, true),
            undefined,
            "not the outsider's Mac",
          );
          assert.equal(yield* share(teammate, first, false), undefined, "not the teammate's Mac");
          assert.equal(
            yield* changeMachine(owner, studio, {
              computerUse: false,
              share: { workspaceId: elsewhere, on: true },
            }),
            undefined,
            "a refused share refuses the settings sent with it",
          );

          assert.deepEqual(yield* offered(teammate), [[studio, first]]);
          assert.deepEqual(yield* usable(teammate), [true, false, false]);
          assert.deepEqual(yield* offered(outsider), []);
          assert.deepEqual(yield* usable(outsider), [false, false, false]);
          assert.deepEqual(
            (yield* workspaceMachinesOf(teammate, first, since)).map((each) => each.shared),
            [true],
          );

          assert.notEqual(yield* share(owner, first, false), undefined);
          assert.notEqual(yield* share(owner, first, false), undefined, "off stays off");
          assert.deepEqual(yield* offered(teammate), []);
          assert.deepEqual(yield* usable(teammate), [false, false, false]);
        }),
    );

    it.effect(
      "a machine's usage is what its own account's last fresh beat carried, and nothing once it goes quiet",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const shared = yield* openWorkspace(owner);
          yield* joinWorkspace(shared, other);
          const studio = randomUUID();
          yield* registerDevice(other, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
          const heard = new Date(0);

          const usageOf = (since: Date) =>
            Effect.map(workspaceMachinesOf(owner, shared, since), ([machine]) => machine?.usage);

          yield* markMachineListening(other, studio, { cpu: 42, memory: 67 });
          yield* markMachineListening(owner, studio, { cpu: 99, memory: 99 });

          assert.deepEqual(
            yield* usageOf(heard),
            { cpu: 42, memory: 67 },
            "another account's beat",
          );
          assert.equal(yield* usageOf(new Date(1)), undefined, "a beat gone quiet");

          yield* markMachineListening(other, studio);

          assert.equal(yield* usageOf(heard), undefined, "a beat without a reading");

          const db = yield* Database;

          const halfRead = yield* Effect.exit(
            db
              .update(machineCommandDeviceListener)
              .set({ cpuPercent: 42 })
              .where(eq(machineCommandDeviceListener.deviceId, studio)),
          );

          assert.equal(Exit.isFailure(halfRead), true, "a reading is both halves or neither");
        }),
    );

    it.effect(
      "a machine's running agents are the reader's workspace's alone, with a turn open",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const shared = yield* openWorkspace(owner);
          yield* joinWorkspace(shared, other);
          const theirsAlone = yield* openWorkspace(other);
          const studio = randomUUID();
          const laptop = randomUUID();
          yield* registerDevice(other, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
          yield* registerDevice(other, { id: laptop, name: "Laptop", ...DEVICE_LAYOUT });
          const db = yield* Database;

          const onDevice = (deviceId: string, organizationId: string, turnOpen: boolean) =>
            Effect.gen(function* () {
              const id = yield* openAgentOnOwnTask(other, organizationId);

              const [row] = yield* db
                .update(agentTable)
                .set({ machine: AGENT_MACHINE.DEVICE, deviceId, title: "Fix the login" })
                .where(eq(agentTable.id, id))
                .returning({ conversationId: agentTable.conversationId });

              if (row === undefined) return yield* Effect.die("the agent was not moved");

              if (turnOpen) yield* openRunningTurn({ userId: other, ...row }, []);

              return id;
            });

          const working = yield* onDevice(studio, shared, true);
          yield* onDevice(studio, shared, false);
          yield* onDevice(studio, theirsAlone, true);
          const running = { id: working, name: "Fix the login", taskId: expect.any(String) };
          const limit = 10;

          expect(
            Object.fromEntries(yield* runningAgentsOnDevices(owner, shared, [studio], limit)),
          ).toEqual({ [studio]: { agents: [running], count: 1 } });
          expect(
            Object.fromEntries(yield* runningAgentsOnDevices(other, shared, [studio], limit)),
          ).toEqual({ [studio]: { agents: [running], count: 1 } });
          expect(
            (yield* runningAgentsOnDevices(owner, theirsAlone, [studio], limit)).size,
            "a workspace the reader is not in",
          ).toBe(0);

          yield* onDevice(studio, shared, true);
          const onLaptop = yield* onDevice(laptop, shared, true);
          const laptopRunning = { ...running, id: onLaptop };

          expect(
            Object.fromEntries(yield* runningAgentsOnDevices(owner, shared, [studio, laptop], 1)),
            "a busy machine neither crowds out another nor hides how many it runs",
          ).toEqual({
            [studio]: { agents: [running], count: 2 },
            [laptop]: { agents: [laptopRunning], count: 1 },
          });
        }),
    );

    it.effect("another account neither takes over, beats, nor reads an account's Mac", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const id = randomUUID();
        const since = new Date(0);

        const registered = yield* registerDevice(owner, {
          id,
          name: "Studio",
          ...DEVICE_LAYOUT,
        });

        const takenOver = yield* registerDevice(other, {
          id,
          name: "Not yours",
          ...DEVICE_LAYOUT,
        });

        const beatenByOther = yield* beatDevice(other, id);

        assert.equal(registered, true);
        assert.equal(takenOver, false, "an id another account holds is not moved");
        assert.equal(beatenByOther, false);
        assert.deepEqual(yield* devicesSeenSince(other, since), []);
        assert.deepEqual(
          (yield* devicesSeenSince(owner, since)).map((device) => device.name),
          ["Studio"],
          "the owner's Mac keeps its name",
        );
      }),
    );

    it.effect(
      "a machine's settings are changed, and the machine removed, from anywhere by its own account alone",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;

          const machine = {
            deviceId: randomUUID(),
            name: "Studio",
            platform: DEVICE_PLATFORM.DARWIN,
            arch: DEVICE_ARCH.ARM64,
          };

          const carried = {
            commandMode: MACHINE_COMMAND_MODE.ASK,
            alwaysAllowedApps: ["com.apple.Notes", "com.tinyspeck.slackmacgap"],
            computerUse: true,
          };

          yield* joinCommandDevice(owner, { ...machine, settings: carried });

          const changedByOther = yield* changeMachine(other, machine.deviceId, {
            computerUse: false,
          });

          const pausedByOther = yield* changeMachine(other, machine.deviceId, {
            runsAgents: false,
          });

          const removedByOther = yield* removeMachine(other, machine.deviceId);

          const changed = yield* changeMachine(owner, machine.deviceId, {
            commandMode: MACHINE_COMMAND_MODE.NEVER,
            computerUse: false,
            removeApp: "com.apple.Notes",
          });

          const afterChange = yield* joinCommandDevice(owner, { ...machine, settings: carried });
          const removed = yield* removeMachine(owner, machine.deviceId);

          const changedOnceRemoved = yield* changeMachine(owner, machine.deviceId, {
            computerUse: true,
          });

          assert.equal(changedByOther, undefined, "another account changes nothing of the owner's");
          assert.equal(pausedByOther, undefined, "another account pauses nothing of the owner's");
          assert.equal(removedByOther, undefined, "another account removes nothing of the owner's");
          assert.ok(changed !== undefined);
          assert.deepEqual(
            afterChange,
            Option.some({
              commandMode: MACHINE_COMMAND_MODE.NEVER,
              alwaysAllowedApps: ["com.tinyspeck.slackmacgap"],
              computerUse: false,
            }),
          );
          assert.ok(removed !== undefined);
          assert.equal(changedOnceRemoved, undefined, "a removed machine is no longer changed");
        }),
    );

    it.effect(
      "an account reads the apps its own machines always allow and their looks, never another's",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const machine = { platform: DEVICE_PLATFORM.DARWIN, arch: DEVICE_ARCH.ARM64 };
          const ask = MACHINE_COMMAND_MODE.ASK;
          const studio = randomUUID();

          yield* joinCommandDevice(owner, {
            ...machine,
            deviceId: studio,
            name: "Studio",
            settings: { commandMode: ask, alwaysAllowedApps: ["com.apple.Notes"] },
          });
          yield* joinCommandDevice(owner, {
            ...machine,
            deviceId: randomUUID(),
            name: "Laptop",
            settings: { commandMode: ask, alwaysAllowedApps: [] },
          });
          yield* joinCommandDevice(other, {
            ...machine,
            deviceId: randomUUID(),
            name: "Teammate's",
            settings: { commandMode: ask, alwaysAllowedApps: ["com.tinyspeck.slackmacgap"] },
          });

          const notes = { app: "com.apple.Notes", name: "Notes", iconPng: "iVBORw0KGgo=" };
          const gone = { app: "com.apple.Safari", name: "Safari" };
          const savedByOther = yield* saveDeviceAppLooks(other, studio, [gone]);
          const saved = yield* saveDeviceAppLooks(owner, studio, [notes, gone]);

          assert.equal(
            savedByOther,
            false,
            "another account posts no looks for the owner's machine",
          );
          assert.equal(saved, true);
          assert.deepEqual(yield* allowedAppsOf(owner), [
            { deviceId: studio, name: "Studio", apps: ["com.apple.Notes"], looks: [notes] },
          ]);
          assert.deepEqual(
            (yield* allowedAppsOf(other)).map((each) => each.name),
            ["Teammate's"],
            "each account reads its own machine alone",
          );
        }),
    );
  });

  describe("the Mac agent store", () => {
    const SEALED = "sealed:v1:not-a-real-secret";

    const FILE_ANSWER: DeviceAgentAnswer = {
      kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
      bytes: new TextEncoder().encode("line one\n"),
    };

    const startAgent = (userId: string, deviceId?: string) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const task = yield* startTask(userId, { name: "Invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;

        if (deviceId !== undefined) {
          yield* db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE, deviceId })
            .where(eq(agentTable.id, agentId));
        }

        return agentId;
      });

    const registerMac = (userId: string) =>
      Effect.gen(function* () {
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        return deviceId;
      });

    const openAccount = (onMac = true) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
        const deviceId = yield* registerMac(userId);
        const agentId = yield* startAgent(userId, onMac ? deviceId : undefined);

        return { userId, deviceId, agentId };
      });

    const launch = (agentId: string) =>
      ({
        agentId,
        kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
        payload: { config: { model: "anthropic/claude-opus-5.5" } },
        sealedSecrets: SEALED,
      }) as const;

    const message = (agentId: string, text: string) =>
      ({ agentId, kind: DEVICE_AGENT_LINE_KIND.MESSAGE, payload: { text } }) as const;

    it.effect(
      "another account neither queues for, lists, claims, steps, settles, nor reads an account's work",
      () =>
        Effect.gen(function* () {
          const owner = yield* openAccount();
          const other = yield* openAccount();

          const line = Option.getOrThrow(
            yield* queueDeviceAgentLine(owner.userId, launch(owner.agentId)),
          );

          const requestId = randomUUID();
          yield* queueDeviceAgentRequest(owner.userId, {
            id: requestId,
            agentId: owner.agentId,
            kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
            args: { path: "notes.txt" },
          });

          const queuedByOther = yield* queueDeviceAgentLine(
            other.userId,
            message(owner.agentId, "hi"),
          );

          const requestedByOther = yield* queueDeviceAgentRequest(other.userId, {
            id: randomUUID(),
            agentId: owner.agentId,
            kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
            args: { path: "/etc/hosts" },
          });

          const linesOnOwnersMac = yield* deviceAgentLinesWaiting(other.userId, owner.deviceId);

          const requestsOnOwnersMac = yield* deviceAgentRequestsWaiting(
            other.userId,
            owner.deviceId,
          );

          const lineClaimedByOther = yield* claimDeviceAgentLine(
            other.userId,
            other.deviceId,
            line.id,
          );

          const lineClaimedOnOwnersMac = yield* claimDeviceAgentLine(
            other.userId,
            owner.deviceId,
            line.id,
          );

          const requestClaimedByOther = yield* claimDeviceAgentRequest(
            other.userId,
            owner.deviceId,
            requestId,
          );

          yield* claimDeviceAgentLine(owner.userId, owner.deviceId, line.id);
          yield* claimDeviceAgentRequest(owner.userId, owner.deviceId, requestId);

          const steppedByOther = [
            Option.isSome(
              yield* stepDeviceAgentLaunch(
                other.userId,
                owner.deviceId,
                line.id,
                DEVICE_LAUNCH_STEP.STARTING,
              ),
            ),
            Option.isSome(
              yield* stepDeviceAgentLaunch(
                other.userId,
                other.deviceId,
                line.id,
                DEVICE_LAUNCH_STEP.STARTING,
              ),
            ),
          ];

          const settledByOther = yield* settleDeviceAgentLine(
            other.userId,
            owner.deviceId,
            line.id,
            0,
          );

          const answeredByOther = yield* answerDeviceAgentRequest(
            other.userId,
            owner.deviceId,
            requestId,
            FILE_ANSWER,
          );

          yield* answerDeviceAgentRequest(owner.userId, owner.deviceId, requestId, FILE_ANSWER);

          assert.deepEqual(queuedByOther, Option.none());
          assert.equal(requestedByOther, false);
          assert.deepEqual(linesOnOwnersMac, []);
          assert.deepEqual(requestsOnOwnersMac, []);
          assert.deepEqual(lineClaimedByOther, Option.none());
          assert.deepEqual(lineClaimedOnOwnersMac, Option.none());
          assert.deepEqual(requestClaimedByOther, Option.none());
          assert.deepEqual(steppedByOther, [false, false]);
          assert.deepEqual(
            Option.map(yield* latestDeviceAgentLaunch(owner.userId, owner.agentId), (l) => l.step),
            Option.some(null),
          );
          assert.equal(Option.isNone(settledByOther), true);
          assert.equal(answeredByOther, false);
          assert.deepEqual(yield* deviceAgentRequestAnswer(other.userId, requestId), Option.none());
          assert.deepEqual(
            yield* deviceAgentRequestAnswer(owner.userId, requestId),
            Option.some(FILE_ANSWER),
          );
        }),
    );

    it.effect("another account reads none of a device's live agents", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount();
        const other = yield* openAccount();

        assert.deepEqual(yield* liveDeviceAgents(other.userId, owner.deviceId), []);
      }),
    );

    it.effect("removing a host settles open launches and clears their sealed secrets", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount();

        yield* enrollOwnDevice(owner.userId, {
          id: owner.deviceId,
          version: "0.1.0",
          secretHash: `secret-${randomUUID()}`,
        });

        const line = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner.userId, launch(owner.agentId)),
        );

        expect(yield* removeHost(owner.userId, owner.deviceId)).toBeDefined();
        expect(yield* deviceAgentLinesWaiting(owner.userId, owner.deviceId)).toEqual([]);

        const [stored] = yield* Database.use((db) =>
          db
            .select({
              settledAt: deviceAgentLine.settledAt,
              sealedSecrets: deviceAgentLine.sealedSecrets,
            })
            .from(deviceAgentLine)
            .where(eq(deviceAgentLine.id, line.id)),
        );

        expect(stored?.settledAt).not.toBeNull();
        expect(stored?.sealedSecrets).toBeNull();
      }),
    );
  });

  describe("the host store", () => {
    const enrolledHost = (
      userId: string,
      host: {
        readonly name: string;
        readonly machineId?: string;
        readonly platform?: DevicePlatform;
      },
    ) =>
      Effect.gen(function* () {
        const id = randomUUID();
        const secretHash = `secret-${randomUUID()}`;
        const platform = host.platform ?? DEVICE_PLATFORM.DARWIN;

        const enrolled = yield* enrollOwnDevice(userId, {
          id,
          version: "0.5.0",
          secretHash,
          ...(host.machineId === undefined ? undefined : { machineId: host.machineId }),
          machine: { name: host.name, platform, arch: DEVICE_ARCH.ARM64 },
        });

        return { id, secretHash, folded: Option.getOrThrow(enrolled) };
      });

    it.effect(
      "a member's session creates a machine its account never registered, under that account alone, and never takes another account's id",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const id = randomUUID();
          const ownerHash = `secret-${randomUUID()}`;

          const machine = {
            name: "Mini",
            platform: DEVICE_PLATFORM.DARWIN,
            arch: DEVICE_ARCH.ARM64,
          };

          const unnamed = yield* enrollOwnDevice(owner, {
            id: randomUUID(),
            version: "0.1.0",
            secretHash: `secret-${randomUUID()}`,
          });

          const created = yield* enrollOwnDevice(owner, {
            id,
            version: "0.1.0",
            secretHash: ownerHash,
            machine,
          });

          const byOther = yield* enrollOwnDevice(other, {
            id,
            version: "0.1.0",
            secretHash: `secret-${randomUUID()}`,
            machine,
          });

          assert.ok(Option.isNone(unnamed), "an enroll naming no machine creates none");
          assert.deepEqual(created, Option.some([]));
          assert.ok(Option.isNone(byOther), "another account's id is never taken");
          assert.deepEqual(
            (yield* hostsOf(owner)).map((host) => [host.id, host.name, host.platform]),
            [[id, "Mini", DEVICE_PLATFORM.DARWIN]],
          );
          assert.deepEqual(yield* hostsOf(other), []);
          assert.deepEqual(
            Option.map(yield* hostBySecret(ownerHash), (host) => host.userId),
            Option.some(owner),
            "the owner's secret still stands",
          );
        }),
    );

    it.effect(
      "a member enrolls its own desktop in place, which is then listed and removed as any machine, and no other account enrolls it",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const id = randomUUID();
          yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
          const otherHash = `secret-${randomUUID()}`;
          const firstHash = `secret-${randomUUID()}`;
          const rotatedHash = `secret-${randomUUID()}`;

          const byOther = yield* enrollOwnDevice(other, {
            id,
            version: "0.1.0",
            secretHash: otherHash,
          });

          const first = yield* enrollOwnDevice(owner, {
            id,
            version: "0.1.0",
            secretHash: firstHash,
          });

          const listed = yield* hostsOf(owner);
          const layoutForOther = yield* deviceLayout(other, id);

          const rotated = yield* enrollOwnDevice(owner, {
            id,
            version: "0.1.0",
            secretHash: rotatedHash,
          });

          const firstAfterRotate = yield* hostBySecret(firstHash);
          const removedByOther = yield* removeHost(other, id);
          const removed = yield* removeHost(owner, id);

          assert.ok(Option.isNone(byOther), "another account's session enrolls nothing");
          assert.equal(removedByOther, undefined, "another account removes nothing");
          assert.ok(Option.isNone(layoutForOther), "another account starts nothing on it");
          assert.ok(Option.isNone(yield* hostBySecret(otherHash)));
          assert.deepEqual(yield* hostsOf(other), []);
          assert.deepEqual([first, rotated], [Option.some([]), Option.some([])]);
          assert.deepEqual(
            listed.map((host) => [host.id, host.name, host.platform]),
            [[id, "Studio", DEVICE_PLATFORM.DARWIN]],
            "the desktop is listed under its own id and name",
          );
          assert.ok(Option.isNone(firstAfterRotate), "enrolling again refuses the old secret");
          assert.notEqual(removed, undefined, "the remove answers its transaction");
          assert.ok(
            Option.isNone(yield* hostBySecret(rotatedHash)),
            "a removed Mac's secret is refused",
          );
          assert.deepEqual(yield* hostsOf(owner), []);
          assert.equal(yield* hostRemoved(owner, id), true);
        }),
    );

    it.effect("a fold never reaches another account's Mac on the same machine", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const machineId = "b".repeat(64);
        const others = yield* enrolledHost(other, { name: "Air", machineId });
        const own = yield* enrolledHost(owner, { name: "Air", machineId });

        assert.deepEqual(own.folded, []);
        assert.deepEqual(
          (yield* hostsOf(other)).map((host) => host.id),
          [others.id],
        );
        assert.ok(Option.isSome(yield* hostBySecret(others.secretHash)));
      }),
    );
  });

  describe("a host's sandboxes", () => {
    it.effect(
      "a device's report reads the wanted state of its own account's rows on it alone, and changes none",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const mine = yield* openHost(owner);
          const theirs = yield* openHost(other);
          const myRunning = hostSandboxOn(mine, {});

          const myDeleted = {
            ...hostSandboxOn(mine, {}),
            desiredState: HOST_SANDBOX_STATE.DELETED,
          };

          const theirRow = hostSandboxOn(theirs, {});
          const misfiled = { ...hostSandboxOn(mine, {}), userId: other };
          yield* recordHostSandbox(myRunning);
          yield* recordHostSandbox(myDeleted);
          yield* recordHostSandbox(theirRow);
          yield* recordHostSandbox(misfiled);
          const names = [myRunning.name, myDeleted.name, theirRow.name, misfiled.name];

          expect(yield* hostSandboxesWantedOn(owner, mine.deviceId, names)).toEqual(
            [
              { name: myRunning.name, desiredState: HOST_SANDBOX_STATE.RUNNING },
              { name: myDeleted.name, desiredState: HOST_SANDBOX_STATE.DELETED },
            ].toSorted((left, right) => left.name.localeCompare(right.name)),
          );
          expect(yield* hostSandboxesWantedOn(owner, theirs.deviceId, names)).toEqual([]);
          expect(yield* hostSandboxesWantedOn(other, mine.deviceId, [myRunning.name])).toEqual([]);
          expect(yield* hostSandboxNamed(theirRow.name)).toEqual(Option.some(theirRow));
          expect(yield* hostSandboxNamed(myDeleted.name)).toEqual(Option.some(myDeleted));
        }),
    );
  });

  describe("a box's pairings", () => {
    const opened = Effect.gen(function* () {
      const userCode = randomUUID();
      const pollSecretHash = `poll-${randomUUID()}`;

      const kept = yield* openHostPairing({
        pollSecretHash,
        userCode,
        name: "fra-01",
        platform: DEVICE_PLATFORM.LINUX,
        arch: DEVICE_ARCH.X64,
        version: "0.1.0",
        ip: "203.0.113.7",
      });

      assert.ok(Option.isSome(kept));

      return { userCode, pollSecretHash };
    });

    const MISSED = { guess: HOST_PAIRING_GUESS.MISSED };
    it.effect(
      "once one account approved or denied a code, no account reads, approves, or denies it again, and the approve made one host, its approver's alone",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const approved = yield* opened;
          const denied = yield* opened;
          const deviceId = randomUUID();

          const approve = yield* approveHostPairing(owner, approved.userCode, deviceId);
          const deny = yield* denyHostPairing(owner, denied.userCode);
          const afterwards = [];

          for (const { userCode } of [approved, denied]) {
            afterwards.push(
              yield* readHostPairing(other, userCode),
              yield* approveHostPairing(other, userCode, randomUUID()),
              yield* denyHostPairing(other, userCode),
              yield* approveHostPairing(owner, userCode, randomUUID()),
            );
          }

          assert.deepEqual(approve, { guess: HOST_PAIRING_GUESS.FOUND, found: deviceId });
          assert.deepEqual(deny, { guess: HOST_PAIRING_GUESS.FOUND, found: true });
          assert.deepEqual(
            afterwards,
            Array.from({ length: 8 }, () => MISSED),
          );
          assert.deepEqual(
            (yield* hostsOf(owner)).map((host) => host.id),
            [deviceId],
          );
          assert.deepEqual(yield* hostsOf(other), []);
        }),
    );
  });

  describe("the Mac command store and a conversation's writers", () => {
    const now = Effect.map(Clock.currentTimeMillis, (millis) => new Date(millis));

    const RESULT: MachineCommandResult = {
      exitCode: 0,
      stdout: "main\n",
      stderr: "",
      truncated: false,
      timedOut: false,
    };

    const command = (timeoutSeconds = 60): MachineCommand => ({
      id: randomUUID(),
      kind: MACHINE_COMMAND_KIND.SHELL,
      command: "git branch --show-current",
      timeoutSeconds,
    });

    const openDevice = (userId: string, name: string) =>
      Effect.gen(function* () {
        const id = randomUUID();
        yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });

        return id;
      });

    const SHELL_ONLY = [MACHINE_COMMAND_KIND.SHELL];

    const openAgent = (userId: string, organizationId: string, prompt: string | null = null) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [id, conversationId] = [randomUUID(), randomUUID()];
        const { id: taskId } = yield* createTask(userId, { organizationId, name: "Mac commands" });
        yield* db
          .insert(conversations)
          .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
        yield* db.insert(agentTable).values({
          id,
          organizationId,
          userId,
          taskId,
          conversationId,
          prompt,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/api",
          idempotencyKey: randomUUID(),
        });

        return { id, conversationId };
      });

    const sendLine = (
      owner: string,
      conversationId: string,
      seq: number,
      sender?: {
        readonly kind: MessageSender;
        readonly userId?: string;
        readonly agentId?: string;
      },
      role: MessageRole = MESSAGE_ROLE.USER,
      metadata?: GitHubLineMetadata | SlackLineMetadata,
    ) =>
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.insert(messages).values({
          userId: owner,
          conversationId,
          seq,
          clientId: randomUUID(),
          role,
          parts: [],
          placedAt: yield* now,
          sender: sender?.kind ?? null,
          senderUserId: sender?.userId ?? null,
          senderAgentId: sender?.agentId ?? null,
          metadata: metadata ?? null,
        });
      });

    describe("the Mac command store", () => {
      it.effect(
        "a command is claimed and settled once, by its own account, and its result read by that account alone",
        () =>
          Effect.gen(function* () {
            const { owner, other } = yield* openAccounts;
            const since = yield* now;
            const queued = command();
            yield* queueMachineCommand(owner, queued);

            const claimedByOther = yield* claimMachineCommands(other, since, SHELL_ONLY);
            const settledByOther = yield* settleMachineCommand(other, queued.id, RESULT);
            const settledUnclaimed = yield* settleMachineCommand(owner, queued.id, RESULT);
            const claimed = yield* claimMachineCommands(owner, since, SHELL_ONLY);
            const claimedAgain = yield* claimMachineCommands(owner, since, SHELL_ONLY);
            const settled = yield* settleMachineCommand(owner, queued.id, RESULT);

            const settledAgain = yield* settleMachineCommand(owner, queued.id, {
              ...RESULT,
              exitCode: 1,
            });

            assert.deepEqual(claimedByOther, []);
            assert.equal(settledByOther, false, "another account settles nothing");
            assert.equal(settledUnclaimed, false, "nothing is settled before a Mac claims it");
            assert.deepEqual(claimed, [queued]);
            assert.deepEqual(claimedAgain, [], "a claimed command is not handed out twice");
            assert.equal(settled, true);
            assert.equal(settledAgain, false, "the first result stands");
            assert.deepEqual(yield* machineCommandResult(owner, queued.id), Option.some(RESULT));
            assert.deepEqual(yield* machineCommandResult(other, queued.id), Option.none());
          }),
      );

      it.effect(
        "a command queued for a device is claimed by that device alone, never by another account naming it",
        () =>
          Effect.gen(function* () {
            const { owner, other } = yield* openAccounts;
            const since = yield* now;

            const [laptop, studio, othersMac] = [
              yield* openDevice(owner, "Laptop"),
              yield* openDevice(owner, "Studio"),
              yield* openDevice(other, "Other's Mac"),
            ];

            const queued = command();
            const queuedForStudio = yield* queueMachineCommand(owner, queued, studio);
            const queuedForOthersMac = yield* queueMachineCommand(owner, command(), othersMac);
            const retired = yield* openDevice(owner, "Retired");

            yield* Database.use((db) =>
              db
                .update(device)
                .set({ removedAt: new Date(0) })
                .where(eq(device.id, retired)),
            );

            const queuedForRemoved = yield* queueMachineCommand(owner, command(), retired);

            const byOtherNamingIt = yield* claimMachineCommand(
              other,
              queued.id,
              since,
              SHELL_ONLY,
              studio,
            );

            const byOtherDevice = yield* claimMachineCommands(other, since, SHELL_ONLY, othersMac);
            const byAccountAlone = yield* claimMachineCommands(owner, since, SHELL_ONLY);

            const byAnotherOfTheirs = yield* claimMachineCommand(
              owner,
              queued.id,
              since,
              SHELL_ONLY,
              laptop,
            );

            const waitsForStudio = yield* machineCommandsWaiting(owner, since, SHELL_ONLY, studio);
            const byStudio = yield* claimMachineCommands(owner, since, SHELL_ONLY, studio);

            assert.equal(queuedForStudio, true);
            assert.equal(queuedForOthersMac, false, "nothing is queued for another account's Mac");
            assert.equal(queuedForRemoved, false, "nothing is queued for a removed Mac");
            assert.deepEqual(byOtherNamingIt, Option.none(), "another account claims nothing");
            assert.deepEqual(byOtherDevice, []);
            assert.deepEqual(byAccountAlone, [], "a Mac claiming as the account takes no device's");
            assert.deepEqual(byAnotherOfTheirs, Option.none(), "another Mac of theirs takes none");
            assert.equal(waitsForStudio, true);
            assert.deepEqual(byStudio, [queued]);
          }),
      );

      it.effect(
        "the machines a call may reach are the accounts' own, not removed, the one that listened last first",
        () =>
          Effect.gen(function* () {
            const { owner, other } = yield* openAccounts;

            const [quiet, heard, removed] = [
              yield* openDevice(owner, "Quiet"),
              yield* openDevice(owner, "Heard"),
              yield* openDevice(owner, "Removed"),
            ];

            yield* openDevice(other, "Other's Mac");
            yield* markMachineListening(owner, heard);
            yield* markMachineListening(owner, removed);

            yield* Database.use((db) =>
              db
                .update(device)
                .set({ removedAt: new Date(0) })
                .where(eq(device.id, removed)),
            );

            const machines = yield* commandMachinesOf([owner]);

            assert.deepEqual(
              machines.map((machine) => [machine.id, machine.seenAt === null]),
              [
                [heard, false],
                [quiet, true],
              ],
            );
          }),
      );

      it.effect("a Mac counts as listening from its read on, for its own account alone", () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const since = yield* now;

          const before = yield* macListeningSince(owner, since);
          yield* markMachineListening(owner);
          const after = yield* macListeningSince(owner, since);
          const forOther = yield* macListeningSince(other, since);

          assert.equal(before, false);
          assert.equal(after, true);
          assert.equal(forOther, false);
        }),
      );
    });
    describe("who has put words into an agent's conversation", () => {
      const people = Effect.gen(function* () {
        const { owner: starter, other: teammate } = yield* openAccounts;
        const workspace = yield* openWorkspace(starter);

        return { starter, teammate, workspace };
      });

      it.effect("an account reads nothing of a conversation that is not its own", () =>
        Effect.gen(function* () {
          const { starter, teammate, workspace } = yield* people;
          const agent = yield* openAgent(starter, workspace);
          yield* sendLine(starter, agent.conversationId, 1, {
            kind: MESSAGE_SENDER.MEMBER,
            userId: teammate,
          });
          const target = { userId: teammate, conversationId: agent.conversationId };
          assert.equal(yield* heardFromAnotherAccount(target), false);
        }),
      );
    });
  });

  describe("the machine ask store", () => {
    const SHELL: MachineAskSubject = { command: "git push" };

    const openDevice = (userId: string) =>
      Effect.gen(function* () {
        const id = randomUUID();
        yield* registerDevice(userId, { id, name: "Laptop", ...DEVICE_LAYOUT });

        yield* joinCommandDevice(userId, {
          deviceId: id,
          name: "Laptop",
          platform: DEVICE_LAYOUT.platform,
          arch: DEVICE_LAYOUT.arch,
          settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [] },
        });

        return id;
      });

    const claimedOn = (userId: string, deviceId: string, agentId?: string) =>
      Effect.gen(function* () {
        const since = new Date(yield* Clock.currentTimeMillis);

        const queued: MachineCommand = {
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.SHELL,
          command: "git push",
          timeoutSeconds: 60,
        };

        yield* queueMachineCommand(userId, queued, deviceId, agentId);
        yield* claimMachineCommand(
          userId,
          queued.id,
          since,
          [MACHINE_COMMAND_KIND.SHELL],
          deviceId,
        );

        return queued.id;
      });

    const asked = (
      userId: string,
      deviceId: string,
      subject: MachineAskSubject = SHELL,
      agentId?: string,
    ) =>
      Effect.gen(function* () {
        const id = yield* claimedOn(userId, deviceId, agentId);
        const posted = yield* postMachineAsk(userId, { id, deviceId, subject, windowSeconds: 300 });

        return { id, posted };
      });

    it.effect("a machine posts an ask only for a command it claimed, as its account's device", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const [laptop, othersMac] = [yield* openDevice(owner), yield* openDevice(other)];
        const claimed = yield* claimedOn(owner, laptop);
        const unclaimed = randomUUID();

        yield* queueMachineCommand(
          owner,
          { id: unclaimed, kind: MACHINE_COMMAND_KIND.SHELL, command: "ls", timeoutSeconds: 60 },
          laptop,
        );

        const post = (userId: string, id: string, deviceId: string) =>
          postMachineAsk(userId, { id, deviceId, subject: SHELL, windowSeconds: 300 });

        assert.equal((yield* post(owner, unclaimed, laptop)).stands, false);
        assert.equal((yield* post(other, claimed, othersMac)).stands, false, "nor another account");
        assert.equal((yield* post(owner, claimed, othersMac)).stands, false, "nor as theirs");
        assert.deepEqual(yield* post(owner, claimed, laptop), { stands: true });
        assert.deepEqual(yield* post(owner, claimed, laptop), { stands: true }, "a retry stands");
      }),
    );

    it.effect(
      "the first answer stands against later ones and the window's close, and only the owner answers or takes an ask down",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const laptop = yield* openDevice(owner);
          const { id } = yield* asked(owner, laptop);
          const deny = { decision: MACHINE_ASK_DECISION.DENY, note: "Use the staging remote" };
          const allowOnce = { id, decision: MACHINE_ASK_DECISION.ALLOW_ONCE };

          const byOther = yield* answerMachineAsk(other, allowOnce);
          const first = yield* answerMachineAsk(owner, { id, ...deny });
          const second = yield* answerMachineAsk(owner, allowOnce);
          const lapsed = yield* lapseMachineAsk(owner, id);
          yield* closeMachineAsk(other, id);
          const afterOthersClose = yield* answerMachineAsk(owner, allowOnce);
          yield* closeMachineAsk(owner, id);

          assert.equal(byOther, undefined, "another account answers nothing");
          assert.deepEqual(first?.answer, deny);
          assert.equal(first?.late, undefined, "in its window");
          assert.deepEqual(second, { answer: deny });
          assert.deepEqual(lapsed, deny, "a close after an answer is answered with it");
          assert.deepEqual(afterOthersClose?.answer, deny, "another account takes nothing down");
          assert.equal(yield* answerMachineAsk(owner, allowOnce), undefined, "a taken-down ask");
        }),
    );

    it.effect("an ask past its standing hour is never read and never grants, deleted or not", () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const laptop = yield* openDevice(owner);
        const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
        const { id } = yield* asked(owner, laptop, SHELL, agentId);
        const allowOnce = { id, decision: MACHINE_ASK_DECISION.ALLOW_ONCE };

        yield* lapseMachineAsk(owner, id);
        assert.ok((yield* answerMachineAsk(owner, allowOnce))?.late, "a late Allow once is kept");
        yield* TestClock.adjust(`${MACHINE_ASK_BOUNDS.STANDS_SECONDS + 1} seconds`);

        const { posted } = yield* asked(owner, laptop, SHELL, agentId);
        assert.deepEqual(posted, { stands: true }, "a later ask takes no grant from it");
        assert.equal(yield* answerMachineAsk(owner, allowOnce), undefined, "nor reads its answer");
      }),
    );
  });
});
