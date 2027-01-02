import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { readGitHubTokenRow } from "@repo/database/models/github-token-store";
import { agentTable } from "@repo/database/schemas/agent";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openPrivateManager,
  openWorkspace,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { HostedEnvironment } from "../environment.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { openGithubUser, openTokenMember } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { bridgeIn, tunnelDependencies } from "./production.js";

const REPOSITORY = "acme/api";

const SUITE = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  FetchHttpClient.layer,
  Layer.succeed(HostedEnvironment, noHostedEnvironment),
  Layer.succeed(AgentImage, {
    ...fixtureAgentImage(),
  }),
);

it.layer(SUITE)("the tunnel's reach", (it) => {
  it.effect(
    "a teammate reaches an agent and an outsider does not, an agent on its starter's own token only where they read its repository",
    () =>
      Effect.gen(function* () {
        const starter = yield* openGithubUser();
        const reader = yield* openTokenMember({ token: "fixture-reader-token" });
        const unread = yield* openTokenMember({ token: "fixture-unread-token" });
        const outsider = yield* openGithubUser();
        const workspace = yield* openWorkspace(starter);
        yield* openWorkspace(outsider);

        for (const { member, readable } of [
          { member: reader, readable: true },
          { member: unread, readable: false },
        ]) {
          yield* joinWorkspace(workspace, member);
          const db = yield* memberDb(member);

          yield* recordRepositoryReads(
            db,
            (yield* readGitHubTokenRow(db))?.sealedToken ?? "",
            [{ repository: REPOSITORY, readable }],
            yield* DateTime.nowAsDate,
          );
        }

        const shared = yield* openAgentOnOwnTask(starter, workspace);
        const own = yield* openAgentOnOwnTask(starter, workspace);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(agentTable.id, own)),
        );

        const { reach } = yield* tunnelDependencies;

        assert.ok(Option.isSome(yield* reach(reader, shared)));
        assert.ok(Option.isSome(yield* reach(unread, shared)));
        assert.ok(Option.isNone(yield* reach(outsider, shared)));
        assert.ok(Option.isSome(yield* reach(starter, own)));
        assert.ok(Option.isSome(yield* readVisibleAgent(reader, own)));
        assert.ok(Option.isSome(yield* reach(reader, own)));
        assert.ok(Option.isNone(yield* reach(unread, own)));
      }),
  );

  it.effect("a private Manager's starter reaches it and a teammate does not", () =>
    Effect.gen(function* () {
      const starter = yield* openGithubUser();
      const teammate = yield* openGithubUser();
      const workspace = yield* openWorkspace(starter);
      yield* joinWorkspace(workspace, teammate);
      const { id } = yield* openPrivateManager(starter, workspace);
      yield* Database.use((db) =>
        db.update(agentTable).set({ repository: REPOSITORY }).where(eq(agentTable.id, id)),
      );

      const { reach } = yield* tunnelDependencies;

      assert.ok(Option.isSome(yield* reach(starter, id)));
      assert.ok(Option.isNone(yield* reach(teammate, id)));
    }),
  );

  it.effect("nobody reaches an archived agent, its starter included", () =>
    Effect.gen(function* () {
      const starter = yield* openGithubUser();
      const teammate = yield* openGithubUser();
      const workspace = yield* openWorkspace(starter);
      yield* joinWorkspace(workspace, teammate);
      const id = yield* openAgentOnOwnTask(starter, workspace);
      const { reach } = yield* tunnelDependencies;

      assert.ok(Option.isSome(yield* reach(starter, id)));
      assert.ok(Option.isSome(yield* reach(teammate, id)));

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ archivedAt: new Date(0) })
          .where(eq(agentTable.id, id)),
      );

      assert.ok(Option.isNone(yield* reach(starter, id)));
      assert.ok(Option.isNone(yield* reach(teammate, id)));
    }),
  );
});

it("a client that reads a whole workspace gets one only where the agent starts in it", () => {
  const reads = { kind: TUNNEL_KIND.MIRROR, workspace: true };
  const released = { kind: TUNNEL_KIND.MIRROR, workspace: false };

  assert.deepEqual(bridgeIn("/workspace", reads), reads);
  assert.deepEqual(bridgeIn("/workspace/acme/api", reads), released);
  assert.deepEqual(bridgeIn("/workspace", released), released);
});
