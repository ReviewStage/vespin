import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import { addWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { agentTable } from "@repo/database/schemas/agent";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { SANDBOX_GIT_CREDENTIAL, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Context, Effect, Layer, Option } from "effect";
import { expect, vi } from "vitest";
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
import { AgentImage } from "./coder-host/agent-image.js";
import { agentRepositoryRead, repositoryCredentialOf } from "./coder-host/checkout.js";
import { seedRoundStarted } from "./host-workspace-seed.js";
import { HostSandbox } from "./machine/host-sandbox.js";
import { sandboxMachine } from "./machine/sandbox-machine.js";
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

function namesMemberToken(written: string): boolean {
  const decoded = (written.match(/[A-Za-z0-9+/]{16,}={0,2}/gu) ?? []).map((run) =>
    Buffer.from(run, "base64").toString("latin1"),
  );

  return [written, ...decoded].some((each) => each.includes(GITHUB_FIXTURE_MEMBER.TOKEN));
}

it.effect("a member's own GitHub token reaches no file, command or environment of a sandbox", () =>
  Effect.gen(function* () {
    vi.stubEnv("BETTER_AUTH_SECRET", "fixture-session-secret-of-the-member-token-test");
    const sandboxes = memorySandbox();
    const service = { ...sandboxes.service, gitCredential: SANDBOX_GIT_CREDENTIAL.HEADER_FILE };

    const userId = yield* openTokenMember();
    const workspaceId = yield* openWorkspace(userId);
    const db = yield* memberDb(userId);
    yield* addWorkspaceTokenRepositories(db, workspaceId, [OWN, HELD], EPOCH);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);

    yield* Database.use((store) =>
      store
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
    const target = { userId, conversationId: agent.conversationId };
    const session = `wrun_${randomUUID()}`;
    const services = yield* Effect.context<Layer.Success<typeof SERVICES> | DatabaseServices>();
    const context = Context.add(services, SandboxRegistry, sandboxRegistryOver(service));
    const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);
    const read = Effect.provideContext(agentRepositoryRead(target, agent), services);
    const credentials = Effect.map(read, (held) => [repositoryCredentialOf(held)]);
    const setup = Effect.succeed(SETUP);

    yield* machine.open(
      {
        session,
        target,
        agent,
        harness: "Claude Code",
        beside: Effect.void,
        repositoryToken: read,
        setup,
        credentials,
      },
      ({ place }) =>
        Effect.andThen(
          machine.writeGitHubCredentials(place, credentials),
          machine.checkOutMissing(place, target, agent, setup, true),
        ),
    );

    const seedBuilder = yield* service.create({
      label: "seed",
      from: { blank: true },
      tags: {},
      env: {},
    });

    const copied = yield* Effect.gen(function* () {
      const copy = yield* agentCopyStarted(agentId, userId, session, "run-1");
      const drive = yield* driveBuildOpened(workspaceId, MEMORY_PROVIDER, DRIVE_BASE_MISSING.WAIT);

      assert.ok(drive !== null && !("waitingForBase" in drive));
      const cloudSeed = yield* driveRoundStarted(drive, 1, []);

      const macSeed = yield* seedRoundStarted({
        userId,
        deviceId: "mac",
        organizationId: workspaceId,
        name: seedBuilder.name,
        running: seedBuilder.running,
        mark: "seed-1",
        generation: 1,
        imageDigest: "",
        held: [],
        missing: [OWN, HELD].map((fullName) => ({ fullName, member: userId })),
        pruned: false,
      });

      return [copy, cloudSeed, macSeed].map((each) => each?.copies.length);
    }).pipe(
      Effect.provide(
        Layer.merge(sandboxes.layer, Layer.succeed(HostSandbox, hostSandboxOver(service))),
      ),
    );

    const { made, commands, sent, files } = sandboxes.state;

    const written = [
      JSON.stringify([made, commands, sent]),
      ...files.map(({ file }) => new TextDecoder().decode(file.contents)),
    ].join("\n");

    expect(copied).toEqual([1, 2, 2]);
    expect(written).toContain(`${ORIGIN}/api/sandbox/git-proxy/${OWN}.git`);
    expect(written).toContain(`${ORIGIN}/api/sandbox/git-proxy/${HELD}.git`);
    expect(namesMemberToken(written)).toBe(false);
  }).pipe(
    Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())),
    Effect.provide(SERVICES),
    Effect.provide(getTestDB()),
  ),
);
