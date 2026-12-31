import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  GITHUB_ACCOUNT_TYPE,
  GITHUB_INSTALLATION_STATUS,
  type GitHubInstallationStatus,
} from "@repo/database/github-installation-vocabulary";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import {
  ensurePersonalWorkspace,
  personalWorkspaceOf,
  readWorkspacePhoto,
} from "@repo/database/models/workspace-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  makePersonal,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { orderedLiveParts } from "@repo/features/live-read";
import { WORKSPACES_READ, workspacesOf } from "@repo/features/workspace-live";
import { WORKSPACE_PHOTO_TYPE } from "@repo/features/workspace-wire";
import { EXPERIMENT } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Cause, DateTime, Effect, Exit, Latch, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { listWorkspaces, workspacesRead } from "../live/reads/workspaces.js";
import { openWorkspacePlugin } from "../testing/workspace-plugin.js";

const GRADUATED_SERVED = [
  { experiment: "custom-mcp-servers", on: true, changedBy: null, changedAt: 1_796_342_400_000 },
  { experiment: "gemini", on: true, changedBy: null, changedAt: 1_796_428_800_000 },
  { experiment: "harness-switch", on: true, changedBy: null, changedAt: 1_796_342_400_000 },
];

const openUser = (name: string) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Database.use((db) =>
      db.insert(user).values({ id: userId, name, email: `${userId}@app.test` }),
    );

    return userId;
  });

const openSharedWorkspace = (
  seams: WorkspaceSeams,
  name: string,
  owner: string,
  teammates: readonly string[],
) =>
  Effect.gen(function* () {
    const slug = `${name.toLowerCase()}-${randomUUID()}`;
    const { id } = yield* seams.createOrganization({ name, slug, userId: owner, metadata: {} });

    for (const teammate of teammates) yield* joinWorkspace(id, teammate, WORKSPACE_ROLE.MEMBER);

    return { id, slug };
  });

const PNG_BYTES = "iVBORw0KGgo=";
const JPEG_BYTES = "/9j/4AAQSkZJRg==";
const photoUrl = (type: string, base64: string) => `data:${type};base64,${base64}`;

const keepLogo = (organizationId: string, logo: string | null) =>
  Database.use((db) =>
    db.update(organization).set({ logo }).where(eq(organization.id, organizationId)),
  );

const keepImage = (userId: string, image: string | null) =>
  Database.use((db) => db.update(user).set({ image }).where(eq(user.id, userId)));

const liveWorkspacesOf = (userId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const statements = Option.getOrThrow(workspacesRead.statements({ userId }));

    const rows = yield* Effect.all({
      workspaces: sql.unsafe(statements.workspaces.sql, [...statements.workspaces.params]),
      installations: sql.unsafe(statements.installations.sql, [...statements.installations.params]),
      experiments: sql.unsafe(statements.experiments.sql, [...statements.experiments.params]),
    });

    return workspacesOf(
      orderedLiveParts(
        WORKSPACES_READ,
        yield* Schema.decodeUnknownEffect(WORKSPACES_READ.rows)(rows),
      ),
    );
  });

const connectInstallation = (
  organizationId: string,
  installationId: number,
  status: GitHubInstallationStatus,
  linkedAt: Date,
) =>
  Database.use((db) =>
    db.insert(githubInstallation).values({
      organizationId,
      installationId,
      accountId: installationId,
      accountLogin: `account-${installationId}`,
      accountType: GITHUB_ACCOUNT_TYPE.ORGANIZATION,
      status,
      createdAt: linkedAt,
      updatedAt: linkedAt,
    }),
  );

it.layer(getTestDB())("an account's workspaces over effect/unstable/sql", (it) => {
  it.effect("a workspace's photo is read as its bytes by a member, and by no one else", () =>
    Effect.gen(function* () {
      const seams = yield* fakeWorkspaceSeams;
      const owner = yield* openUser("Owner");
      const teammate = yield* openUser("Teammate");
      const stranger = yield* openUser("Stranger");
      const acme = yield* openSharedWorkspace(seams, "Acme", owner, [teammate]);
      const plain = yield* openSharedWorkspace(seams, "Plain", owner, []);
      yield* keepLogo(acme.id, photoUrl(WORKSPACE_PHOTO_TYPE.PNG, PNG_BYTES));

      const read = yield* readWorkspacePhoto(teammate, acme.id);

      assert.ok(Option.isSome(read));
      assert.equal(read.value.contentType, WORKSPACE_PHOTO_TYPE.PNG);
      assert.equal(Buffer.from(read.value.bytes).toString("base64"), PNG_BYTES);
      assert.deepEqual(yield* readWorkspacePhoto(stranger, acme.id), Option.none());
      assert.deepEqual(yield* readWorkspacePhoto(owner, plain.id), Option.none());
    }),
  );

  it.effect(
    "the live statements deliver the workspaces the held read lists, photos, installations, and experiments among them, to each member and none of them to an outsider",
    () =>
      Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const owner = yield* openUser("Owner");
        const teammate = yield* openUser("Teammate");
        const outsider = yield* openUser("Outsider");
        const ownersFirst = yield* ensurePersonalWorkspace(owner, seams);
        assert.ok(Option.isSome(ownersFirst));
        assert.ok(Option.isSome(yield* ensurePersonalWorkspace(outsider, seams)));
        yield* keepImage(owner, "https://avatars.githubusercontent.com/u/1");
        yield* joinWorkspace(ownersFirst.value, teammate, WORKSPACE_ROLE.MEMBER);
        const acme = yield* openSharedWorkspace(seams, "Acme", owner, []);
        yield* joinWorkspace(acme.id, teammate, WORKSPACE_ROLE.ADMIN);
        const beta = yield* openSharedWorkspace(seams, "Beta", teammate, [owner]);
        yield* keepLogo(acme.id, photoUrl(WORKSPACE_PHOTO_TYPE.PNG, PNG_BYTES));
        yield* keepLogo(beta.id, "https://example.test/beta.png");
        const now = yield* DateTime.nowAsDate;
        const later = new Date(now.getTime() + 1000);
        yield* connectInstallation(acme.id, 902, GITHUB_INSTALLATION_STATUS.ACTIVE, later);
        yield* connectInstallation(acme.id, 901, GITHUB_INSTALLATION_STATUS.SUSPENDED, now);
        yield* setWorkspaceExperiment(yield* workspaceDb(owner, acme.id, WORKSPACE_ROLE.OWNER), {
          experiment: EXPERIMENT.QUIET_TASK_NUDGES,
          on: true,
        });
        yield* setWorkspaceExperiment(yield* workspaceDb(teammate, acme.id, WORKSPACE_ROLE.ADMIN), {
          experiment: EXPERIMENT.QUIET_TASK_NUDGES,
          on: false,
        });

        for (const reader of [owner, teammate, outsider]) {
          assert.deepEqual(yield* liveWorkspacesOf(reader), yield* listWorkspaces(reader));
        }

        const ownersFirstListed = (yield* liveWorkspacesOf(teammate)).find(
          (one) => one.id === ownersFirst.value,
        );

        assert.equal(ownersFirstListed?.pictureUrl, "https://avatars.githubusercontent.com/u/1");

        const theirs = (yield* liveWorkspacesOf(outsider)).map((workspace) => workspace.id);
        assert.ok(!theirs.includes(acme.id) && !theirs.includes(beta.id));
        const acmeListed = (yield* liveWorkspacesOf(teammate)).find((one) => one.id === acme.id);
        assert.deepEqual(acmeListed?.github, { login: "account-902", active: true });
        assert.deepEqual(
          acmeListed?.experiments?.map(({ experiment, on, changedBy }) => ({
            experiment,
            on,
            changedBy: changedBy?.name,
          })),
          [
            { experiment: "custom-mcp-servers", on: true, changedBy: undefined },
            { experiment: "gemini", on: true, changedBy: undefined },
            {
              experiment: "harness-switch",
              on: true,
              changedBy: undefined,
            },
            { experiment: EXPERIMENT.QUIET_TASK_NUDGES, on: false, changedBy: "Teammate" },
          ],
        );
        yield* connectInstallation(beta.id, 903, GITHUB_INSTALLATION_STATUS.ACTIVE, now);
        yield* connectInstallation(beta.id, 904, GITHUB_INSTALLATION_STATUS.DELETED, later);
        const betaListed = (yield* listWorkspaces(teammate)).find((one) => one.id === beta.id);
        assert.equal(betaListed?.pictureUrl, "https://avatars.githubusercontent.com/u/903?v=4");
        assert.deepEqual(yield* liveWorkspacesOf(teammate), yield* listWorkspaces(teammate));

        const own = Option.getOrThrow(yield* personalWorkspaceOf(owner));

        for (const logo of [
          photoUrl(WORKSPACE_PHOTO_TYPE.PNG, JPEG_BYTES),
          "data:image/png;base64,not base64!",
          photoUrl(WORKSPACE_PHOTO_TYPE.PNG, "iVBORw0KGg"),
          photoUrl("image/svg+xml", "PHN2Zz48L3N2Zz4="),
          photoUrl(WORKSPACE_PHOTO_TYPE.JPEG, JPEG_BYTES),
        ]) {
          yield* keepLogo(own, logo);
          assert.deepEqual(yield* liveWorkspacesOf(owner), yield* listWorkspaces(owner), logo);
        }
      }),
  );

  it.effect("a first workspace a racing ensure made first is adopted, not doubled", () =>
    Effect.gen(function* () {
      const plugin = yield* fakeWorkspaceSeams;
      const database = yield* Database;
      const userId = yield* openUser("Grace Hopper");
      const raced: string[] = [];

      const racing: WorkspaceSeams = {
        createOrganization: (creation) =>
          Effect.gen(function* () {
            const { id } = yield* plugin.createOrganization(creation);
            yield* makePersonal(id, userId).pipe(
              Effect.orDie,
              Effect.provideService(Database, database),
            );
            raced.push(id);

            return yield* Effect.fail(new Cause.UnknownError(undefined, "Organization exists"));
          }),
      };

      const ensured = yield* ensurePersonalWorkspace(userId, racing);

      assert.deepEqual(ensured, Option.some(raced[0]));
      assert.deepEqual(yield* listWorkspaces(userId), [
        {
          id: raced[0],
          name: "Grace Hopper",
          slug: "grace-hopper",
          role: WORKSPACE_ROLE.OWNER,
          github: null,
          githubInstallations: [],
          memberCount: 1,
          personal: true,
          experiments: GRADUATED_SERVED,
          pullRequestFooter: true,
        },
      ]);
    }),
  );

  it.effect("two ensures that each make a workspace at once link one, and both answer it", () =>
    Effect.gen(function* () {
      const plugin = yield* fakeWorkspaceSeams;
      const userId = yield* openUser("Annie Easley");
      const bothMade = yield* Latch.make();
      const made: string[] = [];

      const racing: WorkspaceSeams = {
        createOrganization: (creation) =>
          Effect.gen(function* () {
            const slug = `${creation.slug}-${randomUUID()}`;
            const created = yield* plugin.createOrganization({ ...creation, slug });
            made.push(created.id);

            if (made.length === 2) yield* bothMade.open;
            yield* bothMade.await;

            return created;
          }),
      };

      const ensure = ensurePersonalWorkspace(userId, racing);
      const [first, second] = yield* Effect.all([ensure, ensure], { concurrency: 2 });
      const linked = Option.getOrThrow(first);

      assert.ok(made.includes(linked));
      assert.deepEqual(second, first);
      assert.deepEqual(yield* personalWorkspaceOf(userId), first);
    }),
  );

  it.effect(
    "a first workspace the release before made, which names no account, is linked, not doubled",
    () =>
      Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const userId = yield* openUser("Mary Jackson");

        const { id } = yield* seams.createOrganization({
          name: "Mary Jackson",
          slug: "mary-jackson",
          userId,
          metadata: { personal: true },
        });

        assert.deepEqual(yield* personalWorkspaceOf(userId), Option.none());
        assert.deepEqual(yield* ensurePersonalWorkspace(userId, seams), Option.some(id));
      }),
  );

  it.effect(
    "a first workspace the release before links in its own table is linked here at once",
    () =>
      Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const sql = yield* SqlClient.SqlClient;
        const userId = yield* openUser("Dorothy Vaughan");
        const slug = `workspace-${randomUUID()}`;
        const { id } = yield* seams.createOrganization({ name: slug, slug, userId, metadata: {} });
        yield* sql`insert into personal_workspace (user_id, organization_id, created_at) values (${userId}, ${id}, now())`;

        assert.deepEqual(yield* personalWorkspaceOf(userId), Option.some(id));
      }),
  );

  it.effect(
    "a workspace is one account's personal one alone: no one else finds or claims it, and deleting that account leaves it to its other members",
    () =>
      Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const owner = yield* openUser("Katherine Johnson");
        const teammate = yield* openUser("Katherine Johnson");
        const personal = Option.getOrThrow(yield* ensurePersonalWorkspace(owner, seams));
        yield* joinWorkspace(personal, teammate, WORKSPACE_ROLE.OWNER);

        assert.deepEqual(yield* personalWorkspaceOf(teammate), Option.none());
        const teammates = Option.getOrThrow(yield* ensurePersonalWorkspace(teammate, seams));
        assert.notEqual(teammates, personal);
        assert.deepEqual(yield* personalWorkspaceOf(owner), Option.some(personal));
        assert.deepEqual(yield* ensurePersonalWorkspace(owner, seams), Option.some(personal));

        const doubled = yield* Effect.exit(makePersonal(teammates, owner));
        assert.ok(Exit.isFailure(doubled));

        yield* Database.use((db) => db.delete(user).where(eq(user.id, owner)));

        const left = (yield* listWorkspaces(teammate)).find((one) => one.id === personal);
        assert.equal(left?.personal, undefined);
        assert.equal(left?.memberCount, 1);
      }),
  );
});

const PERSONAL_COLUMNS = { slug: organization.slug, metadata: organization.metadata };

it.effect(
  "the plugin makes the first workspace the account owns, and one squatting its slug is never adopted, the account's own workspace included",
  () =>
    Effect.gen(function* () {
      const { seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openUser("Ada Lovelace");
        const grace = yield* openUser("Grace Hopper");

        const squatted = yield* seams.createOrganization({
          name: "Grace Hopper",
          slug: "grace-hopper",
          userId: ada,
          metadata: { personal: true },
        });

        const adasTeam = yield* seams.createOrganization({
          name: "Ada Lovelace",
          slug: "ada-lovelace",
          userId: ada,
          metadata: {},
        });

        const adas = yield* ensurePersonalWorkspace(ada, seams);
        const graces = yield* ensurePersonalWorkspace(grace, seams);

        assert.ok(Option.isSome(adas));
        assert.ok(Option.isSome(graces));
        assert.notEqual(adas.value, adasTeam.id);
        assert.notEqual(graces.value, squatted.id);

        const [adasSlug] = yield* Database.use((db) =>
          db.select(PERSONAL_COLUMNS).from(organization).where(eq(organization.id, adas.value)),
        );

        assert.ok(adasSlug?.slug.startsWith("ada-lovelace-"));
        assert.equal(adasSlug?.metadata, '{"personal":true}');
        assert.deepEqual(
          yield* Database.use((db) =>
            db
              .select({ userId: member.userId, role: member.role })
              .from(member)
              .where(eq(member.organizationId, adas.value)),
          ),
          [{ userId: ada, role: WORKSPACE_ROLE.OWNER }],
        );

        const [gracesSlug] = yield* Database.use((db) =>
          db
            .select({ slug: organization.slug })
            .from(organization)
            .where(eq(organization.id, graces.value)),
        );

        assert.ok(gracesSlug?.slug.startsWith("grace-hopper-"));
        assert.deepEqual(yield* listWorkspaces(grace), [
          {
            id: graces.value,
            name: "Grace Hopper",
            slug: gracesSlug?.slug,
            role: WORKSPACE_ROLE.OWNER,
            github: null,
            githubInstallations: [],
            memberCount: 1,
            personal: true,
            experiments: GRADUATED_SERVED,
            pullRequestFooter: true,
          },
        ]);
      }).pipe(Effect.provide(database));
    }),
);
