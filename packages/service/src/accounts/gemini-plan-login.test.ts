import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { agyInstallScript } from "@repo/agent-runner/agy-install";
import { Database } from "@repo/database/core/query";
import { openProviderKey } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import {
  GEMINI_PLAN_LOGIN,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { type MemoryCommand, memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import type { WireBoundaryInput } from "@repo/wire";
import { Cause, Clock, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { providerKeysProcedures } from "./provider-keys-procedures.js";

/**
 * A Google AI plan connected through `agy`'s own login, answered by the
 * procedures as the hosted route answers them, over a real dialect and a
 * sandbox kept in memory that plays `agy`: the address it prints reaches the
 * panel, the code reaches `agy`'s stdin alone, and the files it writes are
 * kept sealed as the account's plan, never answered or logged, and removed
 * with it; another account reaches none of the login, and with Gemini off
 * nothing starts. Synthetic accounts, codes, and token files throughout; the
 * key-encryption key is fixed bytes written for this file.
 */

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const IMAGE = "agent-image:test";

const SIGN_IN_URL =
  "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=test&state=abc";

const PRINTED = `Open this link in a browser to log in with Google:\n  ${SIGN_IN_URL}\nThen paste the authorization code, or the full URL of the page you land on, and press Enter:\n`;

const CODE = "4/test-authorization-code";

/** Where `agy` 1.5.21 prints its login and keeps its sign-in, as the spike (STAG-7965) found them for the sandbox's `agent`. */
const AGY_PATH = {
  OUTPUT: "/home/agent/agy-login.out",
  TOKEN: "/home/agent/.gemini/antigravity-cli/antigravity-oauth-token",
  AUTH_STATE: "/home/agent/.gemini/antigravity-cli/cache/acp-auth-state.json",
} as const;

const TOKEN_FILE = '{"access_token":"ya29.test-access","refresh_token":"1//test-refresh"}';
const AUTH_STATE_FILE = '{"authMethod":"oauth-personal"}';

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

/** The login command's stdin, where the code goes. */
const loginCommand = (commands: readonly MemoryCommand[]) =>
  commands.find((command) => command.detached);

/**
 * A sandbox that plays `agy`: an install that succeeds, a login that has
 * printed Google's address, and, once the code reached its stdin, its two
 * files written.
 */
const agySandbox = () => {
  const sandbox = memorySandbox({
    run: (command) => {
      const script = command.ask.args.at(-1) ?? "";
      const coded = loginCommand(sandbox.state.commands)?.stdin === `${CODE}\n`;

      if (script === `cat '${AGY_PATH.OUTPUT}'`)
        return { exitCode: 0, stdout: PRINTED, stderr: "" };

      if (
        script.includes(`base64 -w0 '${AGY_PATH.TOKEN}'`) &&
        script.includes(AGY_PATH.AUTH_STATE)
      ) {
        const lines = coded
          ? [TOKEN_FILE, AUTH_STATE_FILE].map((file) => Buffer.from(file).toString("base64"))
          : ["", ""];

        return { exitCode: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
      }

      if (script === agyInstallScript()) return { exitCode: 0, stdout: "", stderr: "" };

      // Note that a command the login was never meant to run fails, so a broken one fails the test.
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  });

  return sandbox;
};

/** Two accounts, members of one workspace with Gemini on where asked, and the procedures answering over the sandbox given. */
const openAccounts = (geminiOn: boolean) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

    for (const id of [owner, other]) {
      yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
    }

    const workspace = `org-${randomUUID()}`;
    yield* db
      .insert(organization)
      .values({ id: workspace, name: "Workspace", slug: workspace, createdAt: new Date() });
    // Note that both accounts are the workspace's members, so the other is refused by whose login it is, not by Gemini being off.

    for (const id of [owner, other]) {
      yield* db.insert(member).values({
        id: randomUUID(),
        organizationId: workspace,
        userId: id,
        role: "member",
        createdAt: new Date(),
      });
    }

    if (geminiOn) {
      yield* setWorkspaceExperiment({
        organizationId: workspace,
        experiment: EXPERIMENT.GEMINI,
        on: true,
        by: owner,
      });
    }

    const sandbox = agySandbox();
    const logged: string[] = [];

    const procedures = providerKeysProcedures({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(incoming.headers.get("authorization")?.replace(/^Bearer /u, "")),
        ),
      agentImageReference: Effect.succeed(IMAGE),
    });

    const ask = (userId: string, path: string, body?: WireBoundaryInput, method = "POST") =>
      Effect.gen(function* () {
        const recorder = Logger.make(({ message, cause }) => {
          logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
        });

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, db),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          Layer.succeed(HostedEnvironment, ENVIRONMENT),
          sandbox.layer,
          recordingProductAnalytics().layer,
          Logger.layer([recorder]),
        );

        const request = new Request(new URL(path, ORIGIN), {
          method,
          headers: {
            authorization: `Bearer ${userId}`,
            ...(body === undefined ? undefined : { "content-type": "application/json" }),
          },
          ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
        });

        const response = yield* hostedAnswer({ account: procedures }, services, request);
        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the route answers JSON; the test compares it as the wire value it is.
        const answered = JSON.parse(text) as Record<string, WireBoundaryInput>;

        return { status: response.status, body: answered, text };
      });

    return { owner, other, sandbox, ask, logged };
  });

const PATH = {
  START: "/api/account/gemini/plan-login",
  POLL: "/api/account/gemini/plan-login/poll",
  CODE: "/api/account/gemini/plan-login/code",
  CANCEL: "/api/account/gemini/plan-login/cancel",
} as const;

it.layer(getTestDB())("a Google AI plan's login through agy", (it) => {
  it.effect(
    "connects a plan from agy's files, sealed, never answered or logged, reachable by no other account, and removed on disconnect",
    () =>
      Effect.gen(function* () {
        const { owner, other, sandbox, ask, logged } = yield* openAccounts(true);
        const started = yield* ask(owner, PATH.START);
        assert.equal(started.status, 200);
        const loginId = String(started.body.loginId);

        const waiting = yield* ask(owner, PATH.POLL, { loginId });
        assert.deepEqual(waiting.body, {
          outcome: GEMINI_PLAN_LOGIN.AWAITING_CODE,
          loginUrl: SIGN_IN_URL,
        });

        const theirs = yield* ask(other, PATH.POLL, { loginId });
        assert.equal(theirs.body.outcome, GEMINI_PLAN_LOGIN.CANCELED);
        yield* ask(other, PATH.CODE, { loginId, code: "4/someone-else" });
        yield* ask(other, PATH.CANCEL, { loginId });
        assert.equal(sandbox.state.deleted.length, 0, "another account's cancel drops nothing");

        // Note that agy's login runs as the sandbox's `agent`, on file storage, its stdin held for the code.
        const login = loginCommand(sandbox.state.commands);
        assert.equal(login?.ask.command, "sh");
        assert.match(
          login?.ask.args.at(-1) ?? "",
          / acp --login > '\/home\/agent\/agy-login\.out' 2>&1$/u,
        );
        assert.equal(login?.ask.env?.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "true");
        assert.equal(
          login !== undefined && "user" in login.ask ? login.ask.user : undefined,
          "agent",
        );

        const coded = yield* ask(owner, PATH.CODE, { loginId, code: ` ${CODE}\n` });
        assert.equal(coded.body.outcome, GEMINI_PLAN_LOGIN.SIGNING_IN);
        assert.equal(loginCommand(sandbox.state.commands)?.stdin, `${CODE}\n`);

        const connected = yield* ask(owner, PATH.POLL, { loginId });
        assert.equal(connected.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
        // Note that the sandbox goes with agy's files on it once they are sealed.
        assert.equal(sandbox.state.deleted.length, 1);
        assert.equal(sandbox.state.sandboxes.size, 0);

        const [row] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.GEMINI_PLAN);

        const opened = openProviderKey(
          { current: 1, keys: new Map([[1, Redacted.make(Buffer.alloc(32, 3))]]) },
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.GOOGLE,
            kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          },
          row ?? assert.fail("the plan was not kept"),
        );

        const sealed = JSON.parse(Redacted.value(Result.getOrThrow(opened)));
        assert.equal(sealed.token, TOKEN_FILE);
        assert.equal(sealed.authState, AUTH_STATE_FILE);
        assert.deepEqual(yield* listProviderKeyRows(other, PROVIDER_KEY_KIND.GEMINI_PLAN), []);

        for (const secret of ["ya29.test-access", "1//test-refresh", CODE]) {
          assert.ok(![coded.text, connected.text].some((text) => text.includes(secret)));
          assert.ok(!logged.some((line) => line.includes(secret)));
          assert.ok(!JSON.stringify(row).includes(secret));
        }

        const removed = yield* ask(
          owner,
          `/api/account/provider-keys?provider=${PROVIDER_KEY_PROVIDER.GOOGLE}&kind=${PROVIDER_KEY_KIND.GEMINI_PLAN}`,
          undefined,
          "DELETE",
        );

        assert.equal(removed.status, 200);
        assert.deepEqual(yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.GEMINI_PLAN), []);
      }),
  );

  it.effect(
    "a cancel, or disconnecting the plan, drops a login with its sandbox, and it reads canceled after",
    () =>
      Effect.gen(function* () {
        const { owner, sandbox, ask } = yield* openAccounts(true);
        const started = yield* ask(owner, PATH.START);
        const loginId = String(started.body.loginId);

        const canceled = yield* ask(owner, PATH.CANCEL, { loginId });
        assert.equal(canceled.body.outcome, GEMINI_PLAN_LOGIN.CANCELED);
        assert.equal(sandbox.state.sandboxes.size, 0);

        const after = yield* ask(owner, PATH.POLL, { loginId });
        assert.equal(after.body.outcome, GEMINI_PLAN_LOGIN.CANCELED);

        // Note that disconnecting the plan drops a login still standing, so it never connects the plan again.
        const restarted = yield* ask(owner, PATH.START);
        assert.equal(restarted.status, 200);
        const pending = String(restarted.body.loginId);
        yield* ask(
          owner,
          `/api/account/provider-keys?provider=${PROVIDER_KEY_PROVIDER.GOOGLE}&kind=${PROVIDER_KEY_KIND.GEMINI_PLAN}`,
          undefined,
          "DELETE",
        );
        assert.equal(
          (yield* ask(owner, PATH.POLL, { loginId: pending })).body.outcome,
          GEMINI_PLAN_LOGIN.CANCELED,
        );
        assert.equal(sandbox.state.sandboxes.size, 0);
      }),
  );

  it.effect(
    "keeps several plans: a start that adds lands at the bottom, one naming a plan connects in its place, the account orders them, and disconnecting one leaves another's reconnect standing",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts(true);

        const connect = (body?: WireBoundaryInput) =>
          Effect.gen(function* () {
            const started = yield* ask(owner, PATH.START, body);
            const loginId = String(started.body.loginId);
            yield* ask(owner, PATH.POLL, { loginId });
            yield* ask(owner, PATH.CODE, { loginId, code: CODE });
            const connected = yield* ask(owner, PATH.POLL, { loginId });
            assert.equal(connected.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
          });

        const plans = Effect.map(
          listProviderKeyRows(owner, PROVIDER_KEY_KIND.GEMINI_PLAN),
          (rows) => rows.map((row) => row.id),
        );

        yield* connect();
        yield* connect({ add: true });
        const [first, second] = yield* plans;
        assert.ok(first !== undefined && second !== undefined && first !== second);

        // Note that a reconnect of the first keeps both, the first still first.
        yield* connect({ subscriptionId: first });
        assert.deepEqual(yield* plans, [first, second]);

        const reordered = yield* ask(
          owner,
          "/api/account/provider-keys/order",
          {
            provider: PROVIDER_KEY_PROVIDER.GOOGLE,
            kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
            subscriptionIds: [second, first],
          },
          "PUT",
        );

        assert.equal(reordered.status, 200);
        assert.deepEqual(yield* plans, [second, first]);

        // Note that disconnecting one plan leaves another's reconnect standing.
        const reconnecting = yield* ask(owner, PATH.START, { subscriptionId: first });
        const loginId = String(reconnecting.body.loginId);
        yield* ask(
          owner,
          `/api/account/provider-keys?provider=${PROVIDER_KEY_PROVIDER.GOOGLE}&kind=${PROVIDER_KEY_KIND.GEMINI_PLAN}&subscriptionId=${second}`,
          undefined,
          "DELETE",
        );

        assert.equal(
          (yield* ask(owner, PATH.POLL, { loginId })).body.outcome,
          GEMINI_PLAN_LOGIN.AWAITING_CODE,
        );
        assert.deepEqual(yield* plans, [first]);
      }),
  );

  it.effect("with Gemini off in every workspace of the account, no login starts", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask } = yield* openAccounts(false);
      const started = yield* ask(owner, PATH.START);

      assert.equal(started.status, 400);
      assert.equal(sandbox.state.sandboxes.size, 0);
    }),
  );
});
