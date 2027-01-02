import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { agyPath } from "@repo/agent-runner/agy-install";
import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { recordGeminiPlanLoginSandbox } from "@repo/database/models/gemini-plan-login-store";
import { openProviderKey } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import { sandboxPoolTable, sandboxReleaseTombstoneTable } from "@repo/database/schemas";
import {
  accountGeminiPlanLogin,
  accountProviderKey,
} from "@repo/database/schemas/account-provider-key";
import { member, organization } from "@repo/database/schemas/auth";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import {
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_LOGIN_FAILURE_MESSAGE,
  GEMINI_PLAN_REFUSAL,
  geminiPlanRefusalMessage,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import {
  SANDBOX_IDS,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  type MemoryCommand,
  type MemorySandboxHooks,
  memorySandbox,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, type WireBoundaryInput } from "@repo/wire";
import {
  HTTP_STATUS,
  jsonResponse,
  type RecordedRequest,
  recordingHttpClient,
  temporaryDirectory,
} from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  ConfigProvider,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Predicate,
  Redacted,
  Result,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import { deploymentSandboxLayer } from "../agents/deployment-sandboxes.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { keptAfterResponse } from "../http/after-response.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { pastCredentialFolder } from "../testing/credential-folder.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { providerKeysProcedures } from "./provider-keys-procedures.js";

const ORIGIN = "https://app.test";

const PREVIEW = { VERCEL_ENV: "preview", DATABASE_URL: "postgres://preview.test/vespin" };
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const BASE = { snapshotId: "snap_base" } as const;

const SIGN_IN_URL =
  "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=test&state=abc";

const PRINTED = `Open this link in a browser to log in with Google:\n  ${SIGN_IN_URL}\nThen paste the authorization code, or the full URL of the page you land on, and press Enter:\n`;

const CODE = "4/test-authorization-code";

const AGY_PATH = {
  OUTPUT: "/home/agent/agy-login.out",
  TOKEN: "/run/vespin/credentials/agent/.gemini/antigravity-cli/antigravity-oauth-token",
  AUTH_STATE: "/run/vespin/credentials/agent/.gemini/antigravity-cli/cache/acp-auth-state.json",
} as const;

const TOKEN_FILE = '{"access_token":"ya29.test-access","refresh_token":"1//test-refresh"}';
const AUTH_STATE_FILE = '{"authMethod":"oauth-personal"}';
const USAGE_RESETS_AT = Date.UTC(2100, 0, 1);

const usagePrinted = (remaining: number) =>
  JSON.stringify({
    command: {
      data: {
        groups: [
          {
            name: "Gemini",
            buckets: [
              {
                window: "5h",
                remaining_fraction: remaining,
                reset_time: new Date(USAGE_RESETS_AT).toISOString(),
              },
            ],
          },
        ],
      },
    },
  });

const windowsUsed = (usedPercent: number) => [
  { usedPercent, windowMins: 300, model: "Gemini", resetsAt: USAGE_RESETS_AT },
];

const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

function jwtWithPayload(payload: { readonly email?: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");

  return `${header}.${body}.signature`;
}

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

const ANALYTICS = recordingProductAnalytics();

const countedRejections = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.PROVIDER_KEY_REJECT)
    .map((event) => event.properties);

const loginCommand = (commands: readonly MemoryCommand[]) =>
  commands.find((command) => command.detached);

const loginAsk = (login: MemoryCommand | undefined) =>
  login === undefined ? undefined : pastCredentialFolder(login.ask);

const agyHomeIn = (command: MemoryCommand, folder: string) => {
  const agy = join(folder, "agy");
  writeFileSync(agy, '#!/bin/sh\nprintf %s "$HOME"\n', { mode: 0o755 });

  const script = (command.ask.args.at(-1) ?? "")
    .replaceAll(agyPath(), agy)
    .replace(`exec > '${AGY_PATH.OUTPUT}' 2>&1`, "")
    .replace("cd '/home/agent'", `cd '${folder}'`);

  return execFileSync("sh", ["-c", script], {
    env: { PATH: process.env.PATH, HOME: "/home/agent" },
    encoding: "utf8",
  });
};

const agySandbox = (
  agy: {
    writesLogin: boolean;
    tokenFile: string;
    authStateFile: string;
    usage: string | undefined;
    usageError: string;
    printed: string | undefined;
    deletes: boolean;
  },
  starts: boolean,
  hooks: MemorySandboxHooks = {},
  config: Parameters<typeof memorySandbox>[1] = {},
) => {
  const sandbox = memorySandbox(
    {
      ...hooks,
      refuse: (call) => {
        if (call === MEMORY_CALL.START && !starts) return { message: "the box ran nothing" };

        return call === MEMORY_CALL.DESTROY && !agy.deletes
          ? { message: "the box was not deleted" }
          : undefined;
      },
      run: (command) => {
        const script = command.ask.args.at(-1) ?? "";
        const coded = loginCommand(sandbox.state.commands)?.input.includes(`${CODE}\n`) === true;

        if (script === `cat '${AGY_PATH.OUTPUT}'`)
          return agy.printed === undefined
            ? { exitCode: 1, stdout: "", stderr: "" }
            : { exitCode: 0, stdout: agy.printed, stderr: "" };

        if (
          script.includes(`base64 -w0 '${AGY_PATH.TOKEN}'`) &&
          script.includes(AGY_PATH.AUTH_STATE)
        ) {
          const lines =
            coded && agy.writesLogin
              ? [agy.tokenFile, agy.authStateFile].map((file) =>
                  Buffer.from(file).toString("base64"),
                )
              : ["", ""];

          return { exitCode: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
        }

        if (script.endsWith("usage --json")) {
          return agy.usage === undefined
            ? { exitCode: 1, stdout: "", stderr: agy.usageError }
            : { exitCode: 0, stdout: agy.usage, stderr: "" };
        }

        return { exitCode: 1, stdout: "", stderr: "" };
      },
    },
    config,
  );

  return sandbox;
};

const BASE_REFUSED = "the agent base snapshot could not be read";

const baseGiven: AgentBaseSeam = (create) => create(BASE);

const REBUILT = { snapshotId: "snap_rebuilt" } as const;

const baseRebuiltWhenGone: AgentBaseSeam = (create) =>
  create(BASE).pipe(
    Effect.catchIf(
      (failure) => Predicate.isTagged(failure, "SnapshotGone"),
      () => create(REBUILT),
    ),
  );

const baseRefused: AgentBaseSeam = () =>
  Effect.fail(new SandboxUnavailable({ retryable: true, detail: BASE_REFUSED }));

const openAccounts = (
  writesLogin = true,
  starts = true,
  agentBase = baseGiven,
  userinfo: (request: RecordedRequest) => Response | Promise<Response> = () =>
    jsonResponse({ email: "alice@example.com" }),
  onInstabox = false,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [owner, other] = [yield* openAccount, yield* openAccount];

    const workspace = `org-${randomUUID()}`;
    yield* db
      .insert(organization)
      .values({ id: workspace, name: "Workspace", slug: workspace, createdAt: new Date() });

    for (const id of [owner, other]) {
      yield* db.insert(member).values({
        id: randomUUID(),
        organizationId: workspace,
        userId: id,
        role: "member",
        createdAt: new Date(),
      });
    }

    const agy: Parameters<typeof agySandbox>[0] = {
      writesLogin,
      tokenFile: TOKEN_FILE,
      authStateFile: AUTH_STATE_FILE,
      usage: undefined,
      usageError: "",
      printed: PRINTED,
      deletes: true,
    };

    const sandbox = onInstabox
      ? agySandbox(
          agy,
          starts,
          { pauses: true, fixedLifetime: true },
          {
            name: SANDBOX_PROVIDER.INSTABOX,
            ids: SANDBOX_IDS.OPAQUE,
            pausedSavedAfter: Duration.minutes(30),
          },
        )
      : agySandbox(agy, starts);

    const http = recordingHttpClient(userinfo);
    const deferred = keptAfterResponse();
    const logged: string[] = [];

    const procedures = providerKeysProcedures({
      resolveUserId: sessionOfBearer,
      agentBase,
    });

    const ask = (
      userId: string,
      path: string,
      body?: WireBoundaryInput,
      method = "POST",
      later = false,
      sandboxes: Layer.Layer<SandboxRegistry> = sandbox.layer,
    ) =>
      Effect.gen(function* () {
        const recorder = Logger.make(({ message, cause }) => {
          logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
        });

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, db),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          Layer.succeed(HostedEnvironment, ENVIRONMENT),
          sandboxes,
          http.layer,
          ANALYTICS.layer,
          Logger.layer([recorder]),
          later ? deferred.layer : Layer.empty,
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

    return { owner, other, workspace, sandbox, agy, http, ask, logged, deferred };
  });

const pooledAccounts = Effect.gen(function* () {
  const accounts = yield* openAccounts(true, true, baseGiven, undefined, true);
  const { service, registry } = accounts.sandbox;
  const namespace = `login-${randomUUID()}-`;
  const pool = { provider: service.provider, namespace, snapshotId: BASE.snapshotId };
  const db = yield* Database;

  const box = yield* service.create({ label: "pooled", from: BASE, tags: {}, env: {} });
  yield* service.pause(box);
  yield* db
    .insert(sandboxPoolTable)
    .values({ ...pool, sandboxName: box.name, createdAt: new Date(0) });

  const start = (userId: string, later = false, over: Partial<SandboxService> = {}) => {
    const api = { ...service, namespace, ...over };

    const sandboxes = Layer.merge(
      Layer.succeed(SandboxRegistry, { ...registry, cloud: () => Effect.succeed(api) }),
      ConfigProvider.layer(ConfigProvider.fromUnknown({ SANDBOX_POOL_SIZE: "1" })),
    );

    return accounts.ask(userId, PATH.START, undefined, "POST", later, sandboxes);
  };

  const heldBy = (userId: string) =>
    Effect.map(
      db
        .select({ sandboxName: accountGeminiPlanLogin.sandboxName })
        .from(accountGeminiPlanLogin)
        .where(eq(accountGeminiPlanLogin.userId, userId)),
      (rows) => rows.map(({ sandboxName }) => sandboxName),
    );

  const pooled = Effect.map(
    db
      .select({ sandboxName: sandboxPoolTable.sandboxName })
      .from(sandboxPoolTable)
      .where(eq(sandboxPoolTable.namespace, namespace)),
    (rows) => rows.map(({ sandboxName }) => sandboxName),
  );

  return { ...accounts, box: box.name, start, heldBy, pooled };
});

const waitedOut = <A, E, R>(asked: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const asking = yield* Effect.forkChild(asked);

    while (asking.pollUnsafe() === undefined) yield* TestClock.adjust("1 second");

    return yield* Fiber.join(asking);
  });

const PATH = {
  START: "/api/account/gemini/plan-login",
  POLL: "/api/account/gemini/plan-login/poll",
  CODE: "/api/account/gemini/plan-login/code",
  CANCEL: "/api/account/gemini/plan-login/cancel",
  USAGE: "/api/account/provider-keys/usage",
} as const;

it.layer(getTestDB())("a Google AI plan's login through agy", (it) => {
  it.effect(
    "connects a plan from agy's files, sealed, never answered or logged, reachable by no other account, and removed on disconnect",
    () =>
      Effect.gen(function* () {
        const { owner, other, workspace, sandbox, ask, logged } = yield* openAccounts();
        const started = yield* ask(owner, PATH.START);
        assert.equal(started.status, 200);
        assert.equal(started.body.loginUrl, SIGN_IN_URL);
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

        assert.deepEqual(
          sandbox.state.made.map((made) =>
            made.expiresAt === undefined ? undefined : made.expiresAt - made.createdAt,
          ),
          [10 * 60 * 1000],
          "the login's box lives only as long as the login",
        );

        const login = loginCommand(sandbox.state.commands);
        assert.equal(loginAsk(login)?.command, "sh");
        assert.match(
          loginAsk(login)?.args.at(-1) ?? "",
          /^exec > '\/home\/agent\/agy-login\.out' 2>&1\n[\s\S]* acp --login$/u,
        );
        assert.equal(
          login !== undefined && "stdin" in login.ask ? login.ask.stdin : undefined,
          true,
        );
        assert.equal(login?.ask.env?.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "true");
        assert.equal(
          login !== undefined && "user" in login.ask ? login.ask.user : undefined,
          "agent",
        );

        const coded = yield* ask(owner, PATH.CODE, { loginId, code: ` ${CODE}\n` });
        assert.equal(coded.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
        assert.deepEqual(login?.input, [`${CODE}\n`]);
        assert.ok(
          !sandbox.state.commands.some((command) => command.ask.args.join(" ").includes(CODE)),
        );
        assert.ok(
          !sandbox.state.files.some(({ file }) =>
            Buffer.from(file.contents).toString("utf8").includes(CODE),
          ),
        );

        assert.deepEqual(
          ANALYTICS.recorded.filter((event) => event.userId === owner).map((event) => event.name),
          [SERVER_EVENT.PROVIDER_KEY_CREATE],
        );

        const connected = yield* ask(owner, PATH.POLL, { loginId });
        assert.equal(connected.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
        assert.equal(sandbox.state.deleted.length, 1);
        assert.equal(sandbox.state.sandboxes.size, 0);

        const [row] = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);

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
        assert.deepEqual(
          yield* listProviderKeyRows(other, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN),
          [],
        );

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
        assert.deepEqual(
          yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN),
          [],
        );
      }),
  );
  it.effect.each([
    {
      path: "refused when agy exits",
      exits: true,
      waited: "0 millis",
      rejection: "refused",
      why: { reason: GEMINI_PLAN_REFUSAL.UNRECOGNIZED },
    },
    { path: "expired", exits: false, waited: "11 minutes", rejection: "expired", why: {} },
  ] as const)(
    "a login $path is logged and counted once, by its provider, kind, rejection and reason alone",
    ({ exits, waited, rejection, why }) =>
      Effect.gen(function* () {
        const { owner, sandbox, ask, logged } = yield* openAccounts();
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const login = loginCommand(sandbox.state.commands) ?? assert.fail("agy never started");

        if (exits) login.exit = 1;
        yield* TestClock.adjust(waited);

        const polls = [
          yield* ask(owner, PATH.POLL, { loginId }),
          yield* ask(owner, PATH.POLL, { loginId }),
        ];

        const counted = { provider: "google", kind: "gemini_plan", rejection, ...why };
        assert.deepEqual(
          polls.map((poll) => poll.body.outcome),
          [rejection, rejection],
        );
        assert.deepEqual(countedRejections(owner), [counted]);
        assert.equal(
          logged.filter((line) =>
            line.startsWith(JSON.stringify(["a provider key was rejected", counted])),
          ).length,
          1,
        );
        assert.ok(logged.every((line) => !line.includes(loginId) && !line.includes(SIGN_IN_URL)));
      }),
  );
  it.effect(
    "a login canceled before its sandbox fails to start is never counted as refused, and one left standing is",
    () =>
      Effect.gen(function* () {
        const { owner, ask, deferred } = yield* openAccounts(true, false);
        const provisioned = Effect.andThen(deferred.run, deferred.run);
        const canceled = yield* waitedOut(ask(owner, PATH.START, undefined, "POST", true));
        yield* ask(owner, PATH.CANCEL, { loginId: String(canceled.body.loginId) });
        yield* provisioned;
        const afterCancel = countedRejections(owner);
        yield* waitedOut(ask(owner, PATH.START, undefined, "POST", true));
        yield* provisioned;

        assert.deepEqual(afterCancel, []);
        assert.deepEqual(countedRejections(owner), [
          {
            provider: "google",
            kind: "gemini_plan",
            rejection: "refused",
            reason: GEMINI_PLAN_REFUSAL.SANDBOX_FAILED,
          },
        ]);
      }),
  );

  const GENERIC = GEMINI_PLAN_LOGIN_FAILURE_MESSAGE[GEMINI_PLAN_LOGIN.REFUSED];
  const LEAKED = ["ya29.leaked-access", "leaked@example.com", CODE] as const;
  const LEAKING = LEAKED.join(" ");

  it.effect.each([
    {
      said: `couldn't log in: token exchange failed: oauth2: "invalid_grant" "Malformed auth code. ${LEAKING}"`,
      reason: GEMINI_PLAN_REFUSAL.CODE_REJECTED,
      message: geminiPlanRefusalMessage(GEMINI_PLAN_REFUSAL.CODE_REJECTED),
    },
    {
      said: `couldn't log in: token exchange failed: Post "https://oauth2.googleapis.com/token": dial tcp: connection refused ${LEAKING}`,
      reason: GEMINI_PLAN_REFUSAL.GOOGLE_UNREACHABLE,
      message: geminiPlanRefusalMessage(GEMINI_PLAN_REFUSAL.GOOGLE_UNREACHABLE),
    },
    {
      said: `couldn't log in: token exchange failed: oauth2: cannot fetch token: 500\nResponse: ${LEAKING}`,
      reason: GEMINI_PLAN_REFUSAL.EXCHANGE_FAILED,
      message: GENERIC,
    },
    {
      said: `login cancelled: no authorization code was entered ${LEAKING}`,
      reason: GEMINI_PLAN_REFUSAL.CODE_MISSING,
      message: GENERIC,
    },
    {
      said: `logged in, but couldn't read back your credentials: ${LEAKING}`,
      reason: GEMINI_PLAN_REFUSAL.CREDENTIALS_UNSAVED,
      message: GENERIC,
    },
    {
      said: `something new ${LEAKING}`,
      reason: GEMINI_PLAN_REFUSAL.UNRECOGNIZED,
      message: GENERIC,
    },
    { said: undefined, reason: GEMINI_PLAN_REFUSAL.OUTPUT_UNREAD, message: GENERIC },
    {
      said: "",
      exit: 0,
      reason: GEMINI_PLAN_REFUSAL.LOGIN_FILE_MISSING,
      message: GENERIC,
    },
    { said: "", exit: null, reason: GEMINI_PLAN_REFUSAL.TIMED_OUT, message: GENERIC },
  ])(
    "a code agy refuses is counted as $reason, answered in the shape a released client reads, and never repeats agy's output",
    ({ said, exit = 1, reason, message }) =>
      Effect.gen(function* () {
        const { owner, sandbox, agy, ask, logged } = yield* openAccounts(false);
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
        assert.equal(coded.body.outcome, GEMINI_PLAN_LOGIN.SIGNING_IN);

        const login = loginCommand(sandbox.state.commands) ?? assert.fail("agy never started");
        agy.printed = said === undefined ? undefined : `${PRINTED}\n${said}\n`;

        if (exit === null) yield* TestClock.adjust("1 minute");
        else login.exit = exit;
        const refused = yield* ask(owner, PATH.POLL, { loginId });

        assert.deepEqual(refused.body, { outcome: GEMINI_PLAN_LOGIN.REFUSED, message });
        assert.deepEqual(countedRejections(owner), [
          { provider: "google", kind: "gemini_plan", rejection: "refused", reason },
        ]);
        assert.equal(sandbox.state.sandboxes.size, 0);

        for (const secret of [...LEAKED, SIGN_IN_URL]) {
          assert.ok(!refused.text.includes(secret));
          assert.ok(!logged.some((line) => line.includes(secret)));
          assert.ok(!JSON.stringify(ANALYTICS.recorded).includes(secret));
        }
      }),
  );

  it.effect("a code answers with the keys of the workspace its login was started in", () =>
    Effect.gen(function* () {
      let includeEmail = true;

      const { owner, other, workspace, ask } = yield* openAccounts(true, true, baseGiven, () =>
        jsonResponse(includeEmail ? { email: "alice@example.com" } : {}),
      );

      const db = yield* Database;
      const second = `org-${randomUUID()}`;
      const createdAt = new Date(Date.now() + 60_000);
      yield* db
        .insert(organization)
        .values({ id: second, name: "Second", slug: second, createdAt });
      yield* db.insert(member).values({
        id: randomUUID(),
        organizationId: second,
        userId: owner,
        role: "member",
        createdAt,
      });

      const started = yield* ask(owner, PATH.START, { workspaceId: second });
      const loginId = String(started.body.loginId);
      const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      const again = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      const kept = yield* listProviderKeyRows(owner, second, PROVIDER_KEY_KIND.GEMINI_PLAN);

      assert.equal(kept.length, 1);

      for (const answer of [coded, again]) {
        assert.equal(answer.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
        assert.ok(answer.text.includes(`"id":"${kept[0]?.id}"`));
      }

      const path = `/api/account/provider-keys?workspaceId=${workspace}`;
      const offers = yield* ask(owner, path, undefined, "GET");
      expect(offers.body.availableConnections).toMatchObject([
        { id: kept[0]?.id, email: "alice@example.com", sources: [{ workspaceId: second }] },
      ]);
      expect((yield* ask(other, path, undefined, "GET")).text).not.toContain("alice@example.com");

      includeEmail = false;
      const earlier = yield* openWorkspace(owner);
      const duplicate = yield* ask(owner, PATH.START, { workspaceId: earlier });
      yield* ask(owner, PATH.CODE, { loginId: String(duplicate.body.loginId), code: CODE });
      const grouped = yield* ask(owner, path, undefined, "GET");
      expect(grouped.body.availableConnections).toMatchObject([
        {
          id: kept[0]?.id,
          email: "alice@example.com",
          sources: [{ workspaceId: second }, { workspaceId: earlier }],
        },
      ]);

      const copied = yield* ask(owner, "/api/account/provider-keys/copy", {
        workspaceId: workspace,
        sourceWorkspaceId: second,
        sourceCredentialId: kept[0]?.id,
        providers: [PROVIDER_KEY_PROVIDER.GOOGLE],
      });

      expect(copied.body.subscriptions).toMatchObject([{ email: "alice@example.com" }]);
    }),
  );

  it.effect("a box still opening and a sign-in still running are left to the poll", () =>
    Effect.gen(function* () {
      const { owner, agy, ask, deferred } = yield* openAccounts(false);
      const started = yield* waitedOut(ask(owner, PATH.START, undefined, "POST", true));
      const loginId = String(started.body.loginId);
      const opening = yield* ask(owner, PATH.POLL, { loginId });
      yield* deferred.run;
      const waiting = yield* ask(owner, PATH.POLL, { loginId });
      const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      agy.writesLogin = true;
      const connected = yield* ask(owner, PATH.POLL, { loginId });

      assert.equal(started.status, 200);
      assert.ok(!("loginUrl" in started.body));
      assert.deepEqual(
        [opening, waiting, coded, connected].map((answer) => answer.body.outcome),
        [
          GEMINI_PLAN_LOGIN.STARTING,
          GEMINI_PLAN_LOGIN.AWAITING_CODE,
          GEMINI_PLAN_LOGIN.SIGNING_IN,
          GEMINI_PLAN_LOGIN.CONNECTED,
        ],
      );
    }),
  );

  it.effect("a base the image cannot give answers unavailable, says why, and opens no login", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask, logged } = yield* openAccounts(true, true, baseRefused);
      const started = yield* ask(owner, PATH.START);

      assert.equal(started.status, 503);
      assert.ok(logged.some((line) => line.includes(BASE_REFUSED)));
      assert.deepEqual(sandbox.state.made, []);
    }),
  );

  it.effect("a base gone between the lookup and the box is read again, and the login goes on", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask } = yield* openAccounts(true, true, baseRebuiltWhenGone);
      sandbox.state.goneSnapshots.add(BASE.snapshotId);
      const started = yield* ask(owner, PATH.START);
      const waiting = yield* ask(owner, PATH.POLL, { loginId: String(started.body.loginId) });

      assert.equal(waiting.body.outcome, GEMINI_PLAN_LOGIN.AWAITING_CODE);
      assert.deepEqual(
        sandbox.state.made.map((made) => made.from),
        [{ snapshotId: REBUILT.snapshotId }],
      );
    }),
  );

  it.effect("a login its database copied from production is never reached from a Preview", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask } = yield* openAccounts(true);
      const started = yield* ask(owner, PATH.START);
      const loginId = String(started.body.loginId);
      const commands = sandbox.state.commands.length;
      const touched = sandbox.state.touched.length;

      const preview = deploymentSandboxLayer(sandbox.layer, PREVIEW).pipe(
        Layer.provide(Layer.succeedContext(yield* Effect.context<DatabaseServices>())),
      );

      yield* ask(owner, PATH.POLL, { loginId }, "POST", false, preview);
      yield* ask(owner, PATH.CODE, { loginId, code: CODE }, "POST", false, preview);
      yield* ask(owner, PATH.CANCEL, { loginId }, "POST", false, preview);

      assert.equal(sandbox.state.commands.length, commands);
      assert.equal(sandbox.state.touched.length, touched);
      assert.deepEqual(sandbox.state.deleted, []);
      assert.equal(sandbox.state.sandboxes.size, 1);
    }),
  );

  it.effect("a box that never says agy ended leaves the code to the poll within 5 seconds", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask } = yield* openAccounts();
      const { service, registry } = sandbox;
      const loginId = String((yield* ask(owner, PATH.START)).body.loginId);

      const sandboxes = Layer.succeed(SandboxRegistry, {
        ...registry,
        cloud: () => Effect.succeed({ ...service, commandExit: () => Effect.never }),
      });

      const sentAt = yield* Clock.currentTimeMillis;

      const coded = yield* waitedOut(
        ask(owner, PATH.CODE, { loginId, code: CODE }, "POST", false, sandboxes),
      );

      const answeredIn = (yield* Clock.currentTimeMillis) - sentAt;
      const connected = yield* ask(owner, PATH.POLL, { loginId });

      assert.equal(coded.body.outcome, GEMINI_PLAN_LOGIN.SIGNING_IN);
      assert.ok(answeredIn <= 5_000, `answered in ${answeredIn} ms`);
      assert.equal(connected.body.outcome, GEMINI_PLAN_LOGIN.CONNECTED);
    }),
  );

  it.effect.each([
    { path: "agy is still signing in", writesLogin: false, standing: GEMINI_PLAN_LOGIN.SIGNING_IN },
    { path: "it connected", writesLogin: true, standing: GEMINI_PLAN_LOGIN.CONNECTED },
  ])(
    "a poll stalled on its box neither holds up a code nor refuses the login once $path",
    ({ writesLogin, standing }) =>
      Effect.gen(function* () {
        const { owner, sandbox, ask } = yield* openAccounts(writesLogin);
        const { service, registry } = sandbox;
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const stalled = yield* Deferred.make<void>();
        const exited = yield* Deferred.make<number>();

        const commandExit = () =>
          Effect.andThen(Deferred.succeed(stalled, undefined), Deferred.await(exited));

        const sandboxes = Layer.succeed(SandboxRegistry, {
          ...registry,
          cloud: () => Effect.succeed({ ...service, commandExit }),
        });

        const polling = yield* Effect.forkChild(
          ask(owner, PATH.POLL, { loginId }, "POST", false, sandboxes),
        );

        yield* Deferred.await(stalled);
        const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
        yield* Deferred.succeed(exited, 0);
        const polled = yield* Fiber.join(polling);

        assert.equal(coded.body.outcome, standing);
        assert.equal(polled.body.outcome, standing);
        assert.deepEqual(countedRejections(owner), []);
      }),
  );

  it.effect("a deployment whose sandboxes take no native stdin refuses the login up front", () =>
    Effect.gen(function* () {
      const { owner, sandbox, ask } = yield* openAccounts();
      const { service, registry } = sandbox;
      const stdinless = { ...service, capabilities: { ...service.capabilities, stdin: false } };

      const sandboxes = Layer.succeed(SandboxRegistry, {
        ...registry,
        cloud: () => Effect.succeed(stdinless),
      });

      const started = yield* ask(owner, PATH.START, undefined, "POST", false, sandboxes);

      assert.deepEqual(
        { status: started.status, body: started.body },
        { status: 409, body: { error: "sandbox-unsupported" } },
      );
      assert.deepEqual(sandbox.state.made, []);
    }),
  );

  it.effect(
    "reads the Google account email from authState or token id_token without calling userinfo",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, agy, http, ask } = yield* openAccounts();
        agy.tokenFile = JSON.stringify({
          access_token: "ya29.jwt-access",
          refresh_token: "1//jwt-refresh",
          id_token: jwtWithPayload({ email: "from-jwt@example.com" }),
        });

        const firstLoginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const first = yield* ask(owner, PATH.CODE, { loginId: firstLoginId, code: CODE });

        expect(first.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);
        expect(http.requests).toHaveLength(0);

        const [jwtRow] = yield* listProviderKeyRows(
          owner,
          workspace,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        expect(jwtRow?.accountEmail).toBe("from-jwt@example.com");
        expect(first.text).toContain('"email":"from-jwt@example.com"');

        agy.authStateFile = JSON.stringify({
          authMethod: "oauth-personal",
          email: "from-auth-state@example.com",
        });

        const secondLoginId = String((yield* ask(owner, PATH.START, { add: true })).body.loginId);
        const second = yield* ask(owner, PATH.CODE, { loginId: secondLoginId, code: CODE });

        expect(second.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);
        expect(http.requests).toHaveLength(0);

        const rows = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);
        expect(rows.map((row) => row.accountEmail)).toEqual([
          "from-jwt@example.com",
          "from-auth-state@example.com",
        ]);
      }),
  );

  it.effect(
    "falls back to Google userinfo for the account email and upserts when reconnecting the same email",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, http, ask } = yield* openAccounts();

        const firstLoginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const first = yield* ask(owner, PATH.CODE, { loginId: firstLoginId, code: CODE });

        expect(first.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);
        expect(http.requests).toHaveLength(1);
        expect(http.requests[0]?.url).toBe(GOOGLE_USERINFO_URL);
        expect(http.requests[0]?.headers.get("authorization")).toBe("Bearer ya29.test-access");

        const [initial] = yield* listProviderKeyRows(
          owner,
          workspace,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        expect(initial?.accountEmail).toBe("alice@example.com");
        expect(first.text).toContain('"email":"alice@example.com"');

        const secondLoginId = String((yield* ask(owner, PATH.START, { add: true })).body.loginId);
        const second = yield* ask(owner, PATH.CODE, { loginId: secondLoginId, code: CODE });

        expect(second.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);

        const after = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);
        expect(after).toHaveLength(1);
        expect(after[0]?.id).toBe(initial?.id);
        expect(after[0]?.accountEmail).toBe("alice@example.com");
      }),
  );

  it.effect(
    "keeps the login connected without an email when Google userinfo fails or returns no email",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, ask, logged } = yield* openAccounts(
          true,
          true,
          baseGiven,
          () => new Response("upstream failure", { status: HTTP_STATUS.SERVER_ERROR }),
        );

        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });

        expect(coded.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);

        const [row] = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);
        expect(row?.accountEmail).toBeNull();

        for (const secret of ["ya29.test-access", "1//test-refresh", CODE]) {
          expect(coded.text).not.toContain(secret);
          expect(logged.some((line) => line.includes(secret))).toBe(false);
          expect(JSON.stringify(row)).not.toContain(secret);
        }
      }),
  );

  it.effect("a sign-in reads the plan's usage in its own box, and connects without it", () =>
    Effect.gen(function* () {
      const { owner, workspace, sandbox, agy, ask } = yield* openAccounts();

      const connect = Effect.gen(function* () {
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);

        return yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      });

      const keptWindows = Effect.map(
        listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN),
        (rows) => rows.map((row) => row.usageWindows),
      );

      const unread = yield* connect;
      expect(unread.body.outcome).toBe(GEMINI_PLAN_LOGIN.CONNECTED);
      expect(yield* keptWindows).toEqual([null]);

      agy.usage = usagePrinted(0.625);
      const read = yield* connect;
      expect(read.body.keys).toMatchObject({
        subscriptions: [{ usageWindows: windowsUsed(37.5) }],
      });
      expect(yield* keptWindows).toEqual([windowsUsed(37.5)]);

      expect(sandbox.state.made).toHaveLength(2);
      expect(sandbox.state.sandboxes.size).toBe(0);
    }),
  );

  it.effect(
    "agy signs in and reads usage with the in-memory credential folder as its home",
    (context) =>
      Effect.gen(function* () {
        const folder = yield* Effect.promise(() => temporaryDirectory(context, "agy-home"));
        const { owner, workspace, sandbox, ask } = yield* openAccounts();
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        yield* ask(owner, PATH.CODE, { loginId, code: CODE });
        const [row] = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);
        yield* TestClock.adjust("1 minute");
        yield* ask(owner, PATH.USAGE, { subscriptionId: row?.id ?? assert.fail("no plan kept") });

        const agyCommands = sandbox.state.commands.filter((command) =>
          / (?:acp --login|usage --json)$/u.test(command.ask.args.at(-1) ?? ""),
        );

        expect(agyCommands).toHaveLength(3);

        for (const command of agyCommands) {
          expect(agyHomeIn(command, folder)).toBe("/run/vespin/credentials/agent");
          expect(command.ask.env).not.toHaveProperty("HOME");
        }
      }),
  );

  it.effect.each([
    {
      kind: "account ineligible or unverified",
      usageError:
        "Error: Eligibility check failed: Verify your account.\nPlease verify your account in your browser to continue:\nhttps://example.com/private-link",
    },
    {
      kind: "no quota summary",
      usageError: "Error: no quota summary is available for this account: private-link",
    },
    {
      kind: "quota request failed with 403",
      usageError:
        "Error: retrieving quota summary: failed to retrieve user quota summary: PERMISSION_DENIED (code 403): private-link",
    },
    {
      kind: "quota request failed",
      usageError: "Error: retrieving quota summary: dial tcp: private-link",
    },
    { kind: "unknown", usageError: "Error: private-link (code 403)" },
  ])("a failed usage read logs $kind, and nothing agy printed", ({ kind, usageError }) =>
    Effect.gen(function* () {
      const { owner, agy, ask, logged } = yield* openAccounts();
      agy.usageError = usageError;
      const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
      yield* ask(owner, PATH.CODE, { loginId, code: CODE });

      expect(logged.filter((line) => line.includes("usage was not read"))).toEqual([
        expect.stringContaining(`agy exited 1: ${kind}"`),
      ]);
      expect(logged.join("\n")).not.toContain("private-link");
    }),
  );

  it.effect("a first usage read that ends after its plan was replaced is dropped", () =>
    Effect.gen(function* () {
      const { owner, workspace, agy, ask, deferred } = yield* openAccounts();
      const first = String((yield* ask(owner, PATH.START)).body.loginId);
      yield* waitedOut(ask(owner, PATH.CODE, { loginId: first, code: CODE }, "POST", true));

      agy.deletes = false;
      yield* TestClock.adjust("1 second");
      const second = String((yield* ask(owner, PATH.START)).body.loginId);
      yield* ask(owner, PATH.CODE, { loginId: second, code: CODE });
      yield* TestClock.adjust("1 second");

      agy.usage = usagePrinted(0.625);
      yield* deferred.run;

      const rows = yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN);
      expect(rows.map((row) => row.usageWindows)).toEqual([null]);
    }),
  );

  it.effect(
    "a refresh reads the owner's plan alone in a box of its own, lifts a limit the plan has room past, and always deletes the box or leaves it to the release sweep",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, other, workspace, sandbox, agy, ask, logged } = yield* openAccounts();
        const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
        yield* ask(owner, PATH.CODE, { loginId, code: CODE });

        const plan = Effect.map(
          listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.GEMINI_PLAN),
          (rows) => rows[0] ?? assert.fail("the plan was not kept"),
        );

        const { id } = yield* plan;
        yield* TestClock.adjust("1 minute");
        yield* db
          .update(accountProviderKey)
          .set({
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            statusAt: new Date(yield* Clock.currentTimeMillis),
            limitResetsAt: new Date(USAGE_RESETS_AT),
          })
          .where(eq(accountProviderKey.id, id));
        yield* TestClock.adjust("1 minute");

        const refresh = (userId: string) => ask(userId, PATH.USAGE, { subscriptionId: id });
        const limited = yield* plan;

        agy.usage = usagePrinted(0.25);
        yield* refresh(other);
        expect(sandbox.state.made).toHaveLength(1);
        expect(yield* plan).toEqual(limited);

        agy.usage = undefined;
        yield* refresh(owner);
        expect(sandbox.state.made).toHaveLength(2);
        expect(sandbox.state.sandboxes.size).toBe(0);
        expect(yield* plan).toEqual(limited);

        agy.usage = usagePrinted(0);
        yield* refresh(owner);
        expect(yield* plan).toMatchObject({
          status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
          usageWindows: windowsUsed(100),
        });

        agy.usage = usagePrinted(0.25);
        const refreshed = yield* refresh(owner);
        expect(refreshed.body.subscriptions).toMatchObject([
          { id, status: PROVIDER_KEY_STATUS.VERIFIED, usageWindows: windowsUsed(75) },
        ]);
        expect(sandbox.state.made).toHaveLength(4);
        expect(sandbox.state.sandboxes.size).toBe(0);

        agy.deletes = false;
        yield* refresh(owner);
        const [left] = sandbox.state.sandboxes.keys();
        expect(
          yield* db
            .select({ instanceId: sandboxReleaseTombstoneTable.instanceId })
            .from(sandboxReleaseTombstoneTable)
            .where(eq(sandboxReleaseTombstoneTable.instanceId, left ?? "")),
        ).toEqual([{ instanceId: left }]);

        const read = sandbox.state.commands.at(-1) ?? assert.fail("agy never ran");
        expect(read.ask.cwd).toBeUndefined();
        expect(read.ask.args.at(-1)).toContain("cd '/home/agent'\n");
        expect(read.ask.env).toMatchObject({
          [RUNNER_ENV.AGY_TOKEN]: TOKEN_FILE,
          [RUNNER_ENV.AGY_AUTH_STATE]: AUTH_STATE_FILE,
        });

        for (const secret of ["ya29.test-access", "1//test-refresh"]) {
          expect(read.ask.args.join(" ")).not.toContain(secret);
          expect(refreshed.text).not.toContain(secret);
          expect(logged.some((line) => line.includes(secret))).toBe(false);
        }
      }),
  );

  it.effect("a login that dies once it has a pooled box leaves the box to the next login", () =>
    Effect.gen(function* () {
      const { owner, sandbox, box, start, heldBy, pooled, deferred } = yield* pooledAccounts;
      yield* waitedOut(start(owner, true, { resume: () => Effect.die("the function ended") }));
      yield* deferred.run;

      expect(yield* heldBy(owner)).toEqual([box]);
      expect(yield* pooled).not.toContain(box);
      expect(sandbox.state.deleted).toEqual([]);

      yield* start(owner);
      expect(sandbox.state.deleted).toEqual([box]);
    }),
  );

  it.effect("two logins at once share no box, and neither account changes the other's", () =>
    Effect.gen(function* () {
      const { owner, other, sandbox, box, ask, start, heldBy } = yield* pooledAccounts;

      const [first, second] = yield* Effect.all([start(owner), start(other)], {
        concurrency: "unbounded",
      });

      const [mine, theirs] = [yield* heldBy(owner), yield* heldBy(other)];
      const ran = sandbox.state.commands.filter(({ detached }) => detached);

      expect(new Set([...mine, ...theirs]).size).toBe(2);
      expect([...mine, ...theirs]).toContain(box);
      expect(ran.map(({ name }) => name).toSorted()).toEqual([...mine, ...theirs].toSorted());
      expect([first.status, second.status]).toEqual([200, 200]);

      const notTheirs = { userId: other, loginId: String(first.body.loginId) };
      expect(yield* recordGeminiPlanLoginSandbox(notTheirs, "taken")).toBe(false);
      expect(yield* heldBy(owner)).toEqual(mine);

      yield* ask(owner, PATH.CANCEL, { loginId: String(first.body.loginId) });
      expect(sandbox.state.deleted).toEqual(mine);
    }),
  );

  it.effect("a login whose box may not start yet gives it back and never deletes it", () =>
    Effect.gen(function* () {
      const { owner, other, sandbox, box, start, heldBy, pooled } = yield* pooledAccounts;

      const limited = new SandboxUnavailable({ retryable: true, retryAfterSeconds: 31 });
      yield* waitedOut(start(owner, false, { resume: () => Effect.fail(limited) }));

      expect(yield* pooled).toContain(box);
      expect(yield* heldBy(owner)).not.toContain(box);

      yield* start(other);
      expect(yield* heldBy(other)).toEqual([box]);
      yield* start(owner);
      expect(sandbox.state.deleted).not.toContain(box);
    }),
  );

  it.effect("a login canceled before its box is claimed leaves the pool as it was", () =>
    Effect.gen(function* () {
      const { owner, sandbox, box, ask, start, pooled, deferred } = yield* pooledAccounts;
      const started = yield* waitedOut(start(owner, true));
      yield* ask(owner, PATH.CANCEL, { loginId: String(started.body.loginId) });
      yield* deferred.run;

      expect(yield* pooled).toEqual([box]);
      expect(sandbox.state.made).toHaveLength(1);
      expect(sandbox.state.resumed).toEqual([]);
    }),
  );
});
