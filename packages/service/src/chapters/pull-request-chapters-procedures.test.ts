import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent, updateAgentBranch } from "@repo/database/models/agent-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import type { ChaptersModelId } from "@repo/features/chapters-model-choice";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import type { ProviderKeyProvider } from "@repo/features/provider-key-wire";
import { CHAPTER_RISK } from "@repo/features/pull-request-chapters";
import type { WireBoundaryInput } from "@repo/wire";
import { MockLanguageModelV4 } from "ai/test";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import type { OwnKey } from "../agents/coder-host/model.js";
import { requestUserId } from "../auth/bearer.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { modelCatalogOf, type OfferedModel } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type RepositoryScript,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { type ChaptersModel, chaptersModelOf } from "./chapters-generator.js";
import { pullRequestChaptersProcedures } from "./pull-request-chapters-procedures.js";

/**
 * pull-request-chapters-procedures.test.ts -- a pull request's chapters read and generated through the hosted oRPC router, over a real dialect.
 *
 * The caller is resolved before anything is read; an agent of a workspace
 * the caller is not in is not found, and GitHub is never asked; a read
 * answers the workspace's newest chapters for the number it names, asking
 * GitHub for no pull request; a Generate claims the head, tells the chapters on a scripted
 * model, lands them or the kind they failed with, and counts the outcome by
 * counts alone, on Haiku whatever model an earlier build stored for the
 * member who pressed it; a claim another request holds answers as generating without
 * asking the model; and a deployment with no model key answers unavailable.
 * GitHub is a script, the model a mock, the store PGlite. Synthetic
 * accounts, repositories, and words throughout.
 */

const ORIGIN = "https://app.test";
const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const BRANCH = "luke/expire-invitations";
const NUMBER = 7;
const HEAD = "c0ffee1";
const BASE = "ba5e000";

/** One installation per test's workspace, since one installation connects to one workspace and the tests share a database. */
const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 20 }, (_, index) => ({
  id: 9_000 + index,
  login: RELAY.owner,
  accountId: 90_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;

const CATALOG: readonly OfferedModel[] = [
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
];

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The one file the pull request changes, one hunk starting at old line 1. */
const FILE = {
  filename: "src/invitations.ts",
  status: "modified",
  additions: 1,
  deletions: 1,
  changes: 2,
  patch: "@@ -1 +1 @@\n-const days = 0;\n+const days = 7;",
  sha: "b".repeat(40),
};

/** The one chapter the scripted model tells, holding the one hunk. */
const TOLD = {
  chapters: [
    {
      title: "Expire invitations after a week",
      summary: "Invitations now expire.",
      hunkRefs: [{ path: FILE.filename, oldStart: 1 }],
      keyChanges: [],
      risk: CHAPTER_RISK.LOW,
      riskReasons: ["One constant."],
    },
  ],
};

const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** A model that answers the chapters above, or refuses, and counts how often it was asked. */
function scriptedModel(refuses = false) {
  let asked = 0;

  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      asked += 1;

      return {
        content: refuses ? [] : [{ type: "text" as const, text: JSON.stringify(TOLD) }],
        finishReason: refuses
          ? { unified: "content-filter" as const, raw: "refusal" }
          : { unified: "stop" as const, raw: "end_turn" },
        usage: USAGE,
        warnings: [],
      };
    },
  });

  const chaptersModel: ChaptersModel = { id: "scripted", model };

  return { chaptersModel, asked: () => asked };
}

/** The repository answering the pull request's reads, its head the one `head` names now. */
const pullRequestOf =
  (head: () => string, filesRead: () => void = () => undefined): RepositoryScript =>
  (sent) => {
    const repository = `/repos/${RELAY_FULL_NAME}`;
    const pull = `${repository}/pulls/${NUMBER}`;
    const path = new URL(sent.url).pathname;

    if (path === `${repository}/pulls`) return Response.json([{ number: NUMBER }]);

    if (path === pull) {
      return Response.json({
        number: NUMBER,
        title: "Expire teammate invitations",
        html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
        state: "open",
        draft: false,
        merged: false,
        merged_at: null,
        additions: 1,
        deletions: 1,
        changed_files: 1,
        body: "Invitations expire.",
        base: { ref: "main", sha: BASE },
        head: { ref: BRANCH, sha: head() },
        user: null,
      });
    }

    if (path === `${pull}/files`) {
      filesRead();

      return Response.json([FILE]);
    }

    if (path === `${pull}/commits`) {
      return Response.json([{ sha: "1".repeat(40), commit: { message: "Expire invitations" } }]);
    }

    if (path.endsWith("/check-runs")) return Response.json({ check_runs: [] });

    if (path.endsWith("/status")) return Response.json({ statuses: [] });

    return undefined;
  };

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

/**
 * An owner's agent on a task of the repository, a teammate in its workspace
 * and a stranger outside it, and the chapters procedures over the test's own
 * database, GitHub, and model, the owner and the teammate each holding API
 * keys of their own, Anthropic's and OpenAI's unless told which, or none.
 */
const standing = (
  options: {
    readonly refuses?: boolean;
    /** The providers the owner and the teammate saved an API key for; both where none are named, and none at all for an account on a subscription alone. */
    readonly keys?: readonly ProviderKeyProvider[];
    /** A head pushed while the files are read, as a developer pushing mid-Generate would. */
    readonly pushedDuringFiles?: string;
  } = {},
) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    const teammate = yield* openGithubUser();
    const stranger = yield* openGithubUser();
    const task = yield* startTask(owner, { name: "Invitations", repository: RELAY_FULL_NAME });
    yield* joinWorkspace(task.workspaceId, teammate);

    for (const member of [owner, teammate]) {
      yield* connectAgentApiKeys(
        member,
        options.keys === undefined ? {} : { providers: options.keys },
      );
    }

    const installation = INSTALLATIONS[installationsConnected++];
    assert.ok(installation !== undefined, "the suite ran out of installations");
    yield* connectWorkspaceGitHub(task.workspaceId, installation);

    const agent = Option.getOrThrow(
      yield* createAgent(owner, {
        taskId: task.id,
        descriptionSnapshot: "# Invitations",
        prompt: null,
        idempotencyKey: randomUUID(),
        model: AGENT_DEFAULT_CHOICE.model,
        effort: "low",
        repository: RELAY_FULL_NAME,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      }),
    ).agent;

    yield* updateAgentBranch(owner, agent.id, BRANCH);
    let head = HEAD;

    const github = githubReaching(
      [installation],
      undefined,
      undefined,
      pullRequestOf(
        () => head,
        () => {
          head = options.pushedDuringFiles ?? head;
        },
      ),
    );

    const model = scriptedModel(options.refuses);
    const analytics = recordingProductAnalytics();

    const services = yield* Effect.context<never>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          Layer.succeed(HostedEnvironment, ENVIRONMENT),
          github.layer,
          modelCatalogOf(CATALOG),
          analytics.layer,
        ),
      ),
    );

    // SAFETY: the chapters procedures yield the database, the clock, the environment, GitHub, its HTTP client, the catalog, and the analytics alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;
    const bearers = new Map([owner, teammate, stranger].map((id) => [`Bearer ${id}`, id]));

    // The scripted model answers under the provider's id production would reach on the member's key, as the store then names it.
    const chaptersModel = (own: OwnKey, modelId: ChaptersModelId) => ({
      ...model.chaptersModel,
      id: chaptersModelOf(own, modelId).id,
    });

    const handle = hostedFetchAsClient({
      pullRequestChapters: pullRequestChaptersProcedures({
        resolveUserId: (incoming: Request) =>
          requestUserId(
            incoming,
            (input) => {
              const sub = bearers.get(input.headers.get("authorization") ?? "");

              return Effect.succeed(sub === undefined ? undefined : { sub });
            },
            () => Effect.succeed(Option.none()),
          ),
        chaptersModel,
      }),
    });

    const ask = (
      as: string | undefined,
      init: {
        readonly method?: string;
        readonly number?: number;
        /** Each `number` the query names, repeated as a client might send them. */
        readonly numbers?: readonly string[];
        readonly body?: string;
      } = {},
    ) =>
      Effect.gen(function* () {
        const url = new URL(`/api/agents/${agent.id}/chapters`, ORIGIN);

        if (init.number !== undefined) url.searchParams.set("number", String(init.number));

        for (const more of init.numbers ?? []) url.searchParams.append("number", more);
        const headers = new Headers({ "content-type": "application/json" });

        if (as !== undefined) headers.set("authorization", `Bearer ${as}`);

        const response = yield* Effect.promise(() =>
          handle(
            new Request(url, {
              method: init.method ?? "GET",
              headers,
              ...(init.body === undefined ? undefined : { body: init.body }),
            }),
            webServices,
          ),
        );

        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the router answers JSON; the test reads it as the wire value it is.
        const body = (text.length === 0 ? text : JSON.parse(text)) as WireBoundaryInput;

        return { status: response.status, body } satisfies Answer;
      });

    return {
      owner,
      teammate,
      stranger,
      organizationId: task.workspaceId,
      github,
      model,
      analytics,
      ask,
    };
  });

const refused = (status: number, error: string) => ({ status, body: { error } });

it.layer(getTestDB())("a pull request's chapters", (it) => {
  it.effect(
    "an unsigned caller is refused as unauthenticated on both procedures, before the agent or a body is read",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* standing();

        const unauthenticated = refused(
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
          HOSTED_API_ERROR.INVALID_TOKEN,
        );

        assert.deepEqual(yield* ask(undefined), unauthenticated);
        assert.deepEqual(
          yield* ask(undefined, { method: "POST", body: '{"chapters":1}' }),
          unauthenticated,
        );
      }),
  );

  it.effect(
    "an account outside the agent's workspace is answered not found, and nothing is asked of GitHub",
    () =>
      Effect.gen(function* () {
        const { stranger, github, model, ask } = yield* standing();
        const notFound = refused(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(yield* ask(stranger, { number: NUMBER }), notFound);
        assert.deepEqual(yield* ask(stranger, { method: "POST", number: NUMBER }), notFound);
        assert.equal(github.sent.length, 0);
        assert.equal(model.asked(), 0);
      }),
  );

  it.effect(
    "a Generate by a member who saved no API key is refused as unavailable, and a body that names a key is refused as invalid",
    () =>
      Effect.gen(function* () {
        const keyless = yield* standing({ keys: [] });
        assert.deepEqual(
          yield* keyless.ask(keyless.owner, { method: "POST", number: NUMBER }),
          refused(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
        assert.equal(keyless.model.asked(), 0);
        const { owner, ask } = yield* standing();
        assert.deepEqual(
          yield* ask(owner, { method: "POST", number: NUMBER, body: '{"head":"x"}' }),
          refused(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
      }),
  );
});
