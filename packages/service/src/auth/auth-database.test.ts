import assert from "node:assert/strict";
import { openMigratedPglite, sqlClientOverPglite } from "@repo/database/testing";
import { betterAuth } from "better-auth";
import { getCookieCache } from "better-auth/cookies";
import { organization } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/pglite";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { test } from "vitest";
import { authDatabaseAdapter } from "./auth-database.js";
import {
  DISABLED_AUTH_PATHS,
  ORGANIZATION_OPTIONS,
  SESSION_COOKIE_CACHE,
  USER_FIELDS,
} from "./auth-policy.js";

const SlugRowSchema = Schema.Struct({ slug: Schema.String });

const PersonalUserRowSchema = Schema.Struct({
  name: Schema.String,
  personal_user_id: Schema.NullOr(Schema.String),
});

const LastTaskNumberRowSchema = Schema.Struct({
  name: Schema.String,
  last_task_number: Schema.Number,
});

const ApprovalRequestRowSchema = Schema.Struct({
  name: Schema.String,
  github_approval_request: Schema.NullOr(Schema.Json),
});

const RefusalSchema = Schema.Struct({ body: Schema.Struct({ code: Schema.String }) });

type OrganizationWriteBody = Readonly<Record<string, string | Readonly<Record<string, string>>>>;

const ORGANIZATION_WRITES: ReadonlyArray<{
  readonly path: string;
  readonly body: OrganizationWriteBody;
}> = [
  { path: "/organization/create", body: { name: "Acme", slug: "acme" } },
  { path: "/organization/check-slug", body: { slug: "acme" } },
  { path: "/organization/update", body: { data: { slug: "acme" } } },
  { path: "/organization/delete", body: {} },
  { path: "/organization/set-active", body: {} },
  { path: "/organization/remove-member", body: { memberIdOrEmail: "owner@example.com" } },
  { path: "/organization/update-member-role", body: { memberId: "member", role: "owner" } },
  { path: "/organization/leave", body: {} },
];

interface SignedUpAccount {
  readonly id: string;
  readonly cookie: string;
}

function organizationAuth(client: Awaited<ReturnType<typeof openMigratedPglite>>) {
  return betterAuth({
    database: authDatabaseAdapter(drizzle({ client })),
    baseURL: "http://127.0.0.1",
    secret: "auth-database-test-secret-with-enough-length",
    emailAndPassword: { enabled: true },
    user: { additionalFields: USER_FIELDS },
    session: SESSION_COOKIE_CACHE,
    disabledPaths: [...DISABLED_AUTH_PATHS],
    plugins: [organization(ORGANIZATION_OPTIONS)],
  });
}

async function signUp(
  auth: ReturnType<typeof organizationAuth>,
  name: string,
): Promise<SignedUpAccount> {
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email: `${name}@example.com`, password: "a-password-long-enough" },
    returnHeaders: true,
  });

  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

  return { id: response.user.id, cookie };
}

async function withOrganizationAuth(
  body: (fixture: {
    readonly auth: ReturnType<typeof organizationAuth>;
    readonly readRows: <A>(
      statement: Effect.Effect<ReadonlyArray<unknown>, unknown, SqlClient.SqlClient>,
      schema: Schema.Codec<A>,
    ) => Promise<ReadonlyArray<A>>;
  }) => Promise<void>,
): Promise<void> {
  const client = await openMigratedPglite();
  const runtime = ManagedRuntime.make(Layer.mergeAll(sqlClientOverPglite(client)));

  try {
    await body({
      auth: organizationAuth(client),
      readRows: async (statement, schema) =>
        (await runtime.runPromise(statement)).map((row) => Schema.decodeUnknownSync(schema)(row)),
    });
  } finally {
    await runtime.dispose();
    await client.close();
  }
}

function postAuth(path: string, cookie: string, body: OrganizationWriteBody): Request {
  return new Request(`http://127.0.0.1/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1", cookie },
    body: JSON.stringify(body),
  });
}

test("a signed-in account creates, renames, and joins no organization over HTTP, and creates none with its session", async () => {
  await withOrganizationAuth(async ({ auth, readRows }) => {
    const intruder = await signUp(auth, "intruder");

    const own = await auth.api.createOrganization({
      body: { name: "Intruder", slug: "intruder", userId: intruder.id },
    });

    assert.ok(own);

    for (const write of ORGANIZATION_WRITES) {
      const answer = await auth.handler(
        postAuth(write.path, intruder.cookie, { organizationId: own.id, ...write.body }),
      );

      assert.equal(answer.status, 404, write.path);
    }

    const refusal = await auth.api
      .createOrganization({
        headers: new Headers({ cookie: intruder.cookie }),
        body: { name: "Acme", slug: "acme" },
      })
      .then(() => undefined, Schema.decodeUnknownSync(RefusalSchema));

    assert.equal(refusal?.body.code, "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION");

    const slugs = await readRows(
      Effect.flatMap(
        SqlClient.SqlClient,
        (sql) => sql`select slug from organization order by slug`,
      ),
      SlugRowSchema,
    );

    assert.deepEqual(slugs, [{ slug: "intruder" }]);
  });
});

const StoredJsonSchema = Schema.Struct({
  preferences: Schema.Json,
  memberPreferences: Schema.Json,
  settings: Schema.Json,
});

const readStoredJson = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql`
    select "user".preferences, member.preferences as "memberPreferences", organization.settings
    from "user"
    join member on member.user_id = "user".id
    join organization on organization.id = member.organization_id
  `,
);

test("no client writes preferences or settings, and no answer or session cookie carries them", async () => {
  await withOrganizationAuth(async ({ auth, readRows }) => {
    const spoofed = await auth.handler(
      postAuth("/sign-up/email", "", {
        name: "ada",
        email: "ada@example.com",
        password: "a-password-long-enough",
        preferences: { agentModel: "spoofed" },
      }),
    );

    assert.equal(spoofed.status, 400);

    const { id, cookie } = await signUp(auth, "ada");
    await auth.api.createOrganization({ body: { name: "Acme", slug: "acme", userId: id } });

    const updated = await auth.handler(
      postAuth("/update-user", cookie, { name: "Ada", preferences: { agentModel: "spoofed" } }),
    );

    assert.equal(updated.status, 400);
    assert.deepEqual(await readRows(readStoredJson, StoredJsonSchema), [
      { preferences: {}, memberPreferences: {}, settings: {} },
    ]);

    await readRows(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`update "user" set preferences = '{"agentModel":"stored-secret"}'`;
        yield* sql`update member set preferences = '{"agentModel":"stored-secret"}'`;

        return yield* sql`update organization set settings = '{"sandboxSize":"stored-secret"}'`;
      }),
      Schema.Never,
    );

    const get = (path: string) =>
      auth.handler(new Request(`http://127.0.0.1/api/auth${path}`, { headers: { cookie } }));

    const session = await get("/get-session?disableCookieCache=true");

    const cached = new Headers({
      cookie: session.headers
        .getSetCookie()
        .map((line) => line.split(";")[0])
        .join("; "),
    });

    const answers = [
      await session.text(),
      JSON.stringify(
        await getCookieCache(cached, {
          secret: "auth-database-test-secret-with-enough-length",
          strategy: SESSION_COOKIE_CACHE.cookieCache.strategy,
          isSecure: false,
        }),
      ),
      await (await get("/organization/list")).text(),
      await (await get("/organization/get-full-organization?organizationSlug=acme")).text(),
    ];

    for (const answer of answers) {
      assert.match(answer, /ada@example\.com|acme/u);
      assert.doesNotMatch(answer, /stored-secret/u);
    }

    for (const path of ["/organization/list-members", "/organization/get-active-member"]) {
      assert.equal((await get(path)).status, 404, path);
    }
  });
});

test("no organization call sets whose personal workspace one is, and none tells a member", async () => {
  await withOrganizationAuth(async ({ auth, readRows }) => {
    const owner = await signUp(auth, "owner");
    const intruder = await signUp(auth, "intruder");
    const claim = { personalUserId: owner.id };

    const created = await auth.api.createOrganization({
      body: { name: "Acme", slug: "acme", userId: intruder.id, ...claim },
    });

    assert.ok(created);
    const headers = new Headers({ cookie: intruder.cookie });
    await auth.api.updateOrganization({
      headers,
      body: { organizationId: created.id, data: { name: "Acme 2", ...claim } },
    });

    const personalUsers = Effect.flatMap(
      SqlClient.SqlClient,
      (sql) => sql`select name, personal_user_id from organization`,
    );

    assert.deepEqual(await readRows(personalUsers, PersonalUserRowSchema), [
      { name: "Acme 2", personal_user_id: null },
    ]);

    await readRows(
      Effect.flatMap(
        SqlClient.SqlClient,
        (sql) => sql`update organization set personal_user_id = ${owner.id}`,
      ),
      PersonalUserRowSchema,
    );

    const query = new URLSearchParams({ organizationId: created.id });

    for (const path of ["/organization/list", `/organization/get-full-organization?${query}`]) {
      const answer = await auth.handler(
        new Request(`http://127.0.0.1/api/auth${path}`, { headers }),
      );

      const body = await answer.text();
      assert.equal(answer.status, 200, path);
      assert.ok(body.includes(created.id), path);
      assert.ok(!body.includes("personalUserId") && !body.includes(owner.id), path);
    }
  });
});

test("no organization call sets the last task number, and none tells a member", async () => {
  await withOrganizationAuth(async ({ auth, readRows }) => {
    const owner = await signUp(auth, "owner");
    const headers = new Headers({ cookie: owner.cookie });
    const spoofed = { lastTaskNumber: 4096 };

    const lastTaskNumbers = Effect.flatMap(
      SqlClient.SqlClient,
      (sql) => sql`select name, last_task_number from organization`,
    );

    const created = await auth.api.createOrganization({
      body: { name: "Acme", slug: "acme", userId: owner.id, ...spoofed },
    });

    assert.ok(created);
    assert.ok(!("lastTaskNumber" in created));

    const updated = await auth.api.updateOrganization({
      headers,
      body: { organizationId: created.id, data: { name: "Acme 2", ...spoofed } },
    });

    assert.ok(updated);
    assert.ok(!("lastTaskNumber" in updated));

    assert.deepEqual(await readRows(lastTaskNumbers, LastTaskNumberRowSchema), [
      { name: "Acme 2", last_task_number: 0 },
    ]);

    const query = new URLSearchParams({ organizationId: created.id });

    for (const path of ["/organization/list", `/organization/get-full-organization?${query}`]) {
      const answer = await auth.handler(
        new Request(`http://127.0.0.1/api/auth${path}`, { headers }),
      );

      const body = await answer.text();
      assert.equal(answer.status, 200, path);
      assert.ok(body.includes(created.id), path);
      assert.ok(!body.includes("lastTaskNumber"), path);
    }
  });
});

test("no organization call sets a GitHub approval request, and none tells a member of one", async () => {
  await withOrganizationAuth(async ({ auth, readRows }) => {
    const owner = await signUp(auth, "owner");
    const headers = new Headers({ cookie: owner.cookie });
    const request = { requestedByUserId: "spoofed", requestedAt: "2026-12-31T12:00:00.000Z" };
    const spoofed = { githubApprovalRequest: request };

    const created = await auth.api.createOrganization({
      body: { name: "Acme", slug: "acme", userId: owner.id, ...spoofed },
    });

    assert.ok(created);
    await auth.api.updateOrganization({
      headers,
      body: { organizationId: created.id, data: { name: "Acme 2", ...spoofed } },
    });

    const stored = Effect.flatMap(
      SqlClient.SqlClient,
      (sql) => sql`select name, github_approval_request from organization`,
    );

    assert.deepEqual(await readRows(stored, ApprovalRequestRowSchema), [
      { name: "Acme 2", github_approval_request: null },
    ]);

    await readRows(
      Effect.flatMap(
        SqlClient.SqlClient,
        (sql) =>
          sql`update organization set github_approval_request = ${JSON.stringify(request)}::jsonb`,
      ),
      ApprovalRequestRowSchema,
    );

    const updated = await auth.api.updateOrganization({
      headers,
      body: { organizationId: created.id, data: { name: "Acme 3" } },
    });

    const query = new URLSearchParams({ organizationId: created.id });

    const read = async (path: string) =>
      (await auth.handler(new Request(`http://127.0.0.1/api/auth${path}`, { headers }))).text();

    for (const answer of [
      JSON.stringify(updated),
      await read("/organization/list"),
      await read(`/organization/get-full-organization?${query}`),
    ]) {
      assert.match(answer, /Acme 3/u);
      assert.doesNotMatch(answer, /githubApprovalRequest|spoofed/u);
    }

    assert.deepEqual(await readRows(stored, ApprovalRequestRowSchema), [
      { name: "Acme 3", github_approval_request: request },
    ]);
  });
});
