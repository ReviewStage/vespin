import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_USER, RUNNER_UNIT } from "@repo/agent-runner/pins";
import {
  type ClaudeCodeConfig,
  GATEWAY_ENV,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  claimAgentRunnerLease,
  releaseAgentRunnerLease,
} from "@repo/database/models/agent-runner-lease";
import { readAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import {
  adoptedSessionSandbox,
  sessionSandboxOf,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  createAgent,
  latestTurnOfReached,
  latestTurnsOfReached,
  readAgent,
  readAgentContext,
  readAgentRouting,
  recordAgentStep,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { recordDeviceLoginLimit } from "@repo/database/models/device-login-limit-store";
import { registerDevice } from "@repo/database/models/device-store";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { recordHostVersion } from "@repo/database/models/host-store";
import { installSkill } from "@repo/database/models/installed-skill-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import { dueSandboxReleaseTombstones } from "@repo/database/models/sandbox-release-tombstones";
import { withSessionClaim } from "@repo/database/models/session-claims";
import {
  setInstallScript,
  setRepositorySetup,
} from "@repo/database/models/workspace-sandbox-script-store";
import { recordWorkspaceSeed, workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { user } from "@repo/database/schemas/auth";
import { runnerLine } from "@repo/database/schemas/runner-line";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  deviceDb,
  joinManager,
  joinWorkspace,
  madeManagerInPlace,
  openAccount,
  openPrivateManager,
  openWorkspace,
  startTask,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_ARCHIVER,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentKind,
} from "@repo/features/agent-wire";
import { CHECKOUT_IDENTITY_VARIABLE } from "@repo/features/checkout-identity";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  type DeviceCapability,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import {
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
} from "@repo/features/installed-skill-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { SANDBOX_REQUEST_KIND } from "@repo/features/sandbox-request-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { MEMORY_CALL, MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { asc, eq, sql } from "drizzle-orm";
import {
  Clock,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
  Tracer,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
import { keptAfterResponse } from "../../http/after-response.js";
import { modelCatalogLayer } from "../../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { homeWorkspaceIdOf } from "../../testing/agent-credentials.js";
import { FIXTURE_BASE_SNAPSHOT } from "../../testing/agent-image-fake.js";
import {
  deliveredOpen,
  EVENTS_URL,
  FIXTURE_IMAGE,
  INSTRUCTIONS,
  idledAndReleased,
  LINEAR_SERVER,
  LINES_URL,
  MCP_URL,
  NO_KEYS,
  newestTurn,
  onTwoProviders,
  openAgent,
  openAgentWithoutPlan,
  openTurnsEnded,
  PICTURES_URL,
  PLAN_TOKEN,
  placedOn,
  RELAY_FULL_NAME,
  RING,
  RUNNER_FILES,
  relayInstallation,
  repositoryAgent,
  SUITE,
  savePlan,
  savePlanSealedWith,
  services,
  sessionsFor,
  sessionsOptions,
  TRANSCRIPTS_URL,
  writtenLine,
} from "../../testing/claude-code-sessions-rig.js";
import {
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
} from "../../testing/github-app-fake.js";
import { requestOf } from "../../testing/host-mac-fake.js";
import { eventsRoute, numbered, sandboxLaunch } from "../../testing/runner-rig.js";
import {
  launchBearer,
  launchConfig,
  launchLines,
  launchRead,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { doneTaskArchive } from "../agent-change.js";
import { AgentRepositoryCopies } from "../agent-repository-copy.js";
import { openAgentSandbox } from "../agent-sandbox-open.js";
import { resetAgentSandboxById } from "../agent-sandbox-reset.js";
import { STORED_FILE_OPTION } from "../attached-files.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import type { MachineLayout } from "../machine/agent-machine.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { hostVmSandbox } from "../machine/host-sandbox.js";
import { managersHandedOn } from "../manager-members.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  KEY_REFUSAL,
  MACHINE_UP,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { startedTurnDriveBuilt, WorkspaceDriveBuilds } from "../workspace-drive.js";
import { runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { CODER } from "./bounds.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { agentContextOf, STAGE_ORGANIZATION_ID } from "./context.js";
import { FIRST_BOOT_ATTEMPT } from "./runner-failure.js";
import { runnerIdled } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { settledTurnListener } from "./settled-turns.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { transcriptNewest } from "./transcript.js";

const INSTALLATION_READ = /^\/app\/installations\/\d+$/;

const FIRST_LAUNCH = "?runnerLaunch=1";

function bootstrapScript(api: ReturnType<typeof runnerSandboxApi>): string {
  return (
    api.uploads
      .flatMap((upload) => [...upload])
      .findLast(([path]) => path.endsWith("/bootstrap.sh"))?.[1] ?? ""
  );
}

const RUNNER_INSTALLED = "install -o root -g root -m 0444 -t /opt/agent/agent-runner ";

const LAYOUT: MachineLayout = {
  cwd: "/workspace",
  checkoutPath: "/workspace",
  installedSkills: undefined,
  skillsUpload: undefined,
  attachments: "/tmp/attachments",
  sharedFiles: "/tmp/shared",
  claudeExecutable: undefined,
  codexExecutable: undefined,
  cursorSdk: undefined,
  agyExecutable: undefined,
  codexHome: undefined,
  linesRead: true,
  diskSessions: false,
  permissionModes: true,
  fetchesFiles: true,
};

const developerContent = (line: InputLine | undefined) =>
  line?.type === INPUT_LINE.MESSAGE ? line.content.slice(1) : [];

const saveGatewayKey = (
  userId: string,
  gateway: { readonly url: string; readonly token: string },
  add: boolean,
) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };

    return yield* saveProviderKey({
      userId,
      workspaceId: yield* homeWorkspaceIdOf(userId),
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(ring.success, owner, Redacted.make(gateway.token)),
      hint: "…oken",
      fastAccess: null,
      now: new Date(0),
      placement: { baseUrl: gateway.url, add },
    });
  });

const ON_LAN = { url: "http://192.168.1.20:8317", token: "lan-gateway-token" };

const ON_INTERNET = { url: "https://gateway.example.test", token: "public-gateway-token" };

const ON_LOOPBACK = { url: "http://127.0.0.1:8317", token: "loopback-gateway-token" };

const HOST_BEFORE_ITS_LOOPBACK = "0.23.0";

const HOST_REACHING_ITS_LOOPBACK = "0.24.0";

const gatewayLaunchedOnVm = (
  gateways: readonly (typeof ON_LAN)[],
  hostVersion = HOST_BEFORE_ITS_LOOPBACK,
  installation = relayInstallation(),
) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();

    const host = yield* repositoryAgent(api, installation, true, (userId, deviceId) =>
      Effect.andThen(
        recordHostVersion(deviceId, hostVersion),
        Effect.forEach(gateways, (gateway, at) => saveGatewayKey(userId, gateway, at > 0)),
      ),
    );

    const sent = yield* host.onHost(
      deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Go.")),
    );

    if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) return { refused: sent.keyRefusal };

    const runner = host.mac.seen
      .map(requestOf)
      .findLast((request) => request.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

    assert.ok(runner?.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

    return {
      handed: [
        runner.args.env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
        runner.args.env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
      ],
    };
  });

const settingUp = (command: { readonly command: string; readonly args: readonly string[] }) =>
  command.command === "bash" && (command.args.at(-1) ?? "").includes("vespin-setup");

const untouched = (api: ReturnType<typeof runnerSandboxApi>) => [
  api.sandboxes.length,
  api.commands.length,
  api.runs.length,
  api.uploads.length,
  api.memory.state.snapshots.length,
];

const isClone = (run: { readonly env: Readonly<Record<string, string>> }) =>
  Object.values(run.env).some((value) => value.startsWith("Authorization: Basic "));

it.layer(SUITE)("a coding agent's sessions on Claude Code", (it) => {
  const openedOnSeed = (gone: boolean) =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { agent, sessions } = yield* repositoryAgent(api);
      const seed = `snap_seed_${randomUUID()}`;

      yield* recordWorkspaceSeed(agent.organizationId, {
        provider: MEMORY_PROVIDER,
        namespace: "",
        baseSnapshotId: FIXTURE_BASE_SNAPSHOT,
        snapshotId: seed,
        builtAt: new Date(yield* Clock.currentTimeMillis),
      });

      if (gone) api.goneSnapshots.add(seed);

      const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

      assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      return {
        seed,
        from: api.sandboxes.find((each) => !each.deleted)?.sourceSnapshotId,
        kept: Option.map(
          yield* workspaceSeedOf(agent.organizationId, {
            provider: MEMORY_PROVIDER,
            namespace: "",
          }),
          (each) => each.snapshotId,
        ),
      };
    });

  it.effect("a new repository agent's sandbox is created from its workspace's seed", () =>
    Effect.gen(function* () {
      const { seed, from, kept } = yield* openedOnSeed(false);

      assert.equal(from, seed);
      assert.deepEqual(kept, Option.some(seed));
    }),
  );

  it.effect("a new repository agent on a gone seed opens from the base and forgets the seed", () =>
    Effect.gen(function* () {
      const { from, kept } = yield* openedOnSeed(true);

      assert.equal(from, FIXTURE_BASE_SNAPSHOT);
      assert.ok(Option.isNone(kept));
    }),
  );

  const SOURCE_MISSED_NOTE =
    "From Vespin: you were started from another agent's work, but the copy of its sandbox was gone when yours opened, so you start from a fresh checkout. Its uncommitted files and anything not pushed to its branch are not here. Check what its branch holds before you go on, and tell the member what is missing if your task needs it.";

  const forkedOn = (start: "gone" | "drive" | "standing") =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { agent, sessions } = yield* repositoryAgent(api);
      const snapshot = `snap_source_${randomUUID()}`;

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({
            startedFrom:
              start === "drive"
                ? sql`${JSON.stringify({ agentId: randomUUID(), steps: 1, totalSteps: 1, sandbox: "sbx_retired" })}::jsonb`
                : {
                    agentId: randomUUID(),
                    steps: 1,
                    totalSteps: 1,
                    snapshot,
                    snapshotProvider: MEMORY_PROVIDER,
                  },
          })
          .where(eq(agentTable.id, agent.id)),
      );

      if (start === "gone") api.goneSnapshots.add(snapshot);

      return { api, sessions, agent: Option.getOrThrow(yield* readAgent(agent.userId, agent.id)) };
    });

  const promptsOf = (agent: Agent) =>
    Effect.map(
      Database.use((db) =>
        db
          .select({ text: runnerLine.text })
          .from(runnerLine)
          .where(eq(runnerLine.agentId, agent.id)),
      ),
      (rows) => rows.map((row) => row.text),
    );

  const linesOf = (agent: Agent) =>
    Database.use((db) =>
      db
        .select({
          sender: messages.sender,
          parts: messages.parts,
          turnId: sql<string | null>`coalesce(${messages.turnId}, ${messages.awaitsTurnId})`,
        })
        .from(messages)
        .where(eq(messages.conversationId, agent.conversationId))
        .orderBy(asc(messages.seq)),
    );

  const saying =
    (text: string) =>
    (line: { readonly parts: readonly { readonly type: string; readonly text?: string }[] }) =>
      line.parts.some((part) => part.type === "text" && part.text === text);

  it.effect.each([
    { name: "whose source snapshot is gone", start: "gone", noted: true },
    { name: "whose start names a retired drive", start: "drive", noted: true },
    { name: "whose source snapshot stands", start: "standing", noted: false },
  ] as const)(
    "a fork $name, booted before its opening request, is told in that request's prompt, once, whether its source's work is missing",
    (row) =>
      Effect.gen(function* () {
        const { sessions, agent } = yield* forkedOn(row.start);

        const boot = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
        assert.ok(boot.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(yield* boot.up, MACHINE_UP.READY);

        const opening = yield* writtenLine(agent, "Push a branch.");
        const sent = yield* sessions.send(boot.sessionId, opening);
        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        yield* runnerTook(agent.id);
        const now = yield* Clock.currentTimeMillis;

        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ startedAt: new Date(now) })
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(writer, agent.conversationId, now, TURN_FAILURE.MODEL);

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtimeSessionId: null })
            .where(eq(conversations.id, agent.conversationId)),
        );

        const later = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push it again."));
        assert.equal(later.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const prompts = yield* promptsOf(agent);
        const lines = yield* linesOf(agent);
        const asked = lines.find(saying("Push a branch."));
        const notes = lines.filter(saying(SOURCE_MISSED_NOTE));

        assert.deepEqual(
          {
            opening: prompts
              .find((text) => text.includes("Push a branch."))
              ?.includes(SOURCE_MISSED_NOTE),
            told: prompts.filter((text) => text.includes(SOURCE_MISSED_NOTE)).length,
            notes: notes.map((line) => [line.sender, line.turnId]),
            turns: new Set(lines.map((line) => line.turnId)).size,
          },
          {
            opening: row.noted,
            told: row.noted ? 1 : 0,
            notes: row.noted ? [[MESSAGE_SENDER.APP, asked?.turnId]] : [],
            turns: 2,
          },
        );
      }),
  );

  it.effect(
    "a fork whose source snapshot is gone is still told on its next request after its first runner start failed",
    () =>
      Effect.gen(function* () {
        const { api, sessions, agent } = yield* forkedOn("gone");

        api.failStart.remaining = 1;
        api.failStart.status = 400;

        const failed = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));
        assert.equal(failed.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(yield* newestTurn(agent), {
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.SANDBOX,
        });

        const retried = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Try again."));
        assert.equal(retried.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const prompts = yield* promptsOf(agent);
        const lines = yield* linesOf(agent);

        assert.deepEqual(
          {
            retry: prompts
              .find((text) => text.includes("Try again."))
              ?.includes(SOURCE_MISSED_NOTE),
            notes: lines.filter(saying(SOURCE_MISSED_NOTE)).map((line) => line.sender),
          },
          { retry: true, notes: [MESSAGE_SENDER.APP] },
        );
      }),
  );

  it.effect.each([
    {
      name: "holds this deploy's runner",
      stale: false,
      garbled: false,
      unreadable: false,
      uploads: false,
    },
    {
      name: "holds an older runner",
      stale: true,
      garbled: false,
      unreadable: false,
      uploads: true,
    },
    {
      name: "answers garbled digests",
      stale: false,
      garbled: true,
      unreadable: false,
      uploads: true,
    },
    {
      name: "holds this deploy's runner where the agent cannot read it",
      stale: false,
      garbled: false,
      unreadable: true,
      uploads: true,
    },
  ])(
    "a launch on a machine that $name uploads the runner only where it differs once its sandbox comes back",
    (row) =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        api.idleStop();
        const before = { runs: api.runs.length, uploads: api.uploads.length };

        const listed = RUNNER_FILES.map((file) => {
          const digest = createHash("sha256")
            .update(
              row.stale && file.name === RUNNER_UNIT.BUNDLE
                ? "// last week's runner"
                : file.contents,
            )
            .digest("hex");

          return row.garbled ? `${digest.slice(0, 12)}  ${file.name}` : `${digest}  ${file.name}`;
        }).join("\n");

        const digestRead = (args: readonly string[]) => args.join(" ").includes("sha256sum");

        const asAgent = (args: readonly string[]) =>
          args.join(" ").includes(`-u ${AGENT_USER} sha256sum`);

        api.hooks.runStdout = (args) =>
          digestRead(args) && !(row.unreadable && asAgent(args)) ? listed : undefined;

        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Now the emails."));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const runs = api.runs.slice(before.runs);
        const uploaded = api.uploads.slice(before.uploads).flatMap((upload) => [...upload.keys()]);

        assert.deepEqual(
          [
            uploaded.includes(`/tmp/agent-runner/${RUNNER_UNIT.BUNDLE}`),
            runs.some((run) => run.args.at(-1)?.includes(RUNNER_INSTALLED)),
          ],
          [row.uploads, row.uploads],
        );
        assert.equal(runs.filter((run) => digestRead(run.args)).length, 1);
        assert.deepEqual(api.commands[1]?.args, ["/opt/agent/agent-runner/agent-runner.mjs"]);
      }),
  );

  it.effect(
    "a skill linked while an agent's sandbox slept is written there on its next launch",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Cut a release."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        api.idleStop();

        yield* installSkill(yield* memberDb(userId), {
          owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
          name: "release",
          description: "Ships it.",
          userInvocable: true,
          source: {
            type: INSTALLED_SKILL_SOURCE.GITHUB,
            owner: "octo-org",
            repo: "relay",
            path: ".agents/skills/release",
            ref: "main",
            sha: "a".repeat(40),
            link: INSTALLED_SKILL_LINK.LIVE,
          },
          linkedThrough: agent.organizationId,
          files: [{ path: "SKILL.md", bytes: new TextEncoder().encode("# Release\n") }],
        });

        const standing = RUNNER_FILES.map(
          (file) => `${createHash("sha256").update(file.contents).digest("hex")}  ${file.name}`,
        ).join("\n");

        api.hooks.runStdout = (args) =>
          args.join(" ").includes("sha256sum") ? standing : undefined;

        const written = new Set<string>();

        api.hooks.onWrite = (files) => {
          for (const path of files.keys()) written.add(path);
        };

        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "And the next."));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(api.sandboxes.length, 1);
        assert.ok(written.has("/tmp/agent-installed-skills/skills/release/SKILL.md"));
      }),
  );

  it.effect(
    "resetting a wedged sandbox forgets it though the provider refuses every call and an open holds its session, stops the turn, and the next turn opens a fresh sandbox in the same conversation",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const { sessionId } = opened;
        const stuck = api.sandboxes[0]?.name ?? "";
        api.wedged.add(stuck);
        const opening = yield* Effect.forkChild(withSessionClaim(sessionId, Effect.never));
        yield* TestClock.withLive(Effect.sleep(Duration.millis(50)));

        const resetting = yield* Effect.forkChild(
          Effect.flatMap(memberDb(userId), (db) =>
            resetAgentSandboxById(storeWriter({ tools: CODER_TOOL_SET }), db, agent.id),
          ).pipe(Effect.provide(services(api))),
        );

        while (resetting.pollUnsafe() === undefined || opening.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.seconds(1));
          yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
        }

        yield* Fiber.join(resetting);
        assert.equal((yield* Effect.flip(Fiber.join(opening)))._tag, "SessionClaimLost");
        assert.ok(Option.isNone(yield* sessionSandboxOf(sessionId)));
        assert.equal((yield* latestTurnOfReached(agent.conversationId))?.status, "cancelled");

        const left = yield* dueSandboxReleaseTombstones(
          { namespace: "", providers: [MEMORY_PROVIDER] },
          new Date("2100-01-01T00:00:00Z"),
          100,
        );

        assert.ok(left.some((each) => each.instanceId === stuck));

        const next = yield* writtenLine(agent, "Now the emails.");
        const sent = yield* sessions.send(sessionId, next);

        if (sent.outcome === SESSION_SEND_OUTCOME.RETIRED) yield* deliveredOpen(sessions, next);
        else yield* sessions.deliverTurn(sessionId, agent.conversationId);

        assert.equal(api.sandboxes.length, 2);
        assert.notEqual(api.sandboxes[1]?.name, stuck);
        assert.equal(api.sandboxes[1]?.sourceSnapshotId, FIXTURE_BASE_SNAPSHOT);

        const standing = yield* recordedRuntimeSession(target);
        const recorded = yield* sessionSandboxOf(standing ?? "");
        assert.equal(Option.getOrThrow(recorded).instanceId, api.sandboxes[1]?.name);
      }),
  );

  it.effect(
    "a reset that waited for the runner resets the session standing by then, and leaves its runner be while another holds its claim",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Fix the login."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const holder = randomUUID();
        const now = yield* Clock.currentTimeMillis;
        const until = new Date(now + Duration.toMillis(Duration.minutes(5)));
        assert.ok(yield* claimAgentRunnerLease(agent.id, holder, new Date(now), until));

        const reset = Effect.gen(function* () {
          const going = yield* Effect.forkChild(
            Effect.exit(
              Effect.flatMap(memberDb(userId), (db) =>
                resetAgentSandboxById(storeWriter({ tools: CODER_TOOL_SET }), db, agent.id),
              ).pipe(Effect.provide(services(api))),
            ),
          );

          yield* TestClock.withLive(Effect.sleep(Duration.millis(100)));

          return going;
        });

        const settled = (going: Effect.Success<typeof reset>) =>
          Effect.gen(function* () {
            while (going.pollUnsafe() === undefined) {
              yield* TestClock.adjust(Duration.seconds(1));
              yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
            }

            return yield* Fiber.join(going);
          });

        const held = yield* reset;
        const later = opened.sessionId.replace(/[0-9a-f]{12}-/u, "ffffffffffff-");
        assert.ok(yield* claimRuntimeSession(target, later, new Date(now)));
        yield* adoptedSessionSandbox(
          { sessionId: later, agentId: agent.id, recordedAt: new Date(now) },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: `agent-sandbox-${randomUUID()}` },
        );
        const claiming = yield* Effect.forkChild(withSessionClaim(later, Effect.never));
        yield* TestClock.withLive(Effect.sleep(Duration.millis(50)));
        yield* releaseAgentRunnerLease(agent.id, holder);

        assert.ok(Exit.isFailure(yield* settled(held)));
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(Option.isSome(yield* sessionSandboxOf(later)));

        yield* Fiber.interrupt(claiming);
        assert.ok(Exit.isSuccess(yield* settled(yield* reset)));
        assert.ok(Option.isNone(yield* sessionSandboxOf(later)));
      }),
  );

  it.effect(
    "open starts the image's runner as the agent's own user, its bearer and the plan's token in its environment alone, and queues its config and first message for its pull",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const line = yield* writtenLine(agent, "Fix the invitations.");
        const { lineId } = line;
        assert.ok(lineId !== undefined);

        const opened = yield* deliveredOpen(sessions, line);

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const [sandbox] = api.sandboxes;
        assert.ok(sandbox !== undefined);
        assert.equal(sandbox.sourceSnapshotId, FIXTURE_BASE_SNAPSHOT);
        assert.equal(sandbox.tags.sessionId, opened.sessionId);
        assert.equal(
          yield* recordedRuntimeSession({ userId, conversationId: agent.conversationId }),
          opened.sessionId,
        );
        assert.equal(api.runs.length, 1);
        const booted = bootstrapScript(api);
        assert.ok(booted.includes("mkdir -p /workspace/repository"));
        assert.ok(booted.includes("core.sharedRepository"));
        const uploaded = new Map(api.uploads.flatMap((upload) => [...upload]));

        const installed = booted.split("\n").find((line) => line.startsWith(RUNNER_INSTALLED));

        for (const file of RUNNER_FILES) {
          const upload = `/tmp/agent-runner/${file.name}`;
          assert.equal(uploaded.get(upload), new TextDecoder().decode(file.contents));
          assert.ok(installed?.split(" ").includes(upload));
        }

        const [command] = api.commands;
        assert.ok(command !== undefined);
        assert.equal(command.user, "agent");
        assert.equal(command.command, "node");
        assert.deepEqual(command.args, ["/opt/agent/agent-runner/agent-runner.mjs"]);

        assert.equal(command.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        const bearer = launchBearer(command);
        assert.ok(bearer !== undefined && bearer.length > 20);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.runnerTokenHash, runnerTokenDigest(bearer));
        const record = Option.getOrThrow(yield* readAgentRunnerRecord(userId, opened.sessionId));
        assert.equal(record.fingerprint, "eb836d5b1565d162cfb987b96598dff8");

        const {
          config,
          lines: [first],
        } = yield* launchRead(command, readClaudeCodeConfig);

        assert.deepEqual(config, {
          harness: RUNNER_HARNESS.CLAUDE_CODE,
          cwd: "/workspace/repository",
          agentId: agent.id,
          executable:
            "/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
          model: "claude-opus-5-5",
          effort: "high",
          append: INSTRUCTIONS,
          firstSequence: 0,
          eventsUrl: `${EVENTS_URL}${FIRST_LAUNCH}`,
          picturesUrl: `${PICTURES_URL}${FIRST_LAUNCH}`,
          mcpUrl: MCP_URL,
          mcpToolTimeoutSeconds: 800,
          transcriptsUrl: `${TRANSCRIPTS_URL}${FIRST_LAUNCH}`,
          integrations: [LINEAR_SERVER],
          installedSkills: "/opt/agent/installed-skills",
          warm: true,
        });
        assert.equal(command.env[RUNNER_ENV.LINES_URL], `${LINES_URL}${FIRST_LAUNCH}&launch=0`);
        assert.ok(first?.type === INPUT_LINE.MESSAGE);
        assert.equal(first.uuid, lineId);
        assert.deepEqual(developerContent(first), [{ type: "text", text: "Fix the invitations." }]);

        const visible = JSON.stringify([
          command.args,
          yield* launchLines(command),
          api.sandboxes,
          api.uploads.flatMap((upload) => [...upload.values()]),
        ]);

        for (const secret of [PLAN_TOKEN, bearer]) {
          assert.equal(visible.includes(secret), false);
        }

        const environments = JSON.stringify(
          [api.commands.filter((each) => each !== command), api.runs]
            .flat()
            .map((each) => each.env),
        );

        for (const secret of [PLAN_TOKEN, bearer])
          assert.equal(environments.includes(secret), false);
      }),
  );

  it.effect(
    "a repository agent's setup starts as the agent's own user, its GitHub token in its environment and on no line its provider is sent",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        yield* setInstallScript(
          yield* workspaceDb(agent.userId, agent.organizationId, WORKSPACE_ROLE.OWNER),
          "echo installed",
          new Date(0),
        );
        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const setup = api.commands.find(settingUp);
        assert.ok(setup !== undefined);
        assert.equal(setup.user, "agent");
        const token = setup.env.GH_TOKEN ?? "";
        assert.ok(token.length > 0);
        assert.equal(
          api.memory.state.sent.some((line) => line.includes(token)),
          false,
        );
      }),
  );

  it.effect.each([
    { repository: RELAY_FULL_NAME, listed: true, runs: [RELAY_FULL_NAME, "Acme/Api"] },
    { repository: null, listed: true, runs: [RELAY_FULL_NAME, "Acme/Api"] },
    { repository: RELAY_FULL_NAME, listed: false, runs: [RELAY_FULL_NAME] },
  ])(
    "an agent in $repository runs the setup of every repository its workspace connects, and of none it does not, and its own alone where GitHub lists none ($listed)",
    ({ repository, listed, runs }) =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const relay = relayInstallation();

        const installation = {
          ...relay,
          repositories: [...relay.repositories, { owner: "Acme", name: "Api" }],
        };

        const { agent, sessions } = yield* repositoryAgent(
          api,
          installation,
          false,
          savePlan,
          Layer.succeed(AgentRepositoryCopies, {
            inBackground: true,
            started: () => Effect.succeed(true),
          }),
          api.sandboxLayer,
          githubReaching([installation], undefined, {}, (sent) =>
            !listed && new URL(sent.url).pathname === "/installation/repositories"
              ? new Response("down", { status: 502 })
              : undefined,
          ),
        );

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ repository, cwd: "/workspace" })
            .where(eq(agentTable.id, agent.id)),
        );

        if (repository === null) {
          yield* Database.use((db) =>
            db.execute(sql`delete from agent_repository where agent_id = ${agent.id}`),
          );
        }

        const managed = yield* workspaceDb(
          agent.userId,
          agent.organizationId,
          WORKSPACE_ROLE.OWNER,
        );

        for (const name of [RELAY_FULL_NAME, "Acme/Api", "Acme/Gone"]) {
          yield* setRepositorySetup(
            managed,
            name,
            REPOSITORY_SCRIPT_KIND.SETUP,
            `echo ${name}`,
            new Date(0),
          );
        }

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Look around."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const scripts = api.memory.state.files
          .filter(({ file }) => file.path.startsWith("/tmp/vespin-setup/setup-"))
          .map(({ file }) => new TextDecoder().decode(file.contents));

        const ran = [RELAY_FULL_NAME, "Acme/Api", "Acme/Gone"].filter((name) =>
          scripts.some((script) => script.includes(`echo ${name}`)),
        );

        assert.deepEqual(ran, runs);
      }),
  );

  it.effect(
    "a local agent launches on its machine's own Claude Code login with nothing saved in Vespin, its CLI handed no credential of the account's",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "start-key",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.MAC_SIGN_IN,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        assert.ok(Option.isSome(started));
        const agent = started.value.agent;

        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(onMac)),
        );

        assert.equal(
          (yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."))).outcome,
          SESSION_SEND_OUTCOME.ACCEPTED,
        );
        const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        const claimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in claimed);
        const { env } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);
        assert.equal(env[RUNNER_ENV.API_KEY], undefined);
        assert.equal(env[RUNNER_ENV.CLAUDE_TOKEN], undefined);
        assert.equal(launch.payload.fingerprint, "5848af67a1abf5b30a6027d72819f54c");

        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

        const asked = () =>
          Effect.flatMap(
            sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(machines),
              Effect.provide(services(onMac)),
            ),
            (sessions) =>
              Effect.flatMap(writtenLine(agent, "Go on."), (line) => deliveredOpen(sessions, line)),
          );

        assert.deepEqual(yield* asked(), {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          provider: "anthropic",
          status: 422,
          runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED,
        });

        const launchesWaiting = (yield* deviceAgentLinesWaiting(
          yield* deviceDb(userId, deviceId),
        )).filter((line) => line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        assert.deepEqual(launchesWaiting, []);
        yield* registerDevice(userId, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.PERMISSION_MODES],
        });
        assert.equal((yield* asked()).outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const relaunch = (yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId))).at(-1);
        assert.ok(relaunch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH && relaunch.id !== launch.id);

        const reclaimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), relaunch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in reclaimed);

        const [config] = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(reclaimed.secrets)
          .stdin.trimEnd()
          .split("\n")
          .map((line: string): ClaudeCodeConfig => JSON.parse(line));

        assert.equal(config?.permissionMode, PERMISSION_MODE.ASK);
      }),
  );

  it.effect(
    "a stored video too large for a request body is named to the agent as too large to reach a Mac whose host cannot fetch files",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "start-key",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.MAC_SIGN_IN,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        assert.ok(Option.isSome(started));
        const agent = started.value.agent;
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(onMac)),
        );

        const written = yield* writtenLine(agent, "Watch the recording.");

        const opened = yield* deliveredOpen(sessions, {
          ...written,
          message: [
            { type: "text", text: "Watch the recording." },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "recording.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: { blobKey: "attachments/recording", byteCount: 50_000_000 },
              },
            },
          ],
        });

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        const claimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in claimed);
        const { stdin } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);

        assert.ok(
          stdin.includes(
            "[recording.mp4 (video/mp4, 50,000,000 bytes) was attached, but it is too large to reach this machine; updating Vespin on it lets such files through]",
          ),
        );
      }),
  );

  it.effect(
    "a local agent goes on on the account's Claude plan once its machine's own login is at its limit, handed the plan's token for that launch where its machine takes it",
    () =>
      Effect.gen(function* () {
        const { userId } = yield* openAgent;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        const launchedOn = (capabilities: readonly DeviceCapability[]) =>
          Effect.gen(function* () {
            const deviceId = randomUUID();
            const layout = { ...DEVICE_LAYOUT, capabilities: [...capabilities] };
            yield* registerDevice(userId, { id: deviceId, name: "Studio", ...layout });
            yield* recordDeviceLoginLimit(userId, deviceId, CONVERSATION_RUNTIME.CLAUDE_CODE, {
              resetsAt: new Date(Duration.toMillis(Duration.hours(1))),
              named: true,
            });

            const started = yield* createAgent(userId, {
              taskId: task.id,
              idempotencyKey: `start-${deviceId}`,
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              descriptionSnapshot: "# Teammate invitations\n",
              prompt: null,
              repository: null,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              payer: AGENT_PAYER.MAC_SIGN_IN,
              machine: AGENT_MACHINE.DEVICE,
              deviceId,
            });

            assert.ok(Option.isSome(started));
            const { agent } = started.value;

            const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(machines),
              Effect.provide(services(onMac)),
            );

            const sent = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."));
            assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
            const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
            assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
                Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
              ),
            );

            assert.ok("secrets" in claimed);
            const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

            const secrets = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(
              claimed.secrets,
            );

            return { payer: routing.payer, token: secrets.env[RUNNER_ENV.CLAUDE_TOKEN] };
          });

        assert.deepEqual(yield* launchedOn([DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS]), {
          payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
          token: PLAN_TOKEN,
        });
        assert.deepEqual(yield* launchedOn([]), {
          payer: AGENT_PAYER.MAC_SIGN_IN,
          token: undefined,
        });
        assert.deepEqual(yield* launchedOn([DEVICE_CAPABILITY.SCRUBBED_ACCOUNT_CREDENTIALS]), {
          payer: AGENT_PAYER.MAC_SIGN_IN,
          token: undefined,
        });
      }),
  );

  it.effect(
    "an Anthropic key's gateway is the CLI's base URL with the key as its bearer token: a cloud agent passes over a gateway only the member's machine reaches and is handed the public one's token, and a Mac is handed the first gateway's token itself only where its host is new enough to keep it",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgentWithoutPlan;
        const ring = parseKeyRing(Redacted.make(RING));
        assert.ok(Result.isSuccess(ring));

        const owner = {
          userId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
        };

        const onMachine = { url: "http://192.168.1.20:8317", token: "machine-gateway-token" };

        const onCloud = { url: "https://gateway.example.test", token: "cloud-gateway-token" };

        for (const [gateway, add] of [
          [onMachine, false],
          [onCloud, true],
        ] as const) {
          yield* saveProviderKey({
            userId,
            workspaceId: yield* homeWorkspaceIdOf(userId),
            provider: owner.provider,
            kind: owner.kind,
            sealed: sealProviderKey(ring.success, owner, Redacted.make(gateway.token)),
            hint: "…oken",
            fastAccess: null,
            now: new Date(0),
            placement: { baseUrl: gateway.url, add },
          });
        }

        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const command = api.commands.at(-1);
        assert.ok(command !== undefined);
        assert.deepEqual(
          [
            command.env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
            command.env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
            command.env[RUNNER_ENV.GATEWAY],
            command.env[RUNNER_ENV.API_KEY],
          ],
          [onCloud.url, onCloud.token, RUNNER_GATEWAY.HANDED, undefined],
        );
        assert.equal(
          JSON.stringify([api.commands, api.sandboxes]).includes(onMachine.token),
          false,
        );

        yield* saveProviderKey({
          userId,
          workspaceId: yield* homeWorkspaceIdOf(userId),
          provider: owner.provider,
          kind: owner.kind,
          sealed: sealProviderKey(
            ring.success,
            owner,
            Redacted.make("plain-key-after-the-gateways"),
          ),
          hint: "…ways",
          fastAccess: null,
          now: new Date(0),
          placement: { add: true },
        });

        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const mac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(mac.layer));

        const macSessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(mac)),
        );

        const launchedOnMac = (version: string | undefined) =>
          Effect.gen(function* () {
            const deviceId = randomUUID();
            const capabilities = [DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS];
            yield* registerDevice(userId, {
              id: deviceId,
              name: "Studio",
              ...DEVICE_LAYOUT,
              capabilities,
            });

            if (version !== undefined) yield* recordHostVersion(deviceId, version);

            yield* recordDeviceLoginLimit(userId, deviceId, CONVERSATION_RUNTIME.CLAUDE_CODE, {
              resetsAt: new Date(Duration.toMillis(Duration.hours(1))),
              named: true,
            });

            const onMac = yield* createAgent(userId, {
              taskId: task.id,
              idempotencyKey: `start-${deviceId}`,
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              descriptionSnapshot: "# Teammate invitations\n",
              prompt: null,
              repository: null,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              payer: AGENT_PAYER.MAC_SIGN_IN,
              machine: AGENT_MACHINE.DEVICE,
              deviceId,
            });

            assert.ok(Option.isSome(onMac));

            const sent = yield* deliveredOpen(
              macSessions,
              yield* writtenLine(onMac.value.agent, "Go."),
            );

            if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) return { refused: sent.keyRefusal };

            const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
            assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
                Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
              ),
            );

            assert.ok("secrets" in claimed);

            const { env } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(
              claimed.secrets,
            );

            return {
              handed: [
                env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
                env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
                env[RUNNER_ENV.GATEWAY],
              ],
              key: env[RUNNER_ENV.API_KEY],
            };
          });

        const passedOver = {
          handed: [undefined, undefined, undefined],
          key: "plain-key-after-the-gateways",
        };

        assert.deepEqual(yield* launchedOnMac("0.23.0"), {
          handed: [onMachine.url, onMachine.token, RUNNER_GATEWAY.HANDED],
          key: undefined,
        });
        assert.deepEqual(yield* launchedOnMac("0.22.1"), passedOver);
        assert.deepEqual(yield* launchedOnMac(undefined), passedOver);
      }),
  );

  it.effect(
    "a repository agent's sandbox opens with the write token in its clone's command alone, never written into the agent's home or any other command",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        const runsAtStart: number[] = [];
        api.hooks.onStart = async () => {
          runsAtStart.push(api.runs.length);
        };

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const clone = api.runs.findIndex(isClone);
        assert.ok(clone >= 0 && clone < (runsAtStart[0] ?? -1));
        const writeHeader = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;
        const written = api.uploads.flatMap((upload) => [...upload.values()]);
        assert.equal(
          written.some((each) => each.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN)),
          false,
        );
        assert.ok(JSON.stringify(api.runs[clone]?.env).includes(writeHeader));
        assert.equal(api.commands.length, 1);

        const visible = JSON.stringify([
          api.commands,
          api.runs.filter((_, at) => at !== clone),
          api.sandboxes,
        ]);

        assert.equal(visible.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN), false);
        assert.equal(visible.includes(writeHeader), false);
      }),
  );

  it.effect(
    "a host VM agent's sandbox opens on the host from its image, with no fork and no fill, on the VM's own disk, its runner held no Mac's warm window and its GitHub credentials sent sealed into the VM and written into its agent's home, never in a command, a row, a log or a span",
    () =>
      Effect.gen(function* () {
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

        const onHostApi = runnerSandboxApi();
        const installation = relayInstallation();
        const host = yield* repositoryAgent(onHostApi, installation, true);

        const onHost = yield* host
          .onHost(deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")))
          .pipe(Effect.provide(logger), Effect.withTracer(tracer));

        const inCloudApi = runnerSandboxApi();
        const cloud = yield* repositoryAgent(inCloudApi);

        const inCloud = yield* deliveredOpen(
          cloud.sessions,
          yield* writtenLine(cloud.agent, "Push a branch."),
        );

        const cloudRunner = inCloudApi.commands.find((command) => command.command === "node");

        const cloudRouting = Option.getOrThrow(
          yield* readAgentRouting(cloud.userId, cloud.agent.id),
        );

        const cloudBearer = cloudRunner?.env[RUNNER_ENV.BEARER];

        const requests = host.mac.seen.map(requestOf);

        const runner = requests.find(
          (request) =>
            request.kind === SANDBOX_REQUEST_KIND.START_COMMAND &&
            request.args.env[RUNNER_ENV.LINES_URL] !== undefined,
        );

        assert.ok(runner?.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

        const hostConfig = yield* launchConfig(
          { agentId: host.agent.id, env: runner.args.env },
          readClaudeCodeConfig,
        );

        assert.ok(cloudRunner !== undefined);

        const cloudConfig = yield* launchConfig(
          { agentId: cloud.agent.id, env: cloudRunner.env },
          readClaudeCodeConfig,
        );

        const hostRouting = Option.getOrThrow(yield* readAgentRouting(host.userId, host.agent.id));
        const hostBearer = runner.args.env[RUNNER_ENV.BEARER];

        const written = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
            ? request.args.files.map((file) => new TextDecoder().decode(file.contents))
            : [],
        );

        const commands = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.RUN ||
          request.kind === SANDBOX_REQUEST_KIND.START_COMMAND
            ? [request.args.command.join(" ")]
            : [],
        );

        const [ask] = host.created;
        assert.ok(ask !== undefined);

        const [cloudAsk] = cloud.created;
        assert.ok(cloudAsk !== undefined);

        const listingToken = `ghs_fixture_listing_${installation.id}`;

        const writeHeader = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;

        assert.equal(onHost.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(inCloud.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(ask.provider, SANDBOX_PROVIDER.HOST);
        assert.deepEqual(ask.from, { blank: true });
        assert.ok(!("drive" in ask));
        assert.ok(Option.isSome(yield* hostSandboxNamed(ask.label)));
        assert.equal(hostConfig.warmForMs, undefined);
        assert.equal(hostConfig.executable, "/usr/local/bin/claude");
        assert.equal(
          cloudConfig.executable,
          "/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
        );
        assert.equal(runner.args.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        assert.ok(
          hostBearer !== undefined && hostRouting.runnerTokenHash === runnerTokenDigest(hostBearer),
        );
        assert.ok(runner.args.env[RUNNER_ENV.LINES_URL]?.startsWith(LINES_URL));
        assert.ok(
          commands.every((line) => !line.includes(hostBearer) && !line.includes(LINES_URL)),
        );
        assert.ok(
          written.some(
            (text) =>
              text.includes('[http "https://github.com/"]') &&
              text.includes(`Authorization: ${writeHeader}`),
          ),
        );
        assert.ok(written.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN));
        assert.ok(
          written.some(
            (text) =>
              text.startsWith("#!/usr/bin/env bash") &&
              text.includes(`'-n' '-H' '-u' '${AGENT_USER}'`),
          ),
        );
        assert.equal(cloudRunner?.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        assert.ok(
          cloudBearer !== undefined &&
            cloudRouting.runnerTokenHash === runnerTokenDigest(cloudBearer),
        );
        assert.equal(cloudAsk.provider, undefined);

        const rows = JSON.stringify([
          yield* hostSandboxNamed(ask.label),
          host.mac.seen.map((each) => each.sealed),
        ]);

        const spanned = spans.flatMap((span) =>
          [span.name, ...span.attributes.values()].map(String),
        );

        for (const said of [...commands, rows, ...logged, ...spanned]) {
          for (const secret of [
            GITHUB_FIXTURE_INSTALLATION_TOKEN,
            listingToken,
            writeHeader,
            PLAN_TOKEN,
          ]) {
            assert.ok(!said.includes(secret), said);
          }
        }
      }),
  );

  it.effect(
    "a host VM agent's session is recorded on the host, and opens its standing VM on the Mac with no create and no cloud call, stops there, and is deleted there",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const host = yield* repositoryAgent(api, relayInstallation(), true);

        const first = yield* host.onHost(
          deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")),
        );

        assert.ok(first.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(host.agent.id);
        yield* openTurnsEnded(host.agent);
        const db = yield* Database;

        const [recorded] = yield* db
          .select()
          .from(agentSessionSandboxTable)
          .where(eq(agentSessionSandboxTable.sessionId, first.sessionId));

        assert.ok(recorded !== undefined);
        assert.equal(recorded.provider, SANDBOX_PROVIDER.HOST);
        assert.ok(Option.isSome(yield* hostSandboxNamed(recorded.instanceId)));
        host.mac.seen.splice(0);
        const target = { userId: host.userId, conversationId: host.agent.conversationId };

        const idled = yield* host.onHost(
          runnerIdled({ target, sessionId: first.sessionId, sequence: 1 }).pipe(
            Effect.provide(host.github),
          ),
        );

        const reopened = yield* host.onHost(
          openAgentSandbox({
            sessionId: first.sessionId,
            agentId: host.agent.id,
            tags: {},
            vcpus: undefined,
            provider: SANDBOX_PROVIDER.HOST,
          }).pipe(Effect.provide(FIXTURE_IMAGE)),
        );

        yield* host.onHost(
          Effect.flatMap(hostVmSandbox, (sandbox) => sandbox.delete(recorded.instanceId)),
        );
        const kinds = host.mac.seen.map((each) => requestOf(each).kind);
        const { state } = api.memory;

        assert.equal(idled, true);
        assert.deepEqual([reopened.sandbox.name, reopened.created], [recorded.instanceId, false]);
        assert.ok(!kinds.includes(SANDBOX_REQUEST_KIND.CREATE));
        assert.ok(kinds.includes(SANDBOX_REQUEST_KIND.STOP));
        assert.equal(kinds.at(-1), SANDBOX_REQUEST_KIND.DELETE);
        assert.deepEqual(
          [state.made, state.resumed, state.stopped, state.deleted, state.touched],
          [[], [], [], [], []],
        );
      }),
  );

  it.effect(
    "a host VM agent is handed its key's public https gateway token itself in its sealed launch, never a gateway only the member's network reaches, and with no other key is refused as unreached",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LAN, ON_INTERNET]), {
          handed: [ON_INTERNET.url, ON_INTERNET.token],
        });
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LAN]), {
          refused: KEY_REFUSAL.GATEWAY_UNREACHED,
        });
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LOOPBACK]), {
          refused: KEY_REFUSAL.GATEWAY_UNREACHED,
        });
      }),
  );

  it.effect(
    "a host VM agent on a host that reaches its own loopback is handed an http gateway there before a public one behind it, still never one on the member's LAN",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(
          yield* gatewayLaunchedOnVm(
            [ON_LAN, ON_LOOPBACK, ON_INTERNET],
            HOST_REACHING_ITS_LOOPBACK,
            relayInstallation(),
          ),
          { handed: [ON_LOOPBACK.url, ON_LOOPBACK.token] },
        );
      }),
  );

  it.effect(
    "a Manager whose sandbox cannot be created leaves no workspace GitHub token being minted",
    () =>
      Effect.gen(function* () {
        const released = Promise.withResolvers<void>();

        const github = githubReaching([relayInstallation()], undefined, {}, async (sent) => {
          if (!INSTALLATION_READ.test(new URL(sent.url).pathname)) return undefined;
          await released.promise;

          return undefined;
        });

        const refusing = memorySandbox({
          refuse: (call) =>
            call === MEMORY_CALL.CREATE
              ? { status: 403, message: "the create was refused" }
              : undefined,
        });

        const { agent, sessions } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          false,
          savePlan,
          Layer.empty,
          refusing.layer,
          github,
        );

        yield* madeManagerInPlace(agent.id, { repository: null });

        yield* Effect.exit(deliveredOpen(sessions, yield* writtenLine(agent, "Triage the inbox.")));

        const minting = github.sent.filter((sent) =>
          INSTALLATION_READ.test(new URL(sent.url).pathname),
        );

        released.resolve();

        assert.deepEqual(
          minting.filter((sent) => sent.signal?.aborted !== true),
          [],
        );
      }),
  );

  it.effect(
    "a second message sent while a new repository agent's sandbox is still cloning starts no runner until the clone is done",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        const cloning = Promise.withResolvers<void>();
        const cloned = Promise.withResolvers<void>();
        const startsAtClone: number[] = [];

        api.hooks.onRun = async (env) => {
          if (!isClone({ env })) return;
          startsAtClone.push(api.commands.length);
          cloning.resolve();
          await cloned.promise;
        };

        const first = yield* Effect.forkChild(
          deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch.")),
        );

        yield* Effect.promise(() => cloning.promise);

        const second = yield* Effect.forkChild(
          deliveredOpen(sessions, yield* writtenLine(agent, "And open a pull request.")),
        );

        yield* TestClock.adjust(Duration.seconds(5));

        assert.equal(api.commands.length, 0);

        cloned.resolve();
        yield* Fiber.join(first);
        yield* Fiber.join(second);

        assert.deepEqual(startsAtClone, [0]);
        assert.equal(api.runs.filter(isClone).length, 1);
        assert.ok(api.commands.length > 0);
      }),
  );

  it.effect.each([
    { name: "fails", fails: true },
    { name: "succeeds", fails: false },
  ])(
    "a new repository agent whose clone $name asks for its other repositories' copy only after it",
    (row) =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const copies = Layer.succeed(AgentRepositoryCopies, {
          inBackground: false,
          started: (agentId) => Effect.sync(() => asked.push(agentId) > 0),
        });

        const { agent, sessions } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          copies,
        );

        const failing = new WeakSet<readonly string[]>();

        api.hooks.onRun = async (env, _command, args) => {
          if (row.fails && isClone({ env })) {
            failing.add(args);
          }
        };

        api.hooks.runExit = (args) => (failing.has(args) ? 1 : 0);

        const opened = yield* Effect.forkChild(
          Effect.exit(deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."))),
        );

        yield* TestClock.adjust(Duration.minutes(10));
        yield* Fiber.await(opened);

        assert.ok(api.runs.some(isClone));
        assert.deepEqual(asked, row.fails ? [] : [agent.id]);
      }),
  );

  it.effect(
    "a new repository agent with no seed, on a deployment that copies in the background, starts its runner without cloning, its commit identity on the whole sandbox, and leaves its checkout and that checkout's identity to that copy",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const copies = Layer.succeed(AgentRepositoryCopies, {
          inBackground: true,
          started: (agentId) => Effect.sync(() => asked.push(agentId) > 0),
        });

        const { agent, sessions } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          copies,
        );

        yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

        const handsIdentity = (env: Readonly<Record<string, string>>) =>
          Object.hasOwn(env, CHECKOUT_IDENTITY_VARIABLE.EMAIL);

        expect({
          cloned: api.runs.some(isClone),
          identitySetAtBoot: api.runs
            .filter((run) => handsIdentity(run.env))
            .map((run) => run.args.some((arg) => arg.endsWith("/bootstrap.sh"))),
          identityAwaitsCheckout: api.commands.some(
            (command) =>
              handsIdentity(command.env) &&
              command.cwd === REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT &&
              command.args.some((arg) => arg.includes("until [ -e '/workspace/repository/.git' ]")),
          ),
          asked,
        }).toEqual({
          cloned: false,
          identitySetAtBoot: [true],
          identityAwaitsCheckout: true,
          asked: [agent.id],
        });
      }),
  );

  it.effect(
    "a launch's workspace seed build starts once its turn runs, never while it is queued",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const builds = Layer.succeed(WorkspaceDriveBuilds, {
          started: (workspaceId) => Effect.sync(() => void asked.push(workspaceId)),
        });

        const { userId, agent, sessions, github } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          builds,
        );

        const sent = yield* writtenLine(agent, "Push a branch.");
        const opened = yield* deliveredOpen(sessions, sent);
        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const queued = [...asked];

        const launch = api.commands.find((command) => launchBearer(command) !== undefined);
        assert.ok(launch !== undefined);
        const launched = yield* sandboxLaunch(userId, launch);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
        });

        const post = yield* eventsRoute(reached, Layer.empty, Layer.empty, {
          options: {
            turnStarted: (started) =>
              startedTurnDriveBuilt(started).pipe(
                Effect.provide(Layer.merge(FIXTURE_IMAGE, builds)),
              ),
          },
          github,
        });

        const took = numbered(launched.firstSequence, [
          { type: RUNNER_EVENT.ACCEPTED, uuid: sent.lineId },
        ]);

        assert.equal(yield* post(launched, took), 200);
        assert.deepEqual([queued, asked], [[], [agent.organizationId]]);
      }),
  );

  it.effect(
    "an agent placed on a second provider opens, runs, and is released there, never reaching the deployment's default",
    () =>
      Effect.gen(function* () {
        const fallback = runnerSandboxApi();
        const placed = runnerSandboxApi();
        const sandboxes = onTwoProviders(fallback, placed);
        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.HOST);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(placed.commands.length > 0);

        const swept = yield* idledAndReleased(agent).pipe(Effect.provide(sandboxes));

        assert.equal(swept.published, 1);
        assert.ok(placed.sandboxes.length > 0);
        assert.ok(placed.sandboxes.every((each) => each.deleted));
        assert.deepEqual(untouched(fallback), [0, 0, 0, 0, 0]);
      }),
  );

  it.effect(
    "two agents of one workspace on two providers never open from each other's seed, and releasing one leaves the other's sandbox and seed",
    () =>
      Effect.gen(function* () {
        const ownApi = runnerSandboxApi();
        const otherApi = runnerSandboxApi();
        const sandboxes = onTwoProviders(ownApi, otherApi);

        const {
          userId,
          agent: own,
          sessions,
        } = yield* repositoryAgent(
          ownApi,
          relayInstallation(),
          false,
          savePlan,
          Layer.empty,
          sandboxes,
        );

        const taskId = own.taskId;
        assert.ok(taskId !== null);

        const other = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId,
            idempotencyKey: "start-2",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: "# Relay\n",
            prompt: null,
            repository: RELAY_FULL_NAME,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        ).agent;

        yield* placedOn(own.id, SANDBOX_PROVIDER.VERCEL);
        yield* placedOn(other.id, SANDBOX_PROVIDER.HOST);
        const seed = `snap_seed_${randomUUID()}`;
        const seedKey = { provider: SANDBOX_PROVIDER.VERCEL, namespace: "" };

        yield* recordWorkspaceSeed(own.organizationId, {
          ...seedKey,
          baseSnapshotId: FIXTURE_BASE_SNAPSHOT,
          snapshotId: seed,
          builtAt: new Date(yield* Clock.currentTimeMillis),
        });

        for (const each of [own, other]) {
          const opened = yield* deliveredOpen(sessions, yield* writtenLine(each, "Push a branch."));
          assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        }

        assert.deepEqual(
          [ownApi.sandboxes, otherApi.sandboxes].map((made) =>
            made.map((each) => each.sourceSnapshotId),
          ),
          [[seed], [undefined]],
        );

        const swept = yield* idledAndReleased(other).pipe(Effect.provide(sandboxes));

        assert.equal(swept.published, 1);
        assert.ok(otherApi.sandboxes.every((each) => each.deleted));
        assert.ok(ownApi.sandboxes.every((each) => !each.deleted));
        assert.deepEqual(
          Option.map(
            yield* workspaceSeedOf(own.organizationId, seedKey),
            (each) => each.snapshotId,
          ),
          Option.some(seed),
        );
        assert.ok(!ownApi.memory.state.goneSnapshots.has(seed));
      }),
  );

  it.effect(
    "a private Manager's turn after its owner leaves the workspace runs in a new sandbox on the new owner's credentials",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const leaver = yield* openAccount;
        const heir = yield* openAccount;
        const workspace = yield* openWorkspace(leaver);
        yield* joinWorkspace(workspace, heir);
        yield* savePlanSealedWith(leaver, RING, "leaver-plan-token");
        yield* savePlanSealedWith(heir, RING, "heir-plan-token");
        const manager = yield* openPrivateManager(leaver, workspace);
        yield* joinManager(manager.id, heir);

        const sessionsOf = (userId: string) =>
          sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

        const theirs = yield* sessionsOf(leaver);
        const ours = yield* sessionsOf(heir);
        const before = yield* deliveredOpen(theirs, yield* writtenLine(manager, "Plan the week."));
        assert.ok(before.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            Option.some(Effect.succeed(account === leaver ? theirs : ours)),
        });

        yield* managersHandedOn(leaver, workspace).pipe(
          Effect.provide(Layer.merge(services(api), reached)),
        );

        const owned = Option.getOrThrow(yield* readAgent(heir, manager.id));
        const line = yield* writtenLine(owned, "Carry on.");
        const { conversationId } = owned;
        expect(yield* recordedRuntimeSession({ userId: heir, conversationId })).toBeUndefined();

        const after = yield* deliveredOpen(ours, line);
        expect(after.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const tokens = api.commands
          .filter((command) => launchBearer(command) !== undefined)
          .map((command) => command.env[RUNNER_ENV.CLAUDE_TOKEN]);

        expect(tokens).toEqual(["leaver-plan-token", "heir-plan-token"]);
        expect(api.sandboxes.map(({ deleted }) => deleted)).toEqual([true, false]);
        expect(owned.userId).toBe(heir);
      }),
  );

  it.effect("compacts only the Stage workspace's Managers at 200K, on their launch and meter", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const adapter = claudeCodeAdapter(sessionsOptions(userId, { next: 0 }));
      yield* recordAgentStep(userId, agent.id, {
        inputTokens: 100_000,
        outputTokens: 1_000,
        systemPromptTokens: 0,
        toolDefinitionTokens: 0,
        briefTokens: 0,
        at: 0,
      });

      const compactsAt = (organizationId: string, kind: AgentKind) =>
        Effect.gen(function* () {
          const own = { ...agent, organizationId, kind };
          const { config } = yield* adapter.config(own, LAYOUT, undefined, 0, undefined);
          assert.ok(config.harness === RUNNER_HARNESS.CLAUDE_CODE);

          const { page } = yield* transcriptNewest(
            { userId, conversationId: agent.conversationId },
            { createdAt: agent.createdAt, blank: false },
            () => Effect.void,
            own,
          );

          return {
            launch: config.autoCompactWindow,
            window: page.context?.windowTokens,
            threshold: page.context?.compactionThresholdTokens,
          };
        }).pipe(Effect.provide(Layer.merge(services(api), modelCatalogLayer)));

      const uncapped = { launch: undefined, window: 1_000_000, threshold: 967_000 };

      expect(yield* compactsAt(STAGE_ORGANIZATION_ID, AGENT_KIND.MANAGER)).toEqual({
        launch: 200_000,
        window: 200_000,
        threshold: 167_000,
      });
      expect(yield* compactsAt(STAGE_ORGANIZATION_ID, AGENT_KIND.CODER)).toEqual(uncapped);
      expect(yield* compactsAt(agent.organizationId, AGENT_KIND.MANAGER)).toEqual(uncapped);

      const held = Option.getOrThrow(yield* readAgentContext(userId, agent.id));
      const stageManager = { organizationId: STAGE_ORGANIZATION_ID, kind: AGENT_KIND.MANAGER };
      expect(
        agentContextOf(stageManager, held, 1_000_000, CONVERSATION_RUNTIME.CODEX)?.windowTokens,
      ).toBe(1_000_000);
    }),
  );

  it.effect("a done task's agent is archived once a Stop its runner ignored is forced", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const { conversationId, taskId } = agent;
      assert.ok(taskId !== null);

      const reach = Layer.merge(services(api), Layer.succeed(SlackBot, slackBotOver(undefined)));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
        Effect.provide(Layer.merge(reach, settledTurnListener.pipe(Layer.provide(reach)))),
      );

      const opened = yield* deliveredOpen(
        sessions,
        yield* writtenLine(agent, "Fix the invitations."),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* runnerTook(agent.id);
      const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);
      assert.ok(turn !== undefined);

      yield* updateTask(
        userId,
        taskId,
        { status: TASK_STATUS.DONE },
        undefined,
        doneTaskArchive({ by: AGENT_ARCHIVER.MEMBER, userId }, new Set()),
      );
      const working = Option.getOrThrow(yield* readAgent(userId, agent.id)).archivedAt;

      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      yield* writer.requestTurnCancel(
        { userId, conversationId },
        { turnId: turn.id, at: new Date(yield* Clock.currentTimeMillis) },
      );

      const after = keptAfterResponse();

      const canceled = yield* sessions
        .cancel(opened.sessionId, turn.id)
        .pipe(Effect.provide(after.layer));

      const forced = yield* Effect.forkChild(after.run);
      yield* TestClock.adjust(CODER.STOP_CONFIRM);
      yield* Fiber.join(forced);
      yield* Effect.repeat(after.run, { times: 1 });

      expect(canceled.outcome).toBe(SESSION_CANCEL_OUTCOME.ACCEPTED);
      expect(working).toBeNull();
      expect(Option.getOrThrow(yield* readAgent(userId, agent.id)).archivedAt).not.toBeNull();
    }),
  );
});
