import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { access, mkdir, readFile, readlink, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { recordAgentSandboxBeat } from "@repo/database/models/agent-sandbox-holds";
import {
  deletePendingAgentSandboxes,
  recordAgentSandboxOpen,
} from "@repo/database/models/agent-sandboxes";
import {
  forgetSessionSandbox,
  markSessionSnapshotTaking,
  recordSessionSnapshotTakingId,
  sessionSnapshotTakingOf,
  takingSessionSandboxes,
} from "@repo/database/models/agent-session-sandboxes";
import { SESSION_CLAIM } from "@repo/database/models/session-claims";
import { sessionClaimTable } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  PUT_AWAY,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
  SNAPSHOT_PROGRESS,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  MEMORY_PROVIDER,
  type MemorySandbox,
  memorySandbox,
  memorySnapshotExpiry,
  sandboxRegistryOver,
} from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Deferred, Duration, Effect, Exit, Fiber, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { UsageQueues } from "../billing/usage-queues.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { boxShellToolsOnPath } from "../testing/box-shell-tools.js";
import {
  agentSandboxOf,
  openAgentSandbox,
  putAwayDeleteRetried,
  putAwayResumed,
  putAwaySandbox,
  putAwaySnapshotOf,
  recordedSandbox,
  recordedSandboxName,
  recordedSandboxRunning,
  reopenedOf,
  SESSION_TAG,
  settledSandboxName,
  withNoSnapshotTaking,
} from "./agent-sandbox-open.js";
import { AgentImage, type AgentImageService } from "./coder-host/agent-image.js";
import { DRIVE_TO_DISK, ownDriveOf } from "./drive-era.js";
import { githubCredentialSetup } from "./github-credential.js";
import { listedState } from "./machine/sandbox-state.js";
import { homeOf } from "./sandbox-home.js";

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
        .set({
          startedFrom: {
            agentId: sourceId,
            steps: 1,
            totalSteps: 1,
            snapshot,
            snapshotProvider: MEMORY_PROVIDER,
          },
        })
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

const HOME_FILES = {
  AGENT: {
    "agent/.agent/port-proxy/route-token": "route-token-fixture",
    "agent/.agent/port-proxy/route-token.staged-1f2e": "route-token-fixture",
    "agent/.config/vespin/git-credential-token": "Authorization: Bearer box-fixture",
    "agent/.config/vespin/gh-login": "ghs_login_fixture",
    "agent/.config/vespin/github-token": "ghs_legacy_fixture",
    "agent/.config/vespin/github.gitconfig": "[http]\n\textraheader = Authorization: Basic fixture",
    "agent/.config/gh/hosts.yml": "github.com:\n    oauth_token: ghs_gh_fixture",
    "agent/.gemini/antigravity-cli/antigravity-oauth-token": "agy-token-fixture",
    "agent/.gemini/antigravity-cli/cache/acp-auth-state.json": "{}",
    "agent/.gemini/antigravity-cli/mcp_oauth_tokens.json": "{}",
    "agent/.config/antigravity/plugin-secrets.json": "{}",
  },
  DEFAULT: {
    "default/.agent/port-proxy/bearer": "proxy-bearer-fixture",
    "default/.agent/port-proxy/bearer.staged-1f2e": "proxy-bearer-fixture",
    "default/.agent/port-proxy/route-token": "route-token-fixture",
    "default/.agent/port-proxy/route-token.staged-1f2e": "route-token-fixture",
    "default/.config/vespin/git-credential-token": "Authorization: Bearer box-fixture",
    "default/.config/gh/hosts.yml": "github.com:\n    oauth_token: ghs_gh_fixture",
  },
  KEPT: {
    "agent/.config/vespin/git-credential": "helper script",
    "agent/.gitconfig": "[user]\n\tname = Fixture",
    "agent/work/notes.md": "kept",
    "default/.agent/port-proxy/proxy.log": "kept",
  },
  BARRIER: [
    "agent/.config/vespin/credentials-sealed",
    "agent/.config/vespin/credentials.lock",
    "default/.config/vespin/credentials-sealed",
    "default/.config/vespin/credentials.lock",
  ],
} as const;

const SNAPSHOT_FILES = [...Object.keys(HOME_FILES.KEPT), ...HOME_FILES.BARRIER].toSorted();

const GH_STORING_LOGIN = [
  "#!/bin/sh",
  '[ "$1 $2" = "auth login" ] || exit 1',
  'mkdir -p "$HOME/.config/gh" && cat > "$HOME/.config/gh/hosts.yml"',
].join("\n");

const CURL_IN_FLIGHT = [
  "#!/bin/sh",
  "cat > /dev/null",
  "printf 'username=x-access-token\\npassword=ghs_in_flight\\n'",
].join("\n");

const IN_FLIGHT_HELPER = githubCredentialSetup(
  {
    token: Redacted.make("ghs_launch_fixture"),
    fullName: "Acme/Relay",
    access: { kind: GITHUB_ACCESS.APP },
  },
  { url: "https://app.test/api/agents/git-credential", token: Redacted.make("box-fixture") },
).files.find((file) => file.path === ".config/vespin/git-credential")?.contents;

const filesUnder = (root: string): string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .toSorted();

const helperAnsweredIn = (home: string, bin: string) => {
  assert.ok(IN_FLIGHT_HELPER);
  writeFileSync(join(home, ".config/vespin/git-credential"), Redacted.value(IN_FLIGHT_HELPER));
  execFileSync("sh", [join(home, ".config/vespin/git-credential"), "get"], {
    input: "protocol=https\nhost=github.com\npath=Acme/Relay.git\n\n",
    env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH ?? ""}` },
  });
};

const BOX_SCRIPT_MARKS: ReadonlySet<string> = new Set([
  "credentials-cleared",
  "credentials-unsealed",
]);

const SNAPSHOT_TIMED_OUT = { status: 504, message: "the snapshot timed out" } as const;

interface CredentialHomesOptions {
  readonly inFlight?: boolean;
  readonly snapshotRefused?: boolean;
}

const credentialHomes = (
  root: string,
  { inFlight, snapshotRefused }: CredentialHomesOptions = {},
) =>
  Effect.promise(async () => {
    boxShellToolsOnPath();
    const homes = join(root, "homes");
    const bin = join(root, "bin");
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, "gh"), GH_STORING_LOGIN, { mode: 0o755 });
    await writeFile(join(bin, "curl"), CURL_IN_FLIGHT, { mode: 0o755 });

    for (const [path, contents] of Object.entries({
      ...HOME_FILES.AGENT,
      ...HOME_FILES.DEFAULT,
      ...HOME_FILES.KEPT,
    })) {
      await mkdir(dirname(join(homes, path)), { recursive: true });
      await writeFile(join(homes, path), contents);
    }

    const atSnapshot: string[][] = [];

    const sandboxes = memorySandbox({
      run: (command) => {
        const { args } = command.ask;
        const at = args.indexOf("-c");

        if (!BOX_SCRIPT_MARKS.has(args[at + 2] ?? "")) return undefined;
        const home = join(homes, command.ask.command === "sudo" ? "agent" : "default");

        return run("bash", args.slice(at), {
          env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH ?? ""}` },
        }).then(
          (ran) => ({ exitCode: 0, stdout: ran.stdout, stderr: ran.stderr }),
          (failure: { code?: number }) => ({ exitCode: failure.code ?? 1, stdout: "", stderr: "" }),
        );
      },
      refuse: (call) => {
        if (call !== MEMORY_CALL.SNAPSHOT) return undefined;

        if (inFlight) helperAnsweredIn(join(homes, "agent"), bin);

        atSnapshot.push(filesUnder(homes));

        return snapshotRefused ? SNAPSHOT_TIMED_OUT : undefined;
      },
    });

    return { sandboxes, atSnapshot };
  });

const takenUnrecorded = (sandboxes: MemorySandbox, sessionId: string, name: string) =>
  Effect.gen(function* () {
    const standing = sandboxes.state.sandboxes.get(name);
    assert.ok(standing !== undefined);
    const taking = { sessionId, source: randomUUID() };
    const at = new Date(yield* Clock.currentTimeMillis);
    assert.equal(yield* markSessionSnapshotTaking(taking, name, at), true);

    const { id: snapshotId } = yield* sandboxes.service.snapshotStarted(
      { name, running: standing.running },
      taking.source,
    );

    yield* recordSessionSnapshotTakingId(taking, snapshotId);

    return snapshotId;
  });

const putAway = (
  sandboxes: MemorySandbox,
  sessionId: string,
  name: string,
  api: SandboxService = sandboxes.service,
) =>
  Effect.gen(function* () {
    const standing = sandboxes.state.sandboxes.get(name);
    assert.ok(standing !== undefined);

    yield* putAwaySandbox(api, {
      name,
      running: standing.running,
      session: sessionId,
    }).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));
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
          openAgentSandbox({
            sessionId,
            agentId,
            tags: {},
            vcpus: undefined,
            provider: undefined,
          }).pipe(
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
          provider: undefined,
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

  it.effect(
    "deletes the box and fails for good when its agent is deleted while the provider makes it",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId } = yield* openRecordedSandbox;
        const database = yield* Effect.context<DatabaseServices>();

        const sandboxes = memorySandbox({ idOf: () => PROVIDER_ID }, { ids: SANDBOX_IDS.OPAQUE });

        const deletedMeanwhile: SandboxService = {
          ...sandboxes.service,
          getOrCreate: (ask) =>
            Effect.tap(sandboxes.service.getOrCreate(ask), () =>
              Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, agentId))).pipe(
                Effect.provideContext(database),
                Effect.orDie,
              ),
            ),
        };

        const refused = yield* Effect.flip(
          openAgentSandbox({
            sessionId,
            agentId,
            tags: {},
            vcpus: undefined,
            provider: undefined,
          }).pipe(
            Effect.provideService(SandboxRegistry, sandboxRegistryOver(deletedMeanwhile)),
            Effect.provideService(AgentImage, fixtureAgentImage()),
          ),
        );

        assert.ok(refused instanceof SandboxUnavailable);
        expect(refused.retryable).toBe(false);
        expect(sandboxes.state.made.map(({ name }) => name)).toEqual([PROVIDER_ID]);
        expect(sandboxes.state.sandboxes.has(PROVIDER_ID)).toBe(false);
      }),
  );

  it.effect(
    "deletes the box it made when its usage check cannot be booked, before its session names it, and the next open makes another",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId } = yield* openRecordedSandbox;
        const ids = [PROVIDER_ID, "sb_fixture4567"];

        const sandboxes = memorySandbox(
          { idOf: () => ids[sandboxes.state.made.length] ?? PROVIDER_ID },
          { ids: SANDBOX_IDS.OPAQUE },
        );

        const open = openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
          provider: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        const refused = yield* Effect.exit(
          Effect.provideService(open, UsageQueues, {
            check: () => Effect.void,
            book: () => Effect.die(new Error("usage check not published")),
          }),
        );

        assert.equal(refused._tag, "Failure");
        assert.deepEqual([...sandboxes.state.sandboxes.keys()], []);
        assert.notEqual(
          yield* recordedSandboxName(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
          ),
          PROVIDER_ID,
        );

        const { sandbox, created } = yield* open;

        assert.equal(created, true);
        assert.deepEqual([...sandboxes.state.sandboxes.keys()], [sandbox.name]);
      }),
  );

  it.effect(
    "created for a caller that does not resolve its host name itself, adds that name to the box's hosts before handing it back",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();

        const { created } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
          provider: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        const hostsWritten = sandboxes.state.commands.some(({ ask }) =>
          ask.args.some((arg) => arg.includes("/etc/hosts")),
        );

        expect({ created, hostsWritten }).toEqual({ created: true, hostsWritten: true });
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

  it.effect(
    "takes its snapshot only once no credential file is left in the agent's home or the sandbox user's, and keeps every other file",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "credentials-"));
        const { sandboxes, atSnapshot } = yield* credentialHomes(root);
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        yield* putAway(sandboxes, sessionId, name);

        assert.deepEqual(atSnapshot, [SNAPSHOT_FILES]);
        assert.notEqual((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, undefined);
      }),
  );

  it.effect("takes no snapshot when sudo's log was not cleared", () =>
    Effect.gen(function* () {
      const { sessionId, name } = yield* openRecordedSandbox;

      const sandboxes = memorySandbox({
        run: ({ ask }) =>
          ask.args.includes("sudo-log-cleared")
            ? { exitCode: 1, stdout: "", stderr: "" }
            : undefined,
      });

      sandboxes.stand({ name });

      yield* Effect.flip(putAway(sandboxes, sessionId, name));

      assert.deepEqual(sandboxes.state.snapshots, []);
    }),
  );

  for (const journald of ["running", "stopped", "stopped and its folders unreadable"] as const) {
    const unreadable = journald.endsWith("unreadable");

    it.effect(`takes no snapshot with sudo's log in it, with journald ${journald}`, (t) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "sudo-log-"));
        const bin = join(root, "bin");
        const folders = [join(root, "disk"), join(root, "memory")] as const;

        yield* Effect.promise(async () => {
          for (const folder of [bin, ...folders]) await mkdir(folder);
          const active = journald === "running" ? 0 : 3;

          for (const [tool, script] of Object.entries({
            systemctl: `exit ${active}`,
            journalctl: `[ "$1" != --rotate ] || { cd '${folders[1]}' && mv system.journal system@1.journal && echo new > system.journal; }`,
            ...(unreadable ? { find: "exit 1" } : undefined),
            shred: 'while [ "$1" != -- ]; do shift; done; shift; rm -- "$@"',
          })) {
            await writeFile(join(bin, tool), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
          }

          for (const folder of folders) await writeFile(join(folder, "system.journal"), "sudo");
        });

        const sandboxes = memorySandbox({
          run: ({ ask: { args } }) => {
            const mark = args.indexOf("sudo-log-cleared");

            if (mark === -1) return undefined;

            return run("bash", [...args.slice(args.indexOf("-c"), mark + 1), ...folders], {
              env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
            }).then(
              ({ stdout, stderr }) => ({ exitCode: 0, stdout, stderr }),
              () => ({ exitCode: 1, stdout: "", stderr: "" }),
            );
          },
        });

        sandboxes.stand({ name });
        const put = yield* Effect.exit(putAway(sandboxes, sessionId, name));

        assert.equal(Exit.isSuccess(put), !unreadable);
        assert.equal(sandboxes.state.snapshots.length, unreadable ? 0 : 1);

        if (unreadable) return;

        const left = yield* Effect.promise(() =>
          Promise.all(
            filesUnder(root)
              .filter((path) => path.endsWith(".journal"))
              .map((path) => readFile(join(root, path), "utf8")),
          ),
        );

        assert.deepEqual(left, journald === "running" ? ["new\n"] : []);
        assert.equal(sandboxes.state.snapshots.length, 1);
      }),
    );
  }

  it.effect(
    "leaves its credential seal standing when its snapshot fails, since the provider may still be capturing the disk",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "credentials-refused-"));
        const { sandboxes } = yield* credentialHomes(root, { snapshotRefused: true });
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        yield* Effect.flip(putAway(sandboxes, sessionId, name));

        assert.deepEqual(
          filesUnder(join(root, "homes")).filter((path) => path.endsWith("credentials-sealed")),
          ["agent/.config/vespin/credentials-sealed", "default/.config/vespin/credentials-sealed"],
        );
      }),
  );

  it.effect(
    "keeps out of its snapshot the gh sign-in a git credential ask in flight writes after the clear",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "credentials-in-flight-"));
        const { sandboxes, atSnapshot } = yield* credentialHomes(root, { inFlight: true });
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        yield* putAway(sandboxes, sessionId, name);

        assert.deepEqual(atSnapshot, [SNAPSHOT_FILES]);
      }),
  );

  it.effect.each([
    {
      name: "a provider that pauses but keeps no snapshots",
      hooks: { keepsNoSnapshots: true, pauses: true },
      putAway: undefined,
    },
    {
      name: "a provider that pauses and keeps snapshots too, with no preference",
      hooks: { pauses: true },
      putAway: undefined,
    },
  ])(
    "on $name is paused with its record kept, and opens again as the same sandbox resumed before any base image is asked for, its usage check booked",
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

        const booked: string[] = [];

        const resumed = yield* reopened(sandboxes, sessionId, NO_BASE_IMAGE).pipe(
          Effect.provideService(UsageQueues, {
            check: () => Effect.void,
            book: ({ sandboxName }) => Effect.sync(() => void booked.push(sandboxName)),
          }),
        );

        assert.equal(resumed.name, name);
        assert.deepEqual(booked, [name]);
        assert.deepEqual(sandboxes.state.deleted, []);
      }),
  );

  it.effect(
    "saved as a snapshot before its provider paused opens again from that snapshot, never resumed",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true });
        sandboxes.stand({ name });
        const snapshotting = { ...sandboxes.service, putAway: Effect.succeed(PUT_AWAY.SNAPSHOT) };

        yield* putAway(sandboxes, sessionId, name, snapshotting);
        const savedAs = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(savedAs !== undefined);

        const reopenedSandbox = yield* reopened(sandboxes, sessionId);

        assert.deepEqual(
          {
            from: sandboxes.state.sandboxes.get(reopenedSandbox.name)?.from,
            resumed: sandboxes.state.resumed,
          },
          { from: { snapshotId: savedAs }, resumed: [] },
        );
      }),
  );

  it.effect.each([
    { provider: "one that snapshots", hooks: {} },
    { provider: "one that pauses", hooks: { pauses: true } },
  ])(
    "on $provider, takes no snapshot and no pause while its session's claim is held, leaving the sandbox up and refusing the put-away",
    ({ hooks }) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox(hooks);
        sandboxes.stand({ name });
        yield* Database.use((db) =>
          db
            .insert(sessionClaimTable)
            .values({ sessionId, holder: randomUUID(), heldUntil: HELD_ELSEWHERE_UNTIL }),
        );

        const putting = yield* Effect.forkChild(Effect.exit(putAway(sandboxes, sessionId, name)));

        while (putting.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);
        const ended = yield* Fiber.join(putting);

        assert.deepEqual(
          {
            failed: Exit.isFailure(ended),
            snapshots: sandboxes.state.snapshots.length,
            status: sandboxes.state.sandboxes.get(name)?.status,
          },
          { failed: true, snapshots: 0, status: SANDBOX_STATUS.RUNNING },
        );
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

        yield* putAwaySandbox(watched, { ...resumed, session: sessionId }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        );

        const second = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        assert.ok(first !== undefined && second !== undefined && second !== first);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [first]);
        assert.deepEqual(heldWhenDeleted, [[second, false]]);
      }),
  );

  it.effect(
    "whose delete the provider refuses fails, and still releases the snapshot it replaced",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const refusing = { destroy: false };

        const sandboxes = memorySandbox({
          refuse: (call) =>
            call === MEMORY_CALL.DESTROY && refusing.destroy
              ? { status: 500, message: "try later" }
              : undefined,
        });

        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const first = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        const resumed = yield* reopened(sandboxes, sessionId);
        refusing.destroy = true;

        const failure = yield* Effect.flip(putAway(sandboxes, sessionId, resumed.name));

        assert.ok(first !== undefined);
        assert.equal(failure._tag, "SandboxUnavailable");
        assert.deepEqual([...sandboxes.state.goneSnapshots], [first]);
      }),
  );

  it.effect.each([
    {
      name: "one whose snapshot stops it, though its provider still reads it running,",
      hooks: { snapshotLeaves: SANDBOX_STATUS.RUNNING },
    },
    {
      name: "one whose snapshot keeps it running",
      hooks: { snapshotKeepsSource: true },
    },
  ])(
    "$name is put away though a chat beat lands during its snapshot, and releases the one before",
    (row) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox(row.hooks);
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const first = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
        const resumed = yield* reopened(sandboxes, sessionId);
        const context = yield* Effect.context<DatabaseServices>();

        const chatting: SandboxService = {
          ...sandboxes.service,
          snapshotStarted: (target, source) =>
            Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
              Clock.currentTimeMillis.pipe(
                Effect.flatMap((now) =>
                  recordAgentSandboxBeat(
                    resumed.name,
                    { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" },
                    new Date(now),
                  ),
                ),
                Effect.provideContext(context),
                Effect.orDie,
              ),
            ),
        };

        yield* putAwaySandbox(chatting, { ...resumed, session: sessionId }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        );

        const taken = sandboxes.state.snapshots.at(-1)?.id;
        const recorded = yield* inProduction(recordedSandbox(sessionId));
        assert.ok(first !== undefined && taken !== undefined && taken !== first);
        assert.deepEqual(
          {
            standing: sandboxes.state.sandboxes.has(resumed.name),
            savedAs: recorded?.savedAs,
            deleted: recorded?.deleted,
            gone: [...sandboxes.state.goneSnapshots],
          },
          { standing: false, savedAs: taken, deleted: true, gone: [first] },
        );
      }),
  );

  it.effect("keeps the snapshot it took when recording it fails once, and records it", () =>
    Effect.gen(function* () {
      const { sessionId, name } = yield* openRecordedSandbox;
      const sandboxes = memorySandbox();
      sandboxes.stand({ name });
      const client = yield* SqlClient.SqlClient;
      const taken = { done: false, failed: false };
      const failed = yield* Deferred.make<void>();

      const flaky: SqlClient.SqlClient = Object.setPrototypeOf(
        Object.assign((...statement: Parameters<SqlClient.SqlClient>) => client(...statement), {
          withTransaction: <A, E, R>(transaction: Effect.Effect<A, E, R>) => {
            if (!taken.done || taken.failed) return client.withTransaction(transaction);
            taken.failed = true;

            return Effect.andThen(
              Deferred.succeed(failed, undefined),
              Effect.fail(
                new SqlError({
                  reason: new UnknownError({ cause: new Error("reset"), message: "reset" }),
                }),
              ),
            );
          },
        }),
        client,
      );

      const snapshotting: SandboxService = {
        ...sandboxes.service,
        snapshotStarted: (target, source) =>
          Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
            Effect.sync(() => {
              taken.done = true;
            }),
          ),
      };

      const fiber = yield* putAway(sandboxes, sessionId, name, snapshotting).pipe(
        Effect.provideService(SqlClient.SqlClient, flaky),
        Effect.forkChild,
      );

      yield* Deferred.await(failed);
      yield* TestClock.adjust(Duration.minutes(1));
      yield* Fiber.join(fiber);

      const saved = sandboxes.state.snapshots.at(-1)?.id;
      assert.ok(saved !== undefined);
      assert.deepEqual(
        {
          savedAs: (yield* inProduction(recordedSandbox(sessionId)))?.savedAs,
          gone: [...sandboxes.state.goneSnapshots],
        },
        { savedAs: saved, gone: [] },
      );
    }),
  );

  it.effect("interrupted while its snapshot runs still records the snapshot", () =>
    Effect.gen(function* () {
      const { sessionId, name } = yield* openRecordedSandbox;
      const sandboxes = memorySandbox();
      sandboxes.stand({ name });
      const started = yield* Deferred.make<void>();
      const finish = yield* Deferred.make<void>();

      const slow: SandboxService = {
        ...sandboxes.service,
        snapshotStarted: (target, source) =>
          Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
            Effect.andThen(Deferred.succeed(started, undefined), Deferred.await(finish)),
          ),
      };

      const fiber = yield* Effect.forkChild(putAway(sandboxes, sessionId, name, slow));

      yield* Deferred.await(started);
      fiber.interruptUnsafe();
      yield* Deferred.succeed(finish, undefined);
      yield* Fiber.await(fiber);

      const saved = sandboxes.state.snapshots.at(-1)?.id;
      assert.ok(saved !== undefined);
      assert.equal((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, saved);
      assert.equal(sandboxes.state.goneSnapshots.has(saved), false);
    }),
  );

  it.effect.each([
    { name: "a session put away before", putAwayBefore: true },
    { name: "a session's first put-away", putAwayBefore: false },
  ])(
    "an open that read $name opens from the snapshot a racing put-away took and has not recorded yet",
    (row) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });

        if (row.putAwayBefore) yield* putAway(sandboxes, sessionId, name);
        const resumed = row.putAwayBefore ? yield* reopened(sandboxes, sessionId) : { name };
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const taken = yield* Deferred.make<void>();
        const finish = yield* Deferred.make<void>();

        const slow: SandboxService = {
          ...sandboxes.service,
          snapshotStarted: (target, source) =>
            Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
              Effect.andThen(Deferred.succeed(taken, undefined), Deferred.await(finish)),
            ),
        };

        const putting = yield* Effect.forkChild(putAway(sandboxes, sessionId, resumed.name, slow));
        yield* Deferred.await(taken);

        const { sandbox } = yield* openAgentSandbox(of).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        yield* Deferred.succeed(finish, undefined);
        yield* Fiber.join(putting);
        const saved = sandboxes.state.snapshots.at(-1)?.id;
        assert.ok(saved !== undefined);

        assert.deepEqual(
          {
            from: sandboxes.state.sandboxes.get(sandbox.name)?.from,
            savedAs: (yield* inProduction(recordedSandbox(sessionId)))?.savedAs,
            gone: sandboxes.state.goneSnapshots.has(saved),
          },
          { from: { snapshotId: saved }, savedAs: saved, gone: false },
        );
      }),
  );

  it.effect(
    "an open while a put-away deletes the sandbox its snapshot kept running opens anew from that snapshot",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ snapshotKeepsSource: true });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const resumed = yield* reopened(sandboxes, sessionId);
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const deleting = yield* Deferred.make<void>();
        const finish = yield* Deferred.make<void>();

        const slow: SandboxService = {
          ...sandboxes.service,
          delete: (target) =>
            Effect.andThen(
              Effect.andThen(Deferred.succeed(deleting, undefined), Deferred.await(finish)),
              sandboxes.service.delete(target),
            ),
        };

        const putting = yield* Effect.forkChild(putAway(sandboxes, sessionId, resumed.name, slow));
        yield* Deferred.await(deleting);

        const { sandbox } = yield* openAgentSandbox(of).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        yield* Deferred.succeed(finish, undefined);
        yield* Fiber.join(putting);
        const saved = sandboxes.state.snapshots.at(-1)?.id;
        assert.ok(saved !== undefined);

        assert.deepEqual(
          {
            reused: sandbox.name === resumed.name,
            from: sandboxes.state.sandboxes.get(sandbox.name)?.from,
            standing: sandboxes.state.sandboxes.has(sandbox.name),
          },
          { reused: false, from: { snapshotId: saved }, standing: true },
        );
      }),
  );

  it.effect(
    "a put-away whose session is forgotten during its snapshot releases that snapshot",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        const context = yield* Effect.context<DatabaseServices>();

        const forgetting: SandboxService = {
          ...sandboxes.service,
          snapshotStarted: (target, source) =>
            Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
              forgetSessionSandbox(sessionId, name).pipe(
                Effect.provideContext(context),
                Effect.orDie,
              ),
            ),
        };

        yield* putAway(sandboxes, sessionId, name, forgetting);
        const taken = sandboxes.state.snapshots.at(-1)?.id;
        assert.ok(taken !== undefined);

        assert.equal(sandboxes.state.goneSnapshots.has(taken), true);
      }),
  );

  it.effect(
    "a command in a sandbox whose put-away's snapshot is marked meets the sandbox ending",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);

        yield* markSessionSnapshotTaking(
          { sessionId, source: randomUUID() },
          name,
          new Date(yield* Clock.currentTimeMillis),
        );

        const met = yield* recordedSandboxRunning(sandboxes.service, sessionId, standing).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.flip,
        );

        assert.equal(met._tag, "SandboxEnding");
      }),
  );

  it.effect.each([SANDBOX_STATUS.STARTING, SANDBOX_STATUS.STOPPING])(
    "a command in a paused sandbox read as %s waits for its resume",
    (status) =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true });
        sandboxes.stand({ name, status: SANDBOX_STATUS.STOPPED });
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);

        const running = yield* recordedSandboxRunning(sandboxes.service, sessionId, {
          ...standing,
          status,
          state: listedState({ status }),
        }).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

        assert.equal(running?.name, name);
      }),
  );

  it.effect(
    "an open that finishes a put-away keeps the snapshot it recorded when its own open then fails",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        let creating = true;

        const sandboxes = memorySandbox({
          refuse: (call) =>
            call === MEMORY_CALL.CREATE && !creating
              ? { status: 500, message: "the create failed" }
              : undefined,
        });

        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const resumed = yield* reopened(sandboxes, sessionId);
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const taken = yield* takenUnrecorded(sandboxes, sessionId, resumed.name);
        creating = false;

        yield* Effect.flip(
          openAgentSandbox(of).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
            Effect.provideService(AgentImage, fixtureAgentImage()),
          ),
        );

        assert.deepEqual(
          {
            savedAs: (yield* inProduction(recordedSandbox(sessionId)))?.savedAs,
            gone: sandboxes.state.goneSnapshots.has(taken),
          },
          { savedAs: taken, gone: false },
        );
      }),
  );

  it.effect(
    "an open finishes no put-away while another holds its session's claim, and finishes it once let go",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const resumed = yield* reopened(sandboxes, sessionId);
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const taken = yield* takenUnrecorded(sandboxes, sessionId, resumed.name);
        const home = homeOf(sandboxes.service);

        yield* Database.use((db) =>
          db
            .insert(sessionClaimTable)
            .values({ sessionId, holder: randomUUID(), heldUntil: HELD_ELSEWHERE_UNTIL }),
        );

        const opening = yield* Effect.forkChild(
          openAgentSandbox(of).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
            Effect.provideService(AgentImage, fixtureAgentImage()),
          ),
        );

        yield* TestClock.adjust(Duration.times(SESSION_CLAIM.POLL, 4));
        const markedWhileHeld = yield* sessionSnapshotTakingOf(sessionId, home);

        yield* Database.use((db) =>
          db.delete(sessionClaimTable).where(eq(sessionClaimTable.sessionId, sessionId)),
        );

        while (opening.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);
        const { sandbox } = yield* Fiber.join(opening);

        assert.deepEqual(
          {
            markedWhileHeld: markedWhileHeld._tag,
            marked: (yield* sessionSnapshotTakingOf(sessionId, home))._tag,
            from: sandboxes.state.sandboxes.get(sandbox.name)?.from,
          },
          { markedWhileHeld: "Some", marked: "None", from: { snapshotId: taken } },
        );
      }),
  );

  it.effect(
    "an open on a pausing provider settles a put-away's snapshot taken before it, never resuming around it",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
        sandboxes.stand({ name });
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const taken = yield* takenUnrecorded(sandboxes, sessionId, name);

        const { sandbox } = yield* openAgentSandbox(of).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        assert.deepEqual(
          {
            savedAs: (yield* inProduction(recordedSandbox(sessionId)))?.savedAs,
            taking: (yield* sessionSnapshotTakingOf(sessionId, homeOf(sandboxes.service)))._tag,
            standing: sandboxes.state.sandboxes.has(sandbox.name),
          },
          { savedAs: taken, taking: "None", standing: true },
        );
      }),
  );

  it.effect(
    "an open while a put-away's snapshot is still being taken meets the sandbox ending",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ snapshotsPending: true });
        sandboxes.stand({ name });
        const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
        assert.ok(standing !== undefined);
        const of = yield* inProduction(reopenedOf(sessionId, standing));
        const started = yield* Deferred.make<void>();

        const starting: SandboxService = {
          ...sandboxes.service,
          snapshotStarted: (target, source) =>
            Effect.tap(sandboxes.service.snapshotStarted(target, source), () =>
              Deferred.succeed(started, undefined),
            ),
        };

        const putting = yield* Effect.forkChild(putAway(sandboxes, sessionId, name, starting));
        yield* Deferred.await(started);

        const opened = yield* openAgentSandbox(of).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
          Effect.flip,
        );

        yield* Fiber.interrupt(putting);
        assert.equal(opened._tag, "SandboxEnding");
      }),
  );

  it.effect(
    "whose snapshot expired fails the open as a gone snapshot and forgets the snapshot",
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

        assert.equal(failure._tag, "SnapshotGone");
        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.equal((yield* inProduction(recordedSandbox(sessionId)))?.savedAs, undefined);
      }),
  );

  it.effect.each([
    {
      name: "is not forked from within a day of its provider's expiry",
      expiresIn: 12,
      forked: false,
    },
    {
      name: "is forked from while its provider's expiry is days away",
      expiresIn: 48,
      forked: true,
    },
  ])("$name", ({ expiresIn, forked }) =>
    Effect.gen(function* () {
      const { sessionId, name } = yield* openRecordedSandbox;
      const expiresAt = new Date(Duration.toMillis(Duration.hours(expiresIn)));

      const sandboxes = memorySandbox(
        {},
        { snapshotExpiry: memorySnapshotExpiry(Duration.days(30), expiresAt) },
      );

      sandboxes.stand({ name });
      yield* putAway(sandboxes, sessionId, name);

      const saved = yield* putAwaySnapshotOf(sessionId).pipe(
        Effect.provideService(SandboxRegistry, sandboxes.registry),
      );

      assert.equal(saved !== undefined, forked);
    }),
  );

  it.effect(
    "paused, is forked from a snapshot taken of it on demand and is left paused, and so on each fork",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);

        const forkedOf = Effect.gen(function* () {
          const saved = yield* putAwaySnapshotOf(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
          );

          return {
            forkedFrom: saved?.snapshotId,
            latest: sandboxes.state.snapshots.at(-1)?.id,
            source: sandboxes.state.sandboxes.get(name)?.status,
          };
        });

        const first = yield* forkedOf;
        const second = yield* forkedOf;

        assert.ok(first.forkedFrom !== undefined && first.forkedFrom !== second.forkedFrom);
        assert.deepEqual(
          [first, second].map((fork) => [fork.forkedFrom === fork.latest, fork.source]),
          [
            [true, SANDBOX_STATUS.STOPPED],
            [true, SANDBOX_STATUS.STOPPED],
          ],
        );
      }),
  );

  it.effect(
    "paused, is handed no earlier fork's snapshot while a fork's own snapshot of it is still being taken",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);

        const forkedOn = (service: SandboxService) =>
          putAwaySnapshotOf(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxRegistryOver(service)),
          );

        const first = yield* forkedOn(sandboxes.service);
        assert.ok(first !== undefined);

        const stillTaking: SandboxService = {
          ...sandboxes.service,
          snapshotProgress: () =>
            Effect.succeed({ status: SNAPSHOT_PROGRESS.TAKING, snapshotId: undefined }),
        };

        const forking = yield* Effect.forkChild(forkedOn(stillTaking));

        while (forking.pollUnsafe() === undefined) yield* TestClock.adjust(Duration.seconds(30));

        assert.equal(yield* Fiber.join(forking), undefined);
      }),
  );

  it.effect(
    "paused, is left standing and paused when the sweep settles a fork's snapshot that outlasted the fork",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);

        const stillTaking: SandboxService = {
          ...sandboxes.service,
          snapshotProgress: () =>
            Effect.succeed({ status: SNAPSHOT_PROGRESS.TAKING, snapshotId: undefined }),
        };

        const forking = yield* Effect.forkChild(
          putAwaySnapshotOf(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxRegistryOver(stillTaking)),
          ),
        );

        while (forking.pollUnsafe() === undefined) yield* TestClock.adjust(Duration.seconds(30));
        yield* Fiber.join(forking);
        const now = new Date(yield* Clock.currentTimeMillis);

        const standing = (yield* takingSessionSandboxes(homeOf(sandboxes.service), now, 100)).find(
          (each) => each.sessionId === sessionId,
        );

        assert.ok(standing !== undefined);

        yield* putAwayResumed(sandboxes.service, standing).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        );

        assert.deepEqual(
          {
            savedAs: (yield* inProduction(recordedSandbox(sessionId)))?.savedAs,
            source: sandboxes.state.sandboxes.get(name)?.status,
          },
          { savedAs: sandboxes.state.snapshots.at(-1)?.id, source: SANDBOX_STATUS.STOPPED },
        );
      }),
  );

  it.effect(
    "paused, ends an open that comes after a fork resumed it and before its snapshot is marked",
    () =>
      Effect.gen(function* () {
        const { sessionId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
        sandboxes.stand({ name });
        yield* putAway(sandboxes, sessionId, name);
        const reached = yield* Deferred.make<void>();
        const go = yield* Deferred.make<void>();

        const held: SandboxService = {
          ...sandboxes.service,
          snapshotSource: (target) =>
            Deferred.succeed(reached, undefined).pipe(
              Effect.andThen(Deferred.await(go)),
              Effect.andThen(sandboxes.service.snapshotSource(target)),
            ),
        };

        const forking = yield* Effect.forkChild(
          putAwaySnapshotOf(sessionId).pipe(
            Effect.provideService(SandboxRegistry, sandboxRegistryOver(held)),
          ),
        );

        yield* Deferred.await(reached);

        const opened = yield* withNoSnapshotTaking(
          sandboxes.service,
          sessionId,
          Effect.succeed("opened"),
        ).pipe(Effect.catchTag("SandboxEnding", () => Effect.succeed("ending")));

        yield* Deferred.succeed(go, undefined);
        yield* Fiber.join(forking);

        assert.equal(opened, "ending");
      }),
  );

  it.effect("paused, keeps an earlier fork's snapshot when a later fork replaces it", () =>
    Effect.gen(function* () {
      const { sessionId, name } = yield* openRecordedSandbox;
      const sandboxes = memorySandbox({ pauses: true, snapshotKeepsSource: true });
      sandboxes.stand({ name });
      yield* putAway(sandboxes, sessionId, name);

      const forked = putAwaySnapshotOf(sessionId).pipe(
        Effect.provideService(SandboxRegistry, sandboxes.registry),
      );

      const first = yield* forked;
      yield* forked;

      assert.ok(first !== undefined);
      assert.equal(sandboxes.state.goneSnapshots.has(first.snapshotId), false);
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
          provider: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        assert.deepEqual([created, sandbox.name === name], [true, false]);
        assert.equal(sandboxes.state.sandboxes.has(name), false);
      }),
  );

  it.effect(
    "one whose delete fails when the open replaces it is deleted by the sweep's next retry",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox({ unseen: (id) => id === name });
        sandboxes.stand({ name });
        const at = new Date(yield* Clock.currentTimeMillis);
        yield* recordAgentSandboxOpen(agentId, { sandboxName: name, at, writtenBefore: at });

        const undeleting: SandboxService = {
          ...sandboxes.service,
          delete: () =>
            Effect.fail(
              new SandboxUnavailable({ retryable: true, detail: "the delete timed out" }),
            ),
        };

        yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
          provider: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxRegistryOver(undeleting)),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        const pending = yield* deletePendingAgentSandboxes(homeOf(sandboxes.service), 10);

        yield* Effect.forEach(pending, (each) =>
          putAwayDeleteRetried(sandboxes.service, each.sandboxName),
        );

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
    "made for a new session on a provider that pauses and resumes it has no deadline counted from its creation",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId } = yield* openRecordedSandbox;

        const sandboxes = memorySandbox(
          { fixedLifetime: true },
          { lifetime: Duration.hours(24), pausedSavedAfter: Duration.days(1) },
        );

        const { sandbox, created } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: {},
          vcpus: undefined,
          provider: undefined,
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );

        const made = sandboxes.state.made.find(({ name }) => name === sandbox.name);
        assert.deepEqual([created, made?.expiresAt], [true, Number.POSITIVE_INFINITY]);
      }),
  );

  it.effect.each([
    { name: "its own agent's /tmp unpacked", fork: false, fails: false, ran: "temp-unpacked" },
    { name: "a fork's copy of it deleted", fork: true, fails: false, ran: "temp-dropped" },
    { name: "nothing, where its unpack fails", fork: false, fails: true, ran: "temp-unpacked" },
    { name: "nothing, where a fork's delete fails", fork: true, fails: true, ran: "temp-dropped" },
  ])("on a provider that saves unused sandboxes, opens with $name", ({ fork, fails, ran }) =>
    Effect.gen(function* () {
      const { sessionId, agentId, name } = yield* openRecordedSandbox;

      const sandboxes = memorySandbox(
        {
          run: ({ ask }) =>
            Promise.resolve(
              ask.args.includes(ran) && fails ? { exitCode: 2, stdout: "", stderr: "" } : undefined,
            ),
        },
        { pausedSavedAfter: Duration.days(1) },
      );

      sandboxes.stand({ name });
      yield* putAway(sandboxes, sessionId, name);
      const saved = (yield* inProduction(recordedSandbox(sessionId)))?.savedAs;
      assert.ok(saved !== undefined);

      const forked = Effect.gen(function* () {
        const { sessionId: forkSession, agentId: forkAgent } = yield* forkedFrom(agentId, saved);

        return yield* openAgentSandbox({
          sessionId: forkSession,
          agentId: forkAgent,
          tags: {},
          vcpus: undefined,
          provider: undefined,
          snapshot: { snapshotId: saved },
        }).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
          Effect.provideService(AgentImage, fixtureAgentImage()),
        );
      });

      const opened = yield* Effect.exit(
        fork ? Effect.asVoid(forked) : Effect.asVoid(reopened(sandboxes, sessionId)),
      );

      const settling = sandboxes.state.commands.flatMap(({ ask }) =>
        ask.args.filter((arg) => arg.startsWith("temp-")),
      );

      assert.deepEqual(
        {
          opened: Exit.isSuccess(opened),
          settling: [...new Set(settling)],
          standing: sandboxes.state.sandboxes.size,
          kept: !sandboxes.state.goneSnapshots.has(saved),
        },
        { opened: !fails, settling: [ran], standing: fails ? 0 : 1, kept: true },
      );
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

        yield* putAwaySandbox(watched, {
          name,
          running: standing.running,
          session: sessionId,
        }).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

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
    "whose usage check cannot be booked fails its open before the move to disk starts, with its work still on its drive",
    (t) =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const root = yield* Effect.promise(() => temporaryDirectory(t, "unbooked-drive-era-"));
        const sandboxes = yield* mountedDrive(root);
        sandboxes.stand({ name, tags: { sessionId, agentId }, status: SANDBOX_STATUS.STOPPED });
        sandboxes.state.volumes.add(ownDriveOf(name));

        const opened = yield* Effect.exit(reopened(sandboxes, sessionId)).pipe(
          Effect.provideService(UsageQueues, {
            check: () => Effect.void,
            book: () => Effect.die(new Error("usage check not published")),
          }),
        );

        assert.equal(opened._tag, "Failure");
        assert.equal(yield* standing(join(root, DRIVE_TO_DISK.MARK)), false);
        assert.equal(yield* keptState(root), KEPT_STATE);
        assert.equal(sandboxes.state.volumes.has(ownDriveOf(name)), true);
      }),
  );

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

        const { id: seed } = yield* sandboxes.service.snapshot(
          sandboxes.stand({ name: "seed-build" }).name,
        );

        const { sandbox } = yield* openAgentSandbox({
          sessionId,
          agentId,
          tags: { [SESSION_TAG]: sessionId },
          vcpus: undefined,
          provider: undefined,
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
