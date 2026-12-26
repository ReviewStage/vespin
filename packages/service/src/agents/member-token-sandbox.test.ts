import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  adoptedSessionSandbox,
  settledSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import { addWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { getTestDB, openAgentOnOwnTask, openHost, openWorkspace } from "@repo/database/testing";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { SANDBOX_GIT_CREDENTIAL, type SandboxGitCredential, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Context, Effect, Layer, Option } from "effect";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import {
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  memberRepositoryJson,
  openTokenMember,
} from "../testing/github-app-fake.js";
import { hostSandboxOver } from "../testing/host-sandbox-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { agentCopyStarted } from "./agent-repository-copy.js";
import { withProxiedRepositories } from "./box-git-env.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { agentRepositoryRead } from "./coder-host/checkout.js";
import { launchCredentials } from "./coder-host/runner-launch.js";
import { seedBuildOpened, seedRoundStarted } from "./host-workspace-seed.js";
import { HostSandbox } from "./machine/host-sandbox.js";
import { sandboxLifecycle, sandboxMachine } from "./machine/sandbox-machine.js";
import { driveBuildOpened, driveRoundStarted } from "./workspace-drive-build.js";
import { DRIVE_BASE_MISSING } from "./workspace-drive-build-vocabulary.js";

const ORIGIN = "https://app.test";

const OWN = "Acme/Relay";

const HELD = "Acme/Held";

const EPOCH = new Date(0);

const SETUP = {
  install: "echo installed",
  repositories: [{ repository: OWN, folder: "/workspace/repository", script: "echo set up" }],
  environment: {},
};

const SERVICES = Layer.mergeAll(
  githubReaching([], GITHUB_APP_WITH_TOKENS, {}, (sent) => {
    const { pathname } = new URL(sent.url);

    if (pathname === "/user") {
      const { ID, LOGIN } = GITHUB_FIXTURE_MEMBER;

      return Response.json({ id: Number(ID), login: LOGIN, name: null, avatar_url: "" });
    }

    const named = /^\/repos\/([^/]+)\/([^/]+)$/u.exec(pathname);

    return named === null
      ? undefined
      : Response.json(memberRepositoryJson({ owner: named[1] ?? "", name: named[2] ?? "" }, true));
  }).layer,
  Layer.succeed(HostedEnvironment, { ...noHostedEnvironment, deploymentOrigin: ORIGIN }),
  Layer.succeed(AgentImage, fixtureAgentImage()),
);

type Sandboxes = ReturnType<typeof memorySandbox>;

function writtenInto({ state }: Sandboxes): string {
  const text = new TextDecoder();

  return [
    JSON.stringify([state.made, state.commands, state.sent]),
    ...state.files.map(({ file }) => `${file.path}\n${text.decode(file.contents)}`),
  ].join("\n");
}

function namesMemberToken(written: string): boolean {
  const decoded = (written.match(/[A-Za-z0-9+/]{16,}={0,2}/gu) ?? []).map((run) =>
    Buffer.from(run, "base64").toString("latin1"),
  );

  return [written, ...decoded].some((each) => each.includes(GITHUB_FIXTURE_MEMBER.TOKEN));
}

function reached(sandboxes: Sandboxes, repositories: readonly string[]) {
  const written = writtenInto(sandboxes);

  return {
    memberToken: namesMemberToken(written),
    unproxied: repositories.filter(
      (each) => !written.includes(`${ORIGIN}/api/sandbox/git-proxy/${each}`),
    ),
  };
}

const ONLY_THROUGH_THE_PROXY = { memberToken: false, unproxied: [] };

const holding = (userId: string, workspaceId: string) =>
  Effect.flatMap(memberDb(userId), (db) =>
    addWorkspaceTokenRepositories(db, workspaceId, [OWN, HELD], EPOCH),
  );

const openAgent = (sandboxes: Sandboxes) =>
  Effect.gen(function* () {
    const userId = yield* openTokenMember();
    const workspaceId = yield* openWorkspace(userId);
    yield* holding(userId, workspaceId);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          repository: OWN,
          githubAccess: GITHUB_ACCESS.TOKEN,
          sandboxProvider: MEMORY_PROVIDER,
        })
        .where(eq(agentTable.id, agentId)),
    );
    const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
    assert.ok(hasRepository(agent));

    return {
      agent,
      target: { userId, conversationId: agent.conversationId },
      session: `wrun_${randomUUID()}`,
      context: (gitCredential: SandboxGitCredential) =>
        Effect.map(Effect.context<DatabaseServices>(), (context) =>
          Context.add(
            context,
            SandboxRegistry,
            sandboxRegistryOver({ ...sandboxes.service, gitCredential }),
          ),
        ),
    };
  });

beforeAll(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "fixture-session-secret-of-the-member-token-test");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

it.layer(getTestDB())("a repository held on a member's own GitHub token", (it) => {
  it.effect.each(Object.values(SANDBOX_GIT_CREDENTIAL))(
    "is launched, set up, and sent messages in a new %s box with the token in none of its files, commands or environment",
    (gitCredential) =>
      Effect.gen(function* () {
        const sandboxes = memorySandbox();
        const { agent, target, session, context } = yield* openAgent(sandboxes);
        const held = yield* context(gitCredential);
        const services = yield* Effect.context<Layer.Success<typeof SERVICES> | DatabaseServices>();
        const credentials = Effect.provideContext(launchCredentials(agent), services);

        yield* sandboxMachine((effect) => Effect.runPromise(effect), held).open(
          {
            session,
            target,
            agent,
            harness: "Claude Code",
            beside: Effect.void,
            repositoryToken: Effect.provideContext(agentRepositoryRead(target, agent), services),
            setup: Effect.succeed(SETUP),
            credentials,
          },
          ({ place, name }) => {
            const machine = sandboxMachine((effect) => Effect.runPromise(effect), held);

            return Effect.andThen(
              sandboxLifecycle(held).writeGitHubCredentials(
                place,
                withProxiedRepositories(place, agent, credentials),
              ),
              machine.launchRunner(place, {
                env: {},
                userId: target.userId,
                agentId: agent.id,
                name,
                layout: { cwd: "/workspace/repository", checkoutPath: "/workspace/repository" },
                ready: Effect.succeed("ready"),
                mark: { firstSequence: 0 },
                firstLines: () => Effect.succeed(undefined),
                abandon: () => Effect.void,
              }),
            );
          },
        );

        expect(sandboxes.state.commands.map((each) => each.ask.command)).toContain("node");
        expect(reached(sandboxes, [OWN])).toEqual(ONLY_THROUGH_THE_PROXY);
      }).pipe(Effect.provide(SERVICES)),
  );

  it.effect("is cloned again into a resumed box that lost its checkout without the token", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({
        run: ({ ask }) =>
          ask.command === "test" || ask.args.includes("/workspace/repository/.git/config")
            ? { exitCode: 1, stdout: "", stderr: "" }
            : undefined,
      });

      const { agent, target, session, context } = yield* openAgent(sandboxes);
      const standing = sandboxes.stand({ name: `box_${randomUUID()}` });
      const home = { provider: MEMORY_PROVIDER, namespace: "" };
      yield* settledSessionSandbox(
        { sessionId: session, agentId: agent.id, recordedAt: EPOCH },
        home,
        Effect.succeed({ ...home, instanceId: standing.name }),
      );

      const machine = sandboxMachine(
        (effect) => Effect.runPromise(effect),
        yield* context(SANDBOX_GIT_CREDENTIAL.HELPER),
      );

      const found = Option.getOrThrow(yield* machine.findPlace(target.userId, session));
      const { place } = yield* machine.resume(found, agent);
      yield* machine.checkOutMissing(place, target, agent, Effect.succeed(SETUP), false);

      expect(sandboxes.state.commands.map((each) => each.ask.env?.APP_CLONE_URL)).toContain(
        `https://github.com/${OWN}.git`,
      );
      expect(reached(sandboxes, [OWN])).toEqual(ONLY_THROUGH_THE_PROXY);
    }).pipe(Effect.provide(SERVICES)),
  );

  it.effect("is copied beside an agent's own repository without the token", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const { agent, target, session } = yield* openAgent(sandboxes);
      const { name } = sandboxes.stand({ name: `box_${randomUUID()}` });
      yield* adoptedSessionSandbox(
        { sessionId: session, agentId: agent.id, recordedAt: EPOCH },
        { provider: MEMORY_PROVIDER, namespace: "", instanceId: name },
      );

      const copy = yield* agentCopyStarted(agent.id, target.userId, session, "run-1").pipe(
        Effect.provide(sandboxes.layer),
      );

      expect(copy?.copies.map((each) => each.folder)).toEqual(["acme/held"]);
      expect(reached(sandboxes, [HELD])).toEqual(ONLY_THROUGH_THE_PROXY);
    }).pipe(Effect.provide(SERVICES)),
  );

  it.effect("is copied into a cloud workspace seed without the token", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const userId = yield* openTokenMember();
      const workspaceId = yield* openWorkspace(userId);
      yield* holding(userId, workspaceId);

      const round = yield* Effect.gen(function* () {
        const builder = yield* driveBuildOpened(
          workspaceId,
          MEMORY_PROVIDER,
          DRIVE_BASE_MISSING.WAIT,
        );

        assert.ok(builder !== null && !("waitingForBase" in builder));

        return yield* driveRoundStarted(builder, 1, []);
      }).pipe(Effect.provide(sandboxes.layer));

      expect(round?.copies.map((each) => each.folder).toSorted()).toEqual([
        "acme/held",
        "acme/relay",
      ]);
      expect(reached(sandboxes, [OWN, HELD])).toEqual(ONLY_THROUGH_THE_PROXY);
    }).pipe(Effect.provide(SERVICES)),
  );

  it.effect("is copied into a Mac's workspace seed without the token", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const host = yield* openHost(yield* openTokenMember());

      const key = {
        userId: host.userId,
        deviceId: host.deviceId,
        organizationId: host.organizationId,
      };

      yield* holding(host.userId, host.organizationId);
      yield* Database.use((db) =>
        db
          .update(device)
          .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS, DEVICE_CAPABILITY.VM_SEEDS] })
          .where(eq(device.id, host.deviceId)),
      );

      const mac = Layer.succeed(HostSandbox, {
        ...hostSandboxOver(sandboxes.service),
        pinnedImage: Effect.succeedSome(`sha256:${"ab".repeat(32)}`),
        seedBuilderOpened: (ask) =>
          sandboxes.service.create({ label: ask.name, from: { blank: true }, tags: {}, env: {} }),
      });

      const round = yield* Effect.gen(function* () {
        const builder = yield* seedBuildOpened(key);
        assert.ok(builder !== null);

        return yield* seedRoundStarted(builder);
      }).pipe(Effect.provide(Layer.merge(sandboxes.layer, mac)));

      expect(round?.copies.map((each) => each.folder).toSorted()).toEqual([
        "acme/held",
        "acme/relay",
      ]);
      expect(reached(sandboxes, [OWN, HELD])).toEqual(ONLY_THROUGH_THE_PROXY);
    }).pipe(Effect.provide(SERVICES)),
  );
});
