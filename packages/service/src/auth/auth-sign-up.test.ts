import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { workspaceSeams } from "@repo/database/models/workspace-seams";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { openMigratedPglite, sqlClientOverPglite } from "@repo/database/testing";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { WireRecord, WireValue } from "@repo/wire";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { Clock, ConfigProvider, Effect, Layer, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { onboardingEventsFromEnvironment } from "../accounts/onboarding-events.js";
import { WELCOME_MAIL_ENVIRONMENT, welcomeMailFromEnvironment } from "../accounts/welcome-mail.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { authApp } from "./auth-app.js";
import { authDatabaseHooks } from "./auth-counts.js";
import { authDatabaseAdapter } from "./auth-database.js";
import { DISABLED_AUTH_PATHS, ORGANIZATION_OPTIONS } from "./auth-policy.js";

/**
 * A new account, signed up through the auth route over Better Auth's own
 * hooks and organization plugin as `auth.ts` configures them, on a migrated
 * PGlite: it comes away owning its personal workspace, with its Chief of
 * Staff there, with nothing else asked of the service, and is sent one welcome email and started on the
 * onboarding emails, which signing in again does not repeat. Email and
 * password sign-up stands in for the Google or GitHub sign-in, whose provider
 * this test cannot be. Synthetic account throughout.
 */

const BASE_URL = "http://127.0.0.1";

const WELCOME_FROM = "Charles <charles@app.test>";

const ADA = { name: "Ada Lovelace", email: "ada@example.com", password: "a-password-long-enough" };

/** When the test signs up, a day past the epoch, so the email's hour is counted from it. */
const SIGNED_UP_AT = Date.parse("1970-01-02T00:00:00.000Z");

const decodeSignedUp = Schema.decodeUnknownSync(
  Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
);

it.effect(
  "a new account signed up through the auth route owns its personal workspace, with its Chief of Staff there, and is welcomed once",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(SIGNED_UP_AT);

      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      const auth = betterAuth({
        database: authDatabaseAdapter(drizzle({ client })),
        baseURL: BASE_URL,
        secret: "auth-sign-up-test-secret-of-enough-length",
        emailAndPassword: { enabled: true },
        databaseHooks: authDatabaseHooks,
        disabledPaths: [...DISABLED_AUTH_PATHS],
        plugins: [organization(ORGANIZATION_OPTIONS)],
      });

      yield* Effect.gen(function* () {
        const resend = recordingHttpClient(() => jsonResponse({ id: "email-1" }));

        const resendServices = Layer.merge(
          resend.layer,
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              [WELCOME_MAIL_ENVIRONMENT.RESEND_API_KEY]: "re_test",
              [WELCOME_MAIL_ENVIRONMENT.FROM]: WELCOME_FROM,
            }),
          ),
        );

        const welcomeMail = welcomeMailFromEnvironment.pipe(Layer.provide(resendServices));
        const onboarding = onboardingEventsFromEnvironment.pipe(Layer.provide(resendServices));

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          welcomeMail,
          accountDeletionTestServices,
          onboarding,
        );

        const { handler, dispose } = HttpRouter.toWebHandler(
          authApp((request) => auth.handler(request), workspaceSeams(auth.api)).pipe(
            HttpRouter.provideRequest(services),
          ),
          { disableLogger: true },
        );

        const post = (path: string, body: WireRecord) =>
          Effect.promise(() =>
            handler(
              new Request(`${BASE_URL}/api/auth/${path}`, {
                method: "POST",
                headers: { origin: BASE_URL, "content-type": "application/json" },
                body: JSON.stringify(body),
              }),
            ),
          );

        const answered = yield* post("sign-up/email", ADA);
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const userId = decodeSignedUp(yield* Effect.promise(() => answered.json())).user.id;
        const signedIn = yield* post("sign-in/email", { email: ADA.email, password: ADA.password });
        assert.equal(signedIn.status, HOSTED_HTTP_STATUS.OK);
        yield* Effect.promise(() => dispose());

        const sentTo = (pathname: string) =>
          resend.requests
            .filter((request) => request.pathname === pathname)
            .map((request): WireValue => JSON.parse(request.body ?? "{}"));

        assert.deepEqual(sentTo("/contacts"), [
          {
            email: ADA.email,
            first_name: "Ada",
            segments: [{ id: "c290144d-226c-4ad4-ab7b-0cf0cca8cd8d" }],
            topics: [{ id: "011d1425-2e35-4da4-87f1-f23c4921a019", subscription: "opt_in" }],
          },
        ]);
        assert.deepEqual(sentTo("/events/send"), [
          { event: "vespin.signed_up", email: ADA.email, payload: { greeting: "Hey Ada," } },
        ]);

        const emails = resend.requests
          .filter((request) => request.pathname === "/emails")
          .map(
            (
              request,
            ): {
              from: string;
              to: string[];
              scheduled_at: string;
              template: { id: string; variables: { GREETING: string } };
            } => JSON.parse(request.body ?? "{}"),
          );

        assert.equal(emails.length, 1);
        assert.equal(emails[0]?.from, WELCOME_FROM);
        assert.deepEqual(emails[0]?.to, [ADA.email]);
        assert.deepEqual(emails[0]?.template, {
          id: "founder-welcome",
          variables: { GREETING: "Hey Ada," },
        });
        assert.equal(emails[0]?.scheduled_at, "1970-01-02T01:00:00.000Z");

        const [personal, ...others] = yield* Database.use((db) =>
          db
            .select({ organizationId: personalWorkspace.organizationId })
            .from(personalWorkspace)
            .where(eq(personalWorkspace.userId, userId)),
        );

        assert.ok(personal);
        assert.equal(others.length, 0);
        assert.deepEqual(
          yield* Database.use((db) =>
            db
              .select({ organizationId: member.organizationId, role: member.role })
              .from(member)
              .where(eq(member.userId, userId)),
          ),
          [{ organizationId: personal.organizationId, role: WORKSPACE_ROLE.OWNER }],
        );
        assert.deepEqual(
          yield* Database.use((db) =>
            db
              .select({
                organizationId: agentTable.organizationId,
                userId: agentTable.userId,
                servesUserId: agentTable.servesUserId,
                managerRole: agentTable.managerRole,
                title: agentTable.title,
              })
              .from(agentTable)
              .where(eq(agentTable.userId, userId)),
          ),
          [
            {
              organizationId: personal.organizationId,
              userId,
              servesUserId: userId,
              managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
              title: "Chief of Staff",
            },
          ],
        );
      }).pipe(Effect.provide(sqlClientOverPglite(client)));
    }),
);
