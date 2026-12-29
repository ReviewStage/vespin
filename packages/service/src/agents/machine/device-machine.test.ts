import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { INPUT_LINE } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  claimDeviceAgentRequest,
  deviceAgentLinesWaiting,
  deviceAgentRequestsWaiting,
} from "@repo/database/models/device-agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { turns } from "@repo/database/schemas/storage";
import { DEVICE_LAYOUT, deviceDb, getTestDB } from "@repo/database/testing";
import {
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_CAPABILITY,
  type DeviceAgentAnswer,
  HOST_UPDATE,
} from "@repo/features/device-agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, Viewer } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Exit, Fiber, Layer, Option, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";
import { TURN_STATUS } from "../../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { BLOB_STORE_OPERATION } from "../../storage/blob-store.js";
import { storeDeviceAgentAnswer } from "../../storage/queue-bytes.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { GITHUB_FIXTURE_BOT, githubReaching, NO_GITHUB } from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { openLocalAgent } from "../../testing/local-agent.js";
import { runnerIdled } from "../coder-host/runner-sessions.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { RUNTIME_REFUSAL } from "../sessions/agent-sessions.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { LaunchRefused } from "./agent-machine.js";
import { deviceMachine } from "./device-machine.js";

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;
const BEARER = "fixture-runner-bearer-0123456789";
const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";
const FIRST_LINES = '{"harness":"claude_code"}\n{"type":"message"}\n';
const ENV = { CLAUDE_CODE_OAUTH_TOKEN: PLAN_TOKEN, APP_RUNNER_BEARER: BEARER };

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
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
      layout: { cwd: "/checkout", checkoutPath: "/checkout" },
      ready: Effect.void,
      mark: { firstSequence: 4 },
      firstLines: () => Effect.succeed(FIRST_LINES),
      abandon: () => Effect.void,
    });
  });

const hostAnswered = (userId: string, deviceId: string, answer: DeviceAgentAnswer) =>
  Effect.gen(function* () {
    while ((yield* deviceAgentRequestsWaiting(yield* deviceDb(userId, deviceId))).length === 0) {
      yield* Effect.yieldNow;
    }

    const [request] = yield* deviceAgentRequestsWaiting(yield* deviceDb(userId, deviceId));
    assert.ok(request !== undefined, "a request waits for the Mac");
    yield* claimDeviceAgentRequest(
      scopedDb(yield* Database).for(Viewer.cases.Device.make({ userId, deviceId })),
      request.id,
    );
    yield* storeDeviceAgentAnswer(yield* deviceDb(userId, deviceId), request.id, answer);
    yield* TestClock.adjust("1 second");

    return { kind: request.kind, args: request.args };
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

        const first = yield* claimedDeviceAgentLine(
          yield* deviceDb(opened.userId, opened.deviceId),
          handle.command,
        );

        const second = yield* claimedDeviceAgentLine(
          yield* deviceDb(opened.userId, opened.deviceId),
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

    it.effect("an idle runner whose host waits to update is handed its retire line", () =>
      Effect.gen(function* () {
        const { userId, deviceId, agent, session, handle } = yield* Effect.flatMap(
          openLocalAgent(),
          (opened) => Effect.map(launched(opened), ({ handle }) => ({ ...opened, handle })),
        );

        const db = yield* Database;
        yield* db.insert(turns).values({
          id: randomUUID(),
          userId,
          conversationId: agent.conversationId,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.SETTLED,
        });
        yield* db
          .update(device)
          .set({ updatePhase: HOST_UPDATE.WAITING })
          .where(eq(device.id, deviceId));

        const retired = yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: session,
          sequence: 5,
        });

        const waiting = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));

        assert.equal(retired, true);
        assert.ok(
          waiting.some(
            (line) =>
              line.id !== handle.command &&
              JSON.stringify(line.payload).includes(INPUT_LINE.RETIRE),
          ),
        );
      }),
    );

    it.effect("an agent whose device was deleted is refused as removed, never held as away", () =>
      Effect.gen(function* () {
        const opened = yield* openLocalAgent();
        const db = yield* Database;
        yield* db.delete(device).where(eq(device.id, opened.deviceId));
        const agent = Option.getOrThrow(yield* readAgent(opened.userId, opened.agent.id));

        const launch = yield* Effect.flip(launched(opened));
        const layout = yield* Effect.flip((yield* deviceMachine).layout(agent));

        for (const refused of [launch, layout]) {
          expect(refused).toBeInstanceOf(LaunchRefused);
          expect(refused).toHaveProperty("runtimeRefusal", RUNTIME_REFUSAL.DEVICE_REMOVED);
        }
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
      { in: "a repository", installation: 34, repository: "Acme/Relay" },
      { in: "no repository", installation: 35, repository: null },
    ])(
      "an agent in $in with its own folder per repository is launched where it started, its line naming every connected repository and the branch to make each at",
      ({ installation: id, repository: own }) =>
        Effect.gen(function* () {
          const installation = {
            ...relayInstallation(id),
            repositories: [
              { owner: "Acme", name: "Relay", defaultBranch: "trunk" },
              { owner: "Acme", name: "Api", defaultBranch: "main" },
            ],
          };

          const agentsFolder = `${DEVICE_LAYOUT.home}/.vespin/agents`;
          const opened = yield* openLocalAgent({ installation, cwd: agentsFolder });

          const folder = `${agentsFolder}/${opened.agent.id}`;
          const cwd = own === null ? folder : agentsFolder;
          const [first, second] = own === null ? ["Acme/Api", "Acme/Relay"] : [own, "Acme/Api"];

          if (own === null) {
            yield* Database.use((db) =>
              db
                .update(agentTable)
                .set({ repository: null, cwd })
                .where(eq(agentTable.id, opened.agent.id)),
            );
            yield* Database.use((db) =>
              db.execute(
                sql`insert into agent_repository (agent_id, repository, position, base_branch) values (${opened.agent.id}, 'Acme/Api', 1, 'release'), (${opened.agent.id}, 'Acme/Relay', 2, 'beta')`,
              ),
            );
          }

          const github = githubReaching([installation]);
          const { handle } = yield* launched(opened).pipe(Effect.provide(github.layer));
          const db = yield* Database;

          const [row] = yield* db
            .select({ payload: deviceAgentLine.payload })
            .from(deviceAgentLine)
            .where(eq(deviceAgentLine.id, handle.command));

          const { checkoutPath, repository, workspace } = Object(row?.payload);
          const machine = yield* (yield* deviceMachine).onSession(opened.session);

          assert.deepEqual(
            { checkoutPath, repository, workspace },
            {
              checkoutPath: `${folder}/${first.toLowerCase()}`,
              repository: first,
              workspace: {
                cwd,
                repositories: [
                  { repository: first, branch: own === null ? "release" : "trunk" },
                  { repository: second, branch: own === null ? "beta" : null },
                ],
              },
            },
          );
          assert.equal(yield* machine.checkoutPath, own === null ? folder : checkoutPath);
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
      "a Mac whose host takes uploads probes a file and puts it to the presigned address itself, and one whose host does not reads it back as before, asked nothing new",
      () =>
        Effect.gen(function* () {
          const { userId, deviceId, session } = yield* openLocalAgent();
          const machine = yield* (yield* deviceMachine).onSession(session);
          const path = "/Users/dev/.vespin/agents/screenshot.png";
          const head = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

          const presigned = {
            url: "https://store.blob.example/agent/screenshot.png?signature=fixture",
            headers: { "x-content-type": "image/png", "x-allow-overwrite": "0" },
          };

          assert.equal(yield* machine.selfUpload, undefined);
          assert.deepEqual(
            yield* deviceAgentRequestsWaiting(yield* deviceDb(userId, deviceId)),
            [],
          );

          yield* registerDevice(userId, {
            id: deviceId,
            name: "Studio",
            ...DEVICE_LAYOUT,
            capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN, DEVICE_CAPABILITY.UPLOAD_FILE],
          });
          const upload = yield* machine.selfUpload;
          assert.ok(upload !== undefined, "a host that takes uploads puts the file itself");

          const probing = yield* Effect.forkChild(upload.probe(path, 12));

          const probed = yield* hostAnswered(userId, deviceId, {
            kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE,
            size: 70_000_000,
            head,
          });

          const uploading = yield* Effect.forkChild(upload.upload(path, presigned));

          const uploaded = yield* hostAnswered(userId, deviceId, {
            kind: DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE,
            uploaded: true,
          });

          assert.deepEqual(
            [probed, yield* Fiber.join(probing)],
            [
              { kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE, args: { path, headBytes: 12 } },
              { size: 70_000_000, head },
            ],
          );
          assert.deepEqual(uploaded, {
            kind: DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE,
            args: { path, ...presigned },
          });
          yield* Fiber.join(uploading);
        }),
    );

    it.effect(
      "a Mac whose host fetches files is handed a stored file's presigned address to fetch itself, and one whose host does not is laid out to read it back as before",
      () =>
        Effect.gen(function* () {
          const { userId, deviceId, session, agent } = yield* openLocalAgent();
          const machine = yield* deviceMachine;
          const path = "/Users/dev/.vespin/attachments/line/0-recording.mp4";

          const file = {
            path,
            mode: 0o600,
            blobKey: "attachments/recording",
            byteCount: 5_000_000,
          };

          const before = (yield* machine.layout(agent)).fetchesFiles;

          yield* registerDevice(userId, {
            id: deviceId,
            name: "Studio",
            ...DEVICE_LAYOUT,
            capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN, DEVICE_CAPABILITY.FETCH_FILE],
          });
          const after = (yield* machine.layout(agent)).fetchesFiles;
          const place = Option.getOrUndefined(yield* machine.findPlace(userId, session));
          assert.ok(place?.running !== undefined, "a local agent's place always stands");

          const fetching = yield* Effect.forkChild(machine.fetchFiles(place.running, [file]));

          const asked = yield* hostAnswered(userId, deviceId, {
            kind: DEVICE_AGENT_REQUEST_KIND.FETCH_FILE,
            fetched: true,
          });

          yield* Fiber.join(fetching);

          const { url, ...rest } = Schema.decodeUnknownSync(
            Schema.Struct({
              path: Schema.String,
              mode: Schema.Int,
              byteCount: Schema.Int,
              url: Schema.String,
            }),
          )(asked.args);

          const address = new URL(url);

          assert.deepEqual(
            [
              before,
              after,
              asked.kind,
              rest,
              address.pathname,
              address.searchParams.get("operation"),
            ],
            [
              false,
              true,
              DEVICE_AGENT_REQUEST_KIND.FETCH_FILE,
              { path, mode: 0o600, byteCount: 5_000_000 },
              `/${file.blobKey}`,
              BLOB_STORE_OPERATION.PRESIGN_GET,
            ],
          );
        }),
    );
  },
);
