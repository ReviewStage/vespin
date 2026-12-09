import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, readlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { recordAgentSandboxBeat } from "@repo/database/models/agent-sandbox-holds";
import { SESSION_CLAIM } from "@repo/database/models/session-claims";
import { sessionClaimTable } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import {
  PUT_AWAY,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  type MemorySandbox,
  memorySandbox,
  sandboxRegistryOver,
} from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import {
  agentSandboxOf,
  openAgentSandbox,
  putAwaySandbox,
  recordedSandbox,
  recordedSandboxName,
  reopenedOf,
  SESSION_TAG,
  settledSandboxName,
} from "./agent-sandbox-open.js";
import { AgentImage, type AgentImageService } from "./coder-host/agent-image.js";
import { DRIVE_TO_DISK, ownDriveOf } from "./drive-era.js";

const PRODUCTION = memorySandbox().service;

const PROVIDER_ID = "sb_fixture0123";

const HELD_ELSEWHERE_UNTIL = new Date("2100-01-01T00:00:00Z");

const inProduction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.provideService(effect, SandboxRegistry, sandboxRegistryOver(PRODUCTION));

const openRecordedSandbox = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const sessionId = `wrun_${randomUUID()}`;
  const name = yield* inProduction(settledSandboxName(sessionId, agentId));

  return { sessionId, agentId, name };
});

const forkedFrom = (sourceId: string, snapshot: string) =>
  Effect.gen(function* () {
    const fork = yield* openRecordedSandbox;

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({ startedFrom: { agentId: sourceId, steps: 1, totalSteps: 1, snapshot } })
        .where(eq(agentTable.id, fork.agentId)),
    );

    return fork;
  });

const NO_BASE_IMAGE: AgentImageService = {
  ...fixtureAgentImage(),
  fromBase: () => () =>
    Effect.fail(new SandboxUnavailable({ retryable: false, detail: "no base image" })),
};

const reopened = (
  sandboxes: MemorySandbox,
  sessionId: string,
  image: AgentImageService = fixtureAgentImage(),
) =>
  Effect.gen(function* () {
    const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
    assert.ok(standing !== undefined);

    const { sandbox } = yield* openAgentSandbox(yield* reopenedOf(sessionId, standing));

    return sandbox;
  }).pipe(
    Effect.provideService(SandboxRegistry, sandboxes.registry),
    Effect.provideService(AgentImage, image),
  );

const run = promisify(execFile);

const STUBBED_MOUNT = {
  mountpoint: '#!/bin/sh\n[ ! -e "$2.unmounted" ]\n',
  umount: '#!/bin/sh\nfind "$2" -mindepth 1 -delete\n: > "$2.unmounted"\n',
} as const;

const KEPT_STATE = "kept";

const stubbedMount = (root: string) =>
  Effect.promise(async () => {
    const bin = join(root, "bin");
    await mkdir(join(root, "workspace"), { recursive: true });
    await mkdir(bin);

    for (const [name, script] of Object.entries(STUBBED_MOUNT)) {
      await writeFile(join(bin, name), script, { mode: 0o755 });
    }

    return memorySandbox({
      run: (command) => {
        if (command.ask.command !== "sudo" || !command.ask.args.includes(DRIVE_TO_DISK.MIGRATION)) {
          return undefined;
        }

        const [, , flag, script, name, workspace, kept, mark, mode] = command.ask.args;

        return (async () => {
          const ran = await run(
            "bash",
            [
              flag ?? "",
              script ?? "",
              name ?? "",
              ...[workspace, kept, mark].map((path) => join(root, path ?? "")),
              mode ?? "",
            ],
            { cwd: root, env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` } },
          );

          return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
        })();
      },
    });
  });

const mountedDrive = (root: string) =>
  Effect.tap(stubbedMount(root), () =>
    Effect.promise(async () => {
      await mkdir(join(root, "workspace", ".luke"), { recursive: true });
      await writeFile(join(root, "workspace", ".luke", "state"), KEPT_STATE);
    }),
  );

const standing = (path: string) =>
  Effect.promise(() =>
    access(path).then(
      () => true,
      () => false,
    ),
  );

const cutOffAfterUnmount = (root: string, marked: boolean) =>
  Effect.promise(async () => {
    const kept = join(root, DRIVE_TO_DISK.KEPT);
    await mkdir(join(kept, ".luke"), { recursive: true });
    await writeFile(join(kept, ".luke", "state"), KEPT_STATE);
    await writeFile(join(root, "workspace.unmounted"), "");

    if (marked) {
      await mkdir(dirname(join(root, DRIVE_TO_DISK.MARK)), { recursive: true });
      await writeFile(join(root, DRIVE_TO_DISK.MARK), "moved\n");
    }
  });

const keptState = (root: string) =>
  Effect.promise(() => readFile(join(root, "workspace", ".luke", "state"), "utf8"));

const putAway = (sandboxes: MemorySandbox, sessionId: string, name: string) =>
  Effect.gen(function* () {
    const standing = sandboxes.state.sandboxes.get(name);
    assert.ok(standing !== undefined);

    yield* putAwaySandbox(sandboxes.service, {
      name,
      running: standing.running,
      session: sessionId,
    });
  });

it.layer(getTestDB())("an agent's sandbox looked up by its session", (it) => {
  it.effect(
    "one made before its instance was recorded is found under the name it was made with, and recorded",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sessionId = `wrun_${randomUUID()}`;
        const digest = createHash("sha256").update(sessionId).digest("hex");
        const name = `agent-sandbox-${digest.slice(0, 32)}`;

        const [agent] = yield* Database.use((db) =>
          db
            .select({ conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId)),
        );

        assert.ok(agent !== undefined);

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtimeSessionId: sessionId })
            .where(eq(conversations.id, agent.conversationId)),
        );
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });

        const found = yield* agentSandboxOf(sandboxes.service, sessionId);

        assert.equal(found?.name, name);
        assert.equal(yield* inProduction(recordedSandboxName(sessionId)), name);
      }),
  );

  it.effect("opens nothing while another holds its session's claim", () =>
    Effect.gen(function* () {
      const { sessionId, agentId } = yield* openRecordedSandbox;
      yield* Database.use((db) =>
        db
          .insert(sessionClaimTable)
          .values({ sessionId, holder: randomUUID(), heldUntil: HELD_ELSEWHERE_UNTIL }),
      );
      const sandboxes = memorySandbox();

      const opening = yield* Effect.forkChild(
        Effect.flip(
          openAgentSandbox({ sessionId, agentId, tags: {}, vcpus: undefined }).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
            Effect.provideService(AgentImage, fixtureAgentImage()),
          ),
        ),
      );

      while (opening.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);
      const failure = yield* Fiber.join(opening);

      assert.deepEqual(
        { failure: failure._tag, made: sandboxes.state.sandboxes.size },
        { failure: "SandboxUnavailable", made: 0 },
      );
    }),
  );

  it.effect(
    "one recorded only by the label it was minted with is never asked of a provider that answers its own ids, and opens by creating",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const asked: string[] = [];

        const sandboxes = memorySandbox(
          {
            idOf: () => PROVIDER_ID,
            refuse: (call, id) => {
              if (call === MEMORY_CALL.GET) asked.push(id);

              return undefined;
            },
          },
          { ids: SANDBOX_IDS.OPAQUE },
        );

        assert.equal(yield* agentSandboxOf(sandboxes.service, sessionId), undefined);

        const { sandbox, created } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        assert.deepEqual([created, sandbox.name], [true, PROVIDER_ID]);
        assert.equal(asked.includes(name), false);
        assert.equal(
          yield* recordedSandboxName(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
          ),
          PROVIDER_ID,
        );
      }),
  );
});

it.layer(getTestDB())("an agent's sandbox put away at the end of its turn", (it) => {
  it.effect(
    "is saved as its own snapshot and deleted while the provider still reports it up, without waking it, opens again from that snapshot as a new sandbox recorded in its place, and keeps only the newest",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ snapshotLeaves: SANDBOX_STATUS.STOPPING });
        sandboxes.stand({ name });

        yield* putAway(sandboxes, sessionId, name);

        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.deepEqual(sandboxes.state.resumed, []);
        const first = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(first !== undefined);
        assert.equal(
          (yield* agentSandboxOf(sandboxes.service, sessionId))?.status,
          SANDBOX_STATUS.STOPPED,
        );

        const resumed = yield* reopened(sandboxes, sessionId);

        assert.notEqual(resumed.name, name);
        assert.equal(yield* inProduction(recordedSandboxName(sessionId)), resumed.name);
        assert.deepEqual(sandboxes.state.sandboxes.get(resumed.name)?.from, { snapshotId: first });

        yield* putAway(sandboxes, sessionId, resumed.name);

        const second = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(second !== undefined && second !== first);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [first]);
      }),
  );

  it.effect.each([
    {
      name: "a provider that pauses but keeps no snapshots",
      hooks: { keepsNoSnapshots: true, pauses: true },
      putAway: undefined,
    },
    {
      name: "an entry that keeps snapshots but prefers to pause",
      hooks: { pauses: true },
      putAway: PUT_AWAY.PAUSE,
    },
  ])(
    "on $name is paused with its record kept, and opens again as the same sandbox resumed before any base image is asked for",
    (row) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox(row.hooks, { putAway: row.putAway });
        sandboxes.stand({ name });

        yield* putAway(sandboxes, sessionId, name);

        const recorded = yield* inProduction(recordedSandbox(sessionId));

        assert.deepEqual(
          {
            status: sandboxes.state.sandboxes.get(name)?.status,
            name: recorded?.name,
            savedAs: recorded?.savedAs,
          },
          { status: SANDBOX_STATUS.STOPPED, name, savedAs: undefined },
        );

        const resumed = yield* reopened(sandboxes, sessionId, NO_BASE_IMAGE);

        assert.equal(resumed.name, name);
        assert.deepEqual(sandboxes.state.deleted, []);
      }),
  );

  it.effect(
    "on a provider that keeps snapshots and could also pause is saved and deleted, never paused",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true });
        sandboxes.stand({ name });

        yield* putAway(sandboxes, sessionId, name);

        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.ok((yield* inProduction(recordedSandbox(sessionId)))?.savedAs !== undefined);
      }),
  );

  it.effect(
    "one the provider put to sleep is read as running, so it is saved and deleted rather than left asleep",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ wakesOnUse: true });
        sandboxes.stand({ name, status: SANDBOX_STATUS.STOPPED });

        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);

        assert.equal(standing?.status, SANDBOX_STATUS.RUNNING);
        assert.ok(standing.running !== undefined);

        yield* putAwaySandbox(sandboxes.service, {
          name,
          running: standing.running,
          session: sessionId,
        });

        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.ok((yield* inProduction(recordedSandbox(sessionId)))?.savedAs !== undefined);
      }),
  );

  it.effect(
    "releases the snapshot it replaced only once the session's record names the new one",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const first = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        const resumed = yield* reopened(sandboxes, sessionId);
        const context = yield* Effect.context<DatabaseServices>();
        const heldWhenDeleted: [string | undefined, boolean][] = [];

        const watched: SandboxService = {
          ...sandboxes.service,
          deleteSnapshot: (snapshotId) =>
            Effect.andThen(
              inProduction(recordedSandbox(sessionId)).pipe(
                Effect.map((held) =>
                  heldWhenDeleted.push([
                    held?.savedAs,
                    sandboxes.state.sandboxes.has(resumed.name),
                  ]),
                ),
                Effect.provideContext(context),
              ),
              sandboxes.service.deleteSnapshot(snapshotId),
            ),
        };

        yield* putAwaySandbox(watched, { ...resumed, session: sessionId });

        const second = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(first !== undefined && second !== undefined && second !== first);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [first]);
        assert.deepEqual(heldWhenDeleted, [[second, false]]);
      }),
  );

  it.effect(
    "keeps it up when a chat beat lands during its snapshot, releasing only the new snapshot and leaving the session's record on the one before",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ snapshotLeaves: SANDBOX_STATUS.RUNNING });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const first = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        const resumed = yield* reopened(sandboxes, sessionId);
        const context = yield* Effect.context<DatabaseServices>();
        const beaten: boolean[] = [];

        const chatting: SandboxService = {
          ...sandboxes.service,
          snapshot: (target) =>
            Effect.tap(sandboxes.service.snapshot(target), () =>
              Clock.currentTimeMillis.pipe(
                Effect.flatMap((now) =>
                  recordAgentSandboxBeat(
                    resumed.name,
                    { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" },
                    new Date(now),
                  ),
                ),
                Effect.map((written) => beaten.push(written)),
                Effect.provideContext(context),
                Effect.orDie,
              ),
            ),
        };

        yield* putAwaySandbox(chatting, { ...resumed, session: sessionId });

        const dropped = sandboxes.state.snapshots.at(-1)?.id;
        assert.ok(first !== undefined && dropped !== undefined && dropped !== first);
        assert.deepEqual(beaten, [true]);
        assert.equal(sandboxes.state.sandboxes.get(resumed.name)?.status, SANDBOX_STATUS.RUNNING);
        assert.equal((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, first);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [dropped]);
      }),
  );

  it.effect(
    "whose snapshot expired fails the open as unavailable for good and forgets the snapshot",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const saved = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(saved !== undefined);
        sandboxes.state.goneSnapshots.add(saved);

        const failure = yield* Effect.flip(reopened(sandboxes, sessionId));

        assert.equal(failure._tag, "SandboxUnavailable");
        assert.equal("retryable" in failure && failure.retryable, false);
        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.equal((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, undefined);
      }),
  );

  it.effect(
    "one its provider reads as gone while it still stands is deleted when the open replaces it",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ unseen: (id) => id === name });
        sandboxes.stand({ name });

        const { sandbox, created } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        assert.deepEqual([created, sandbox.name === name], [true, false]);
        assert.equal(sandboxes.state.sandboxes.has(name), false);
      }),
  );

  it.effect(
    "keeps the snapshot a fork starts from past the source's next put-away, and releases it once the fork's own is saved",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const started = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(started !== undefined);
        const fork = yield* forkedFrom(agentId, started);

        const reopenedSource = yield* reopened(sandboxes, sessionId);
        yield* putAway(sandboxes, sessionId, reopenedSource.name);

        assert.equal(sandboxes.state.goneSnapshots.has(started), false);

        sandboxes.stand({ name: fork.name });
        yield* putAway(sandboxes, fork.sessionId, fork.name);

        assert.equal(sandboxes.state.goneSnapshots.has(started), true);
      }),
  );

  it.effect(
    "whose own drive is moved onto its disk links a bare .luke as .agent, as a launch would, and deletes the drive only once the snapshot after the move is recorded",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "own-drive-"));
        const sandboxes = yield* mountedDrive(root);
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        sandboxes.state.volumes.add(ownDriveOf(name));
        const context = yield* Effect.context<DatabaseServices>();
        const savedWhenDeleted: (string | undefined)[] = [];

        const watched: SandboxService = {
          ...sandboxes.service,
          deleteVolume: (volume) =>
            Effect.andThen(
              inProduction(recordedSandbox(sessionId)).pipe(
                Effect.map((held) => savedWhenDeleted.push(held?.savedAs)),
                Effect.provideContext(context),
              ),
              sandboxes.service.deleteVolume(volume),
            ),
        };

        const standing = sandboxes.state.sandboxes.get(name);
        assert.ok(standing !== undefined);

        yield* putAwaySandbox(watched, { name, running: standing.running, session: sessionId });

        const saved = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(saved !== undefined);
        assert.equal(
          yield* Effect.promise(() => readlink(join(root, "workspace", ".agent"))),
          ".luke",
        );
        assert.deepEqual(savedWhenDeleted, [saved]);
        assert.deepEqual(sandboxes.state.deletedVolumes, [ownDriveOf(name)]);
      }),
  );

  it.effect.each([
    { cut: "after the unmount", merged: false, marked: false },
    { cut: "after its mark but before the kept copy was cleared", merged: true, marked: true },
  ])(
    "whose move onto its disk was cut off $cut finishes it, so no repository is stranded and the drive goes",
    ({ merged, marked }, t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "cut-off-move-"));
        const sandboxes = yield* merged ? mountedDrive(root) : stubbedMount(root);
        const kept = join(root, DRIVE_TO_DISK.KEPT);
        yield* cutOffAfterUnmount(root, marked);
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        sandboxes.state.volumes.add(ownDriveOf(name));

        yield* putAway(sandboxes, sessionId, name);

        assert.deepEqual(
          [yield* keptState(root), yield* standing(kept), sandboxes.state.deletedVolumes],
          [KEPT_STATE, false, [ownDriveOf(name)]],
        );
      }),
  );

  it.effect(
    "opens again from its snapshot and deletes the drive its earlier name left, whose work the snapshot holds",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        sandboxes.state.volumes.add(ownDriveOf(name));
        yield* putAway(sandboxes, sessionId, name);

        assert.deepEqual(sandboxes.state.deletedVolumes, []);

        const resumed = yield* reopened(sandboxes, sessionId);

        assert.deepEqual(sandboxes.state.sandboxes.get(resumed.name)?.mounts, {});
        assert.deepEqual(sandboxes.state.deletedVolumes, [ownDriveOf(name)]);
      }),
  );

  it.effect(
    "whose own drive could not be moved onto its disk takes no snapshot and keeps its sandbox and its drive",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;

        const sandboxes = memorySandbox({
          run: (command) =>
            command.ask.command === "sudo" && command.ask.args.includes(DRIVE_TO_DISK.MIGRATION)
              ? { exitCode: 1, stdout: "", stderr: "umount: target is busy" }
              : undefined,
        });

        sandboxes.stand({ name, tags: { sessionId, agentId } });
        sandboxes.state.volumes.add(ownDriveOf(name));

        const failure = yield* Effect.flip(putAway(sandboxes, sessionId, name));

        assert.equal(failure._tag, "SandboxUnavailable");
        assert.equal(sandboxes.state.snapshots.length, 0);
        assert.equal(sandboxes.state.sandboxes.has(name), true);
        assert.equal((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, undefined);
        assert.deepEqual(sandboxes.state.deletedVolumes, []);
      }),
  );
});

it.layer(getTestDB())("a drive-era agent's sandbox stopped before the move to disk", (it) => {
  it.effect(
    "whose move was cut off after the unmount, still running, has the move finished by the next open rather than opening half-moved",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "running-cut-off-"));
        const sandboxes = yield* stubbedMount(root);
        yield* cutOffAfterUnmount(root, false);
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        sandboxes.state.volumes.add(ownDriveOf(name));

        const opened = yield* reopened(sandboxes, sessionId);

        assert.deepEqual(
          [opened.name, yield* keptState(root), yield* standing(join(root, DRIVE_TO_DISK.KEPT))],
          [name, KEPT_STATE, false],
        );
        assert.deepEqual(sandboxes.state.deletedVolumes, []);
      }),
  );

  it.effect(
    "whose recorded sandbox is gone opens on its own drive even when a workspace seed is offered, so its work is not replaced by the seed",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "seeded-drive-era-"));
        const sandboxes = yield* mountedDrive(root);
        sandboxes.state.volumes.add(ownDriveOf(name));

        const seed = yield* sandboxes.service.snapshot(
          sandboxes.stand({ name: "seed-build" }).name,
        );

        const { sandbox } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: { [SESSION_TAG]: sessionId },
          vcpus: undefined,
          snapshot: { snapshotId: seed },
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        assert.deepEqual(sandboxes.state.sandboxes.get(sandbox.name)?.mounts, {
          "/workspace": ownDriveOf(name),
        });
        assert.equal(yield* keptState(root), KEPT_STATE);
      }),
  );

  it.effect(
    "opens again on its own drive at /workspace, with its work intact and moved onto the new sandbox's disk, keeping the drive until a snapshot is recorded",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "stopped-drive-era-"));
        const sandboxes = yield* mountedDrive(root);
        sandboxes.stand({ name, tags: { sessionId, agentId }, status: SANDBOX_STATUS.STOPPED });
        sandboxes.state.volumes.add(ownDriveOf(name));

        const opened = yield* reopened(sandboxes, sessionId);

        assert.deepEqual(sandboxes.state.sandboxes.get(opened.name)?.mounts, {
          "/workspace": ownDriveOf(name),
        });
        assert.equal(yield* keptState(root), KEPT_STATE);
        assert.equal(
          yield* Effect.promise(() => readlink(join(root, "workspace", ".agent"))),
          ".luke",
        );
        assert.deepEqual(sandboxes.state.deletedVolumes, []);
      }),
  );
});
