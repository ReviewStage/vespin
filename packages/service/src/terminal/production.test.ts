import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { readGitHubTokenRow } from "@repo/database/models/github-token-store";
import { agentTable } from "@repo/database/schemas/agent";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Layer, Option, Result } from "effect";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { HostedEnvironment } from "../environment.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { NO_GITHUB, openGithubUser, openTokenMember } from "../testing/github-app-fake.js";
import { movedOntoHostVm } from "../testing/host-vm-agent.js";
import { relayDependencies } from "./production.js";

const REPOSITORY = "acme/api";

const SUITE = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  NO_GITHUB,
  Layer.succeed(AgentImage, {
    ...fixtureAgentImage(),
  }),
  Layer.succeed(HostedEnvironment, {
    posthogPersonalApiKey: undefined,
    posthogProjectId: undefined,
    posthogApiHost: undefined,
    posthogProjectApiKey: undefined,
    posthogIngestHost: undefined,
    cronSecret: undefined,
    githubWebhookSecret: undefined,
    providerKeyEncryptionKeys: undefined,
    titleAnthropicApiKey: undefined,
    voiceOpenAiApiKey: undefined,
    suggestionsOpenAiApiKey: undefined,
    previewApiKeys: {},
    onPreview: false,
  }),
);

it.layer(SUITE)("the Terminal's reach", (it) => {
  it.effect(
    "a teammate reaches an agent and an outsider does not, an agent on its starter's own token included",
    () =>
      Effect.gen(function* () {
        const starter = yield* openGithubUser();
        const reader = yield* openTokenMember({ token: "fixture-reader-token" });
        const outsider = yield* openGithubUser();
        const workspace = yield* openWorkspace(starter);
        yield* openWorkspace(outsider);
        yield* joinWorkspace(workspace, reader);
        const sealed = (yield* readGitHubTokenRow(reader))?.sealedToken ?? "";

        yield* recordRepositoryReads(
          reader,
          sealed,
          [{ repository: REPOSITORY, readable: true }],
          yield* DateTime.nowAsDate,
        );

        const shared = yield* openAgentOnOwnTask(starter, workspace);
        const own = yield* openAgentOnOwnTask(starter, workspace);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(agentTable.id, own)),
        );

        const { reach } = yield* relayDependencies;

        assert.ok(Option.isSome(yield* reach(reader, shared)));
        assert.ok(Option.isNone(yield* reach(outsider, shared)));
        assert.ok(Option.isSome(yield* reach(starter, own)));
        assert.ok(Option.isSome(yield* readVisibleAgent(reader, own)));
        assert.ok(Option.isSome(yield* reach(reader, own)));
      }),
  );

  it.effect("an agent in a VM on its Mac is refused its Terminal before anything runs there", () =>
    Effect.gen(function* () {
      const starter = yield* openGithubUser();
      const workspace = yield* openWorkspace(starter);
      const inVm = yield* openAgentOnOwnTask(starter, workspace);
      yield* movedOntoHostVm(starter, inVm, "Studio Mac");

      const { reach } = yield* relayDependencies;

      assert.ok(Result.isFailure(yield* Effect.result(reach(starter, inVm))));
    }),
  );
});
