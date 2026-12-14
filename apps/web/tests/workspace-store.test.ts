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
  listWorkspaces,
  personalWorkspaceOf,
  readWorkspacePhoto,
} from "@repo/database/models/workspace-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { WORKSPACES_READ, workspacesOfLiveRows } from "@repo/features/workspace-live";
import { PERSONAL_WORKSPACE_NAME, WORKSPACE_PHOTO_TYPE } from "@repo/features/workspace-wire";
import { workspacesRead } from "@repo/service/live/reads/workspaces";
import { openWorkspacePlugin } from "@repo/service/testing/workspace-plugin";
import { EXPERIMENT } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Cause, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";

const GRADUATED_SERVED = [
  { experiment: "custom-mcp-servers", on: true, changedBy: null, changedAt: 1_796_342_400_000 },
  { experiment: "gemini", on: true, changedBy: null, changedAt: 1_796_428_800_000 },
  { experiment: "harness-switch", on: true, changedBy: null, changedAt: 1_796_342_400_000 },
];

const insertPersonalRow = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const createdAt = yield* DateTime.nowAsDate;
    yield* Database.use((db) =>
      db.insert(personalWorkspace).values({ userId, organizationId, createdAt }),
    );
  });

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

    return workspacesOfLiveRows(yield* Schema.decodeUnknownEffect(WORKSPACES_READ.rows)(rows));
  });

const listedAsLive = (userId: string) =>
  Effect.gen(function* () {
    const own = Option.getOrUndefined(yield* personalWorkspaceOf(userId));

    return (yield* listWorkspaces(userId)).map((listed) =>
      listed.id === own
        ? { ...listed, name: PERSONAL_WORKSPACE_NAME, keyName: listed.name }
        : listed,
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
        const acme = yield* openSharedWorkspace(seams, "Acme", owner, [teammate]);
        const beta = yield* openSharedWorkspace(seams, "Beta", teammate, [owner]);
        yield* keepLogo(acme.id, photoUrl(WORKSPACE_PHOTO_TYPE.PNG, PNG_BYTES));
        yield* keepLogo(beta.id, "https://example.test/beta.png");
        const now = yield* DateTime.nowAsDate;
        const later = new Date(now.getTime() + 1000);
        yield* connectInstallation(acme.id, 902, GITHUB_INSTALLATION_STATUS.ACTIVE, later);
        yield* connectInstallation(acme.id, 901, GITHUB_INSTALLATION_STATUS.SUSPENDED, now);
        yield* setWorkspaceExperiment({
          organizationId: acme.id,
          experiment: EXPERIMENT.REPLY_BUTTONS,
          on: true,
          by: owner,
        });
        yield* setWorkspaceExperiment({
          organizationId: acme.id,
          experiment: EXPERIMENT.REPLY_BUTTONS,
          on: false,
          by: teammate,
        });

        for (const reader of [owner, teammate, outsider]) {
          assert.deepEqual(yield* liveWorkspacesOf(reader), yield* listedAsLive(reader));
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
            { experiment: EXPERIMENT.REPLY_BUTTONS, on: false, changedBy: "Teammate" },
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
          assert.deepEqual(yield* liveWorkspacesOf(owner), yield* listedAsLive(owner), logo);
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
            yield* insertPersonalRow(userId, id).pipe(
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
});

const PERSONAL_COLUMNS = {
  name: organization.name,
  slug: organization.slug,
  metadata: organization.metadata,
};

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
        assert.equal(adasSlug?.name, "Personal");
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
