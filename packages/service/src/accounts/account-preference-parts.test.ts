import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { LINK_OPEN } from "@repo/features/link-open";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import { FAST_ACCESS } from "@repo/features/provider-key-wire";
import { USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { LIVE_VOICE } from "@repo/features/voices";
import {
  AGENT_ENTER,
  COMMIT_AUTHOR,
  EXPERIMENT,
  PULL_REQUEST_OPEN,
  SOUND_WHEN,
  WORKING_STYLE,
} from "@repo/settings";
import {
  HTTP_METHOD,
  isRecord,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { COMPLETION_SOUND } from "@repo/wire/app-settings";
import { jsonResponse, noNetwork, recordingHttpClient } from "@repo/wire/testing";
import { Clock, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HostedEnvironment } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { type Answer, hostedAnswer } from "../testing/hosted-route.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { accountProcedures } from "./account-procedures.js";
import { accountProcedureSeams } from "./account-seams.js";

const ORIGIN = "https://app.test";
const PREFERENCES_PATH = "/api/account/preferences";

const OPUS: CatalogModel = {
  id: "anthropic/claude-opus-5.5",
  name: "Claude Opus 5.5",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["low", "medium", "high", "xhigh", "max"],
};

const OPUS_FAST: CatalogModel = { ...OPUS, id: "anthropic/claude-opus-5.5-fast" };

const SOL: CatalogModel = {
  id: "openai/gpt-6.1-sol",
  name: "GPT-6.1 Sol",
  provider: MODEL_PROVIDER.OPENAI,
  efforts: ["low", "high"],
};

const ANALYTICS = recordingProductAnalytics();

const openAccounts = Effect.gen(function* () {
  const [owner, other] = [yield* openAccount, yield* openAccount];

  const bearers = new Map([
    [`Bearer ${owner}`, owner],
    [`Bearer ${other}`, other],
  ]);

  const procedures = accountProcedures({
    ...accountProcedureSeams(),
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
      ),
  });

  return {
    owner,
    other,
    ask: (request: Request, network = noNetwork) => answer(procedures, request, network),
  };
});

const answer = (
  procedures: ReturnType<typeof accountProcedures>,
  request: Request,
  network: typeof noNetwork,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, noHostedEnvironment),
      network,
      modelCatalogOf([OPUS, OPUS_FAST, SOL]),
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
      ANALYTICS.layer,
    );

    const response = yield* hostedAnswer({ account: procedures }, services, request);
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function request(userId: string, body?: WireBoundaryInput, workspaceId?: string) {
  const url = new URL(PREFERENCES_PATH, ORIGIN);

  if (workspaceId !== undefined) url.searchParams.set("workspaceId", workspaceId);

  return new Request(url, {
    method: body === undefined ? HTTP_METHOD.GET : HTTP_METHOD.PUT,
    headers: {
      authorization: `Bearer ${userId}`,
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

function partOf(answered: Answer, part: string): UnparsedWireValue {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(answered.body));
  const body = unparsedWire(answered.body);

  if (!isRecord(body)) return assert.fail("the snapshot is not a record");

  return body[part];
}

it.layer(getTestDB())("the preferences snapshot's experiments part", (it) => {
  it.effect("answers the bearer's own account's choices and no other's", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;
      yield* ask(request(owner, { experiments: { [EXPERIMENT.INBOX_VIEWS]: true } }));
      assert.deepEqual(partOf(yield* ask(request(other)), "experiments"), {
        "suggested-replies": true,
      });
    }),
  );

  it.effect(
    "answers suggested replies on to a released build that still sends its switch off",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts;

        const kept = yield* ask(
          request(owner, {
            experiments: { [EXPERIMENT.INBOX_VIEWS]: true, "suggested-replies": false },
          }),
        );

        const on = { [EXPERIMENT.INBOX_VIEWS]: true, "suggested-replies": true };
        assert.deepEqual(partOf(kept, "experiments"), on);
        assert.deepEqual(partOf(yield* ask(request(owner)), "experiments"), on);
      }),
  );
});

it.layer(getTestDB())("a member's working style in each of their workspaces", (it) => {
  it.effect(
    "is kept in the workspace a write names, in the most recently active one where it names none, and never in another's",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts;
        const home = yield* openWorkspace(owner);
        yield* TestClock.adjust("1 second");
        const second = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(other);

        yield* ask(request(owner, { workingStyle: WORKING_STYLE.BALANCED }));
        yield* ask(request(owner, { workspaceId: second, workingStyle: WORKING_STYLE.AUTONOMOUS }));

        assert.equal(partOf(yield* ask(request(owner)), "workingStyle"), WORKING_STYLE.BALANCED);
        assert.equal(
          partOf(yield* ask(request(owner, undefined, home)), "workingStyle"),
          WORKING_STYLE.BALANCED,
        );
        assert.equal(
          partOf(yield* ask(request(owner, undefined, second)), "workingStyle"),
          WORKING_STYLE.AUTONOMOUS,
        );

        const refused = yield* ask(
          request(owner, { workspaceId: elsewhere, workingStyle: WORKING_STYLE.CHECK_WITH_ME }),
        );

        assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(
          (yield* ask(request(owner, undefined, elsewhere))).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
      }),
  );
});

it.layer(getTestDB())("a default agent on a fast model", (it) => {
  it.effect("is checked against the key of the workspace it is for, not the home workspace's", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;
      const home = yield* openWorkspace(owner);
      yield* connectAgentApiKeys(owner, { anthropicFast: FAST_ACCESS.NOT_ENABLED });
      yield* TestClock.adjust("1 second");
      const second = yield* openWorkspace(owner);
      const agent = { model: OPUS_FAST.id, effort: "high" };

      const save = (workspaceId: string, model = agent.model) =>
        ask(request(owner, { workspaceId, agent: { ...agent, model } }));

      assert.equal((yield* save(home)).status, HOSTED_HTTP_STATUS.BAD_REQUEST);
      assert.deepEqual(partOf(yield* save(home, OPUS.id), "agent"), { ...agent, model: OPUS.id });
      assert.equal((yield* save(second)).status, HOSTED_HTTP_STATUS.BAD_REQUEST);

      yield* connectAgentApiKeys(owner, {
        workspaceId: second,
        anthropicFast: FAST_ACCESS.ENABLED,
      });
      assert.deepEqual(partOf(yield* save(second), "agent"), agent);
    }),
  );
});

it.layer(getTestDB())("the workspace order a member places", (it) => {
  it.effect("answers the order to the member who placed it and to no other account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;
      const order = JSON.stringify(["workspace-b", "workspace-a"]);

      yield* ask(request(owner, { workspaceOrder: order }));
      assert.equal(partOf(yield* ask(request(owner)), "workspaceOrder"), order);
      assert.equal(partOf(yield* ask(request(other)), "workspaceOrder"), undefined);
    }),
  );
});

it.layer(getTestDB())("how a member has their plan usage drawn", (it) => {
  it.effect("is kept apart for each account, which neither reads nor changes the other's", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;

      const owned = {
        usageInSidebar: false,
        usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING,
        pinnedUsageWindows: JSON.stringify([]),
        usageProviderOrder: JSON.stringify(["openai", "anthropic"]),
      };

      yield* ask(request(owner, owned));
      const unset = yield* ask(request(other));

      for (const field of Object.keys(owned)) assert.equal(partOf(unset, field), undefined, field);

      yield* ask(
        request(other, {
          usageInSidebar: true,
          usageDisplayMode: USAGE_DISPLAY_MODE.USED,
          pinnedUsageWindows: JSON.stringify(["anthropic:300"]),
          usageProviderOrder: JSON.stringify(["google"]),
        }),
      );
      expect((yield* ask(request(owner))).body).toMatchObject(owned);
    }),
  );
});

it.layer(getTestDB())("the tips a member dismissed", (it) => {
  it.effect("keeps two devices' full lists readable to the member and to no other account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;

      const ids = (prefix: string) =>
        Array.from({ length: 64 }, (_, index) => `${prefix}-${String(index).padStart(2, "0")}`);

      yield* ask(request(owner, { tipsSeen: JSON.stringify(ids("b")) }));
      yield* ask(request(owner, { tipsSeen: JSON.stringify(ids("a")) }));
      assert.equal(partOf(yield* ask(request(owner)), "tipsSeen"), JSON.stringify(ids("a")));
      assert.equal(partOf(yield* ask(request(other)), "tipsSeen"), undefined);
    }),
  );
});

it.layer(getTestDB())("a write from a build that still sends Show tips", (it) => {
  it.effect("is accepted, keeps the rest of the write, and stores nothing for Show tips", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;

      assert.equal(
        partOf(yield* ask(request(owner, { inbox: false, showTips: false })), "inbox"),
        true,
      );
      assert.equal(partOf(yield* ask(request(owner, { showTips: true })), "showTips"), undefined);
      assert.equal(partOf(yield* ask(request(owner)), "inbox"), true);
    }),
  );
});

it.layer(getTestDB())("a member who turned the Inbox off", (it) => {
  it.effect("is answered with the Inbox on, so a released build shows it", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;

      assert.equal(partOf(yield* ask(request(owner, { inbox: false })), "inbox"), true);
      assert.equal(partOf(yield* ask(request(owner)), "inbox"), true);
    }),
  );
});

it.layer(getTestDB())("a member who turns Developer mode on", (it) => {
  it.effect("finds it on from every client until they turn it off, and no other account does", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;

      yield* ask(request(owner, { developerMode: true }));
      assert.equal(partOf(yield* ask(request(owner)), "developerMode"), true);
      assert.equal(partOf(yield* ask(request(other)), "developerMode"), undefined);

      yield* ask(request(owner, { developerMode: false }));
      assert.equal(partOf(yield* ask(request(owner)), "developerMode"), false);
    }),
  );
});

it.layer(getTestDB())("a member who finishes setup", (it) => {
  it.effect("is counted once, however many clients send the finish", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;
      yield* ask(request(owner, { setupFinished: false }));
      yield* ask(request(owner, { setupFinished: true }));
      yield* ask(request(owner, { setupFinished: true }));

      expect(
        ANALYTICS.recorded.filter(
          (event) => event.userId === owner && event.name === SERVER_EVENT.ONBOARDING_COMPLETE,
        ),
      ).toHaveLength(1);
    }),
  );
});

it.layer(getTestDB())("the preferences a write keeps as sent", (it) => {
  const chosen = {
    linkOpen: LINK_OPEN.MAC_APP,
    pullRequestOpen: PULL_REQUEST_OPEN.GITHUB,
    agentEnter: AGENT_ENTER.QUEUE,
    commitAuthor: COMMIT_AUTHOR.DEVELOPER,
    agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
    workingStyle: WORKING_STYLE.BALANCED,
    setupFinished: false,
    setupPlace: JSON.stringify({ audience: "me", at: 1 }),
    soundWhen: SOUND_WHEN.ALWAYS,
    completionSound: COMPLETION_SOUND.PING,
    askSound: COMPLETION_SOUND.PING,
    voice: LIVE_VOICE.ASH,
    turnNotifications: false,
    githubWakesOff: JSON.stringify(["review"]),
    newAgentServersOff: JSON.stringify(["linear"]),
    workspaceOrder: JSON.stringify(["workspace-a"]),
    usageInSidebar: false,
    usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING,
    pinnedUsageWindows: JSON.stringify([]),
    usageProviderOrder: JSON.stringify(["openai", "anthropic"]),
    inbox: true,
    developerMode: true,
    lineNumbers: false,
  };

  it.effect("answers each one back, and refuses a write holding a value it cannot read", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;
      yield* openWorkspace(owner);

      const written = yield* ask(request(owner, chosen));
      expect(written.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect((yield* ask(request(owner))).body).toMatchObject(chosen);

      for (const field of Object.keys(chosen)) {
        const refused = yield* ask(request(owner, { [field]: 7 }));
        expect(refused.status, field).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);
      }

      expect((yield* ask(request(owner))).body).toMatchObject(chosen);
    }),
  );
});

it.layer(getTestDB())("the account's feedback", (it) => {
  it.effect("is sent as the bearer's own account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;
      const studio = recordingHttpClient(() => jsonResponse({}));

      const sent = yield* ask(
        new Request(new URL("/api/account/feedback", ORIGIN), {
          method: HTTP_METHOD.POST,
          headers: { authorization: `Bearer ${owner}`, "content-type": "application/json" },
          body: JSON.stringify({ feedback: "The list jumps" }),
        }),
        studio.layer,
      );

      assert.equal(sent.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(sent.body));
      assert.equal(studio.requests.length, 1);
      const delivered = JSON.stringify(studio.requests[0]?.body);
      assert.ok(delivered.includes(`${owner}@app.test`));
      assert.ok(!delivered.includes(other));
    }),
  );
});
