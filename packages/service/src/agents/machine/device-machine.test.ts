import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { CLAUDE_EXECUTABLE, LINUX_ARCH } from "@repo/agent-runner/pins";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { DEVICE_LAYOUT, getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Exit, Layer, Option, Redacted } from "effect";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { GITHUB_FIXTURE_BOT, githubReaching, NO_GITHUB } from "../../testing/github-app-fake.js";
import { openLocalAgent } from "../../testing/local-agent.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { AgentMachine } from "./agent-machine.js";
import { agentMachinesLayer } from "./agent-machines.js";
import { deviceMachine } from "./device-machine.js";

const NO_RUN = () => Promise.reject(new Error("no sandbox command runs here"));

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;
const BEARER = "fixture-runner-bearer-0123456789";
const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";
const FIRST_LINES = '{"harness":"claude_code"}\n{"type":"message"}\n';
const ENV = { CLAUDE_CODE_OAUTH_TOKEN: PLAN_TOKEN, APP_RUNNER_BEARER: BEARER };

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const launched = (opened: Effect.Success<ReturnType<typeof openLocalAgent>>) =>
  Effect.gen(function* () {
    const machine = yield* deviceMachine;
    const found = Option.getOrUndefined(yield* machine.findPlace(opened.userId, opened.session));
    assert.ok(found?.running !== undefined, "a local agent's place always stands");

    return yield* machine.launchRunner(found.running, {
      env: ENV,
      userId: opened.userId,
      agentId: opened.agent.id,
      name: found.name,
      ready: Effect.void,
      firstLines: () => Effect.succeed({ lines: FIRST_LINES, mark: { firstSequence: 4 } }),
      abandon: () => Effect.void,
    });
  });

const relayInstallation = (id: number) => ({
  id,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Relay", defaultBranch: "trunk" }],
});

const NO_REACH = Layer.mergeAll(
  NO_GITHUB,
  memorySandbox().layer,
  memoryBlobStore().layer,
  // SAFETY: a Mac's agent has no sandbox to wake, so no call of it is ever made.
  Layer.succeed(AgentSandbox, {} as AgentSandboxService),
);

it.layer(Layer.mergeAll(getTestDB(), Layer.succeed(HostedEnvironment, ENVIRONMENT), NO_REACH))(
  "a local agent's machine",
  (it) => {
    it.effect("a launch's secrets are sealed in its line and handed over open once", () =>
      Effect.gen(function* () {
        const opened = yield* openLocalAgent();
        const { handle } = yield* launched(opened);
        const db = yield* Database;

        const [row] = yield* db
          .select({ sealed: deviceAgentLine.sealedSecrets, payload: deviceAgentLine.payload })
          .from(deviceAgentLine)
          .where(eq(deviceAgentLine.id, handle.command));

        const stored = JSON.stringify(row);

        const first = yield* claimedDeviceAgentLine(opened.userId, opened.deviceId, handle.command);

        const second = yield* claimedDeviceAgentLine(
          opened.userId,
          opened.deviceId,
          handle.command,
        );

        const [after] = yield* db
          .select({ sealed: deviceAgentLine.sealedSecrets })
          .from(deviceAgentLine)
          .where(eq(deviceAgentLine.id, handle.command));

        assert.notEqual(row?.sealed ?? null, null, "the line carries its secrets sealed");

        for (const secret of [BEARER, PLAN_TOKEN, Buffer.from(BEARER).toString("base64")]) {
          assert.ok(!stored.includes(secret), "no secret stands in the row in the clear");
        }

        assert.deepEqual(
          Option.map(first, (claimed) => ("secrets" in claimed ? claimed.secrets : undefined)),
          Option.some({ env: ENV, stdin: FIRST_LINES }),
        );
        assert.ok(Option.isNone(second), "a line is claimed once");
        assert.equal(after?.sealed, null, "the claim clears the row's copy");
      }),
    );

    it.effect(
      "a launch in a repository carries who its commits are by and the default branch GitHub names, which the Mac makes a new checkout at",
      () =>
        Effect.gen(function* () {
          const installation = relayInstallation(33);
          const opened = yield* openLocalAgent({ installation, keepsIdentity: true });
          const github = githubReaching([installation]);
          const { handle } = yield* launched(opened).pipe(Effect.provide(github.layer));
          const db = yield* Database;

          const [row] = yield* db
            .select({ payload: deviceAgentLine.payload })
            .from(deviceAgentLine)
            .where(eq(deviceAgentLine.id, handle.command));

          const { defaultBranch, identity } = Object(row?.payload);

          assert.deepEqual(
            { defaultBranch, identity },
            {
              defaultBranch: "trunk",
              identity: {
                name: GITHUB_FIXTURE_BOT.login,
                email: `${GITHUB_FIXTURE_BOT.id}+${GITHUB_FIXTURE_BOT.login}@users.noreply.github.com`,
              },
            },
          );
        }),
    );

    it.effect.each([
      {
        host: "a Mac that keeps its checkout's own launches, its line carrying none",
        installation: 31,
        keepsIdentity: true,
        launches: true,
        lines: [false],
      },
      {
        host: "an older Mac, which sets what it is handed at every launch, is refused the launch",
        installation: 32,
        keepsIdentity: false,
        launches: false,
        lines: [],
      },
    ])(
      "with GitHub out of reach for the commit identity, $host",
      ({ installation, keepsIdentity, launches, lines }) =>
        Effect.gen(function* () {
          const opened = yield* openLocalAgent({
            installation: relayInstallation(installation),
            keepsIdentity,
          });

          const ended = yield* Effect.exit(launched(opened));
          const db = yield* Database;

          const queued = yield* db
            .select({ payload: deviceAgentLine.payload })
            .from(deviceAgentLine)
            .where(eq(deviceAgentLine.agentId, opened.agent.id));

          assert.equal(Exit.isSuccess(ended), launches);
          assert.deepEqual(
            queued.map((line) => Object.hasOwn(Object(line.payload), "identity")),
            lines,
          );
        }),
    );

    it.effect(
      "an agent on a Mac that runs in a VM there is laid out and found as a sandbox, never as the Mac's own folder",
      () =>
        Effect.gen(function* () {
          const opened = yield* openLocalAgent();

          const machine = yield* AgentMachine.pipe(
            Effect.provide(agentMachinesLayer({ run: NO_RUN })),
          );

          const onMac = yield* machine.layout(opened.agent);
          const foundOnMac = yield* machine.findPlace(opened.userId, opened.session);

          yield* Database.use((db) =>
            db.update(agentTable).set({ inVm: true }).where(eq(agentTable.id, opened.agent.id)),
          );

          const inVm = yield* machine.layout({ ...opened.agent, inVm: true });
          const foundInVm = yield* machine.findPlace(opened.userId, opened.session);

          assert.deepEqual(
            [onMac.claudeExecutable, inVm.claudeExecutable],
            [DEVICE_LAYOUT.claudeExecutable, CLAUDE_EXECUTABLE[LINUX_ARCH.ARM64]],
          );
          assert.deepEqual(
            [Option.isSome(foundOnMac), Option.isSome(foundInVm)],
            [true, false],
            "the Mac's place stands for its folder agent alone; the VM agent's sandbox is not yet made",
          );
        }),
    );
  },
);
