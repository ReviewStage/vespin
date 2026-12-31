import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  GITHUB_ACCOUNT_TYPE,
  GITHUB_INSTALLATION_STATUS,
} from "@repo/database/github-installation-vocabulary";
import { recordGitHubApprovalRequest } from "@repo/database/models/github-approval-request-store";
import {
  hostWorkspaceSeed,
  recordHostWorkspaceSeedPublished,
} from "@repo/database/models/host-workspace-seeds";
import {
  carryOverUnchecked,
  checkedAppRepositoryIds,
  setAppRepositoriesChecked,
} from "@repo/database/models/workspace-repositories";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { member } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { githubRepository } from "@repo/database/schemas/github-repository";
import { workspaceRepository } from "@repo/database/schemas/workspace-repository";
import {
  getTestDB,
  joinWorkspace,
  openHost,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { SANDBOX_SEED } from "@repo/features/sandbox-request-wire";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { listWorkspaces } from "../live/reads/workspaces.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import {
  type ConnectedInstallation,
  installationsOfWorkspace,
  LINK_OUTCOME,
  linkInstallation,
  linkInstallationAs,
  MOVE_OUTCOME,
  moveInstallationsAs,
  setInstallationStatus,
} from "./github-installations.js";

function freshInstallation(login = "octo-org"): ConnectedInstallation {
  return {
    installationId: randomInt(1, 2 ** 40),
    accountId: randomInt(1, 2 ** 40),
    accountLogin: login,
    accountType: GITHUB_ACCOUNT_TYPE.ORGANIZATION,
    suspended: false,
  };
}

const rowsOf = (...installationIds: readonly number[]) =>
  Database.use((db) =>
    db
      .select({
        organizationId: githubInstallation.organizationId,
        installationId: githubInstallation.installationId,
        accountLogin: githubInstallation.accountLogin,
        status: githubInstallation.status,
        createdAt: githubInstallation.createdAt,
      })
      .from(githubInstallation)
      .where(inArray(githubInstallation.installationId, [...installationIds]))
      .orderBy(asc(githubInstallation.installationId)),
  );

const rowsOfAccount = (accountId: number) =>
  Database.use((db) =>
    db
      .select({
        organizationId: githubInstallation.organizationId,
        installationId: githubInstallation.installationId,
        status: githubInstallation.status,
        createdAt: githubInstallation.createdAt,
      })
      .from(githubInstallation)
      .where(eq(githubInstallation.accountId, accountId)),
  );

const seen = (id: number, name = `repository-${id}`) => ({
  id,
  fullName: `octo-org/${name}`,
  updatedAt: new Date(1),
});

const checkedIn = (organizationId: string) =>
  Effect.map(checkedAppRepositoryIds(organizationId), (ids) =>
    [...ids].toSorted((left, right) => left - right),
  );

const uncheckedNamesIn = (organizationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ repository: githubRepository.fullName })
        .from(workspaceRepository)
        .innerJoin(
          githubRepository,
          eq(githubRepository.id, workspaceRepository.githubRepositoryId),
        )
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            isNotNull(workspaceRepository.appUncheckedAt),
          ),
        ),
    ),
    (rows) => rows.map((row) => row.repository).toSorted(),
  );

const uncarried = (installationId: number) =>
  Database.use((db) =>
    db
      .update(githubInstallation)
      .set({ appChecksCarriedAt: null })
      .where(eq(githubInstallation.installationId, installationId)),
  );

it.layer(getTestDB())("a workspace's GitHub installations in the store", (it) => {
  it.effect(
    "a member checks and unchecks their workspace's repositories, another workspace's stay as they were, and an outsider changes neither",
    () =>
      Effect.gen(function* () {
        const [owner, outsider] = [yield* openGithubUser(), yield* openGithubUser()];
        const workspace = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(outsider);
        const [one, two, three] = [seen(9011), seen(9012), seen(9013)];
        const now = new Date(5);

        yield* setAppRepositoriesChecked(yield* memberDb(owner), workspace, [two, one], true, now);
        yield* setAppRepositoriesChecked(yield* memberDb(outsider), elsewhere, [one], true, now);
        yield* setAppRepositoriesChecked(yield* memberDb(outsider), workspace, [three], true, now);
        yield* setAppRepositoriesChecked(yield* memberDb(outsider), workspace, [two], false, now);
        const checked = yield* checkedIn(workspace);
        yield* setAppRepositoriesChecked(yield* memberDb(owner), workspace, [one], false, now);

        expect(checked).toEqual([9011, 9012]);
        expect(yield* checkedIn(workspace)).toEqual([9012]);
        expect(yield* checkedIn(elsewhere)).toEqual([9011]);
      }),
  );

  it.effect(
    "a new installation checks every repository granted once, a reinstall checks them all again but those unchecked, and another workspace starts from its own",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        const installation = freshInstallation();
        const { installationId } = installation;
        const again = { ...installation, installationId: installationId + 1 };
        const [one, hidden, later, last] = [seen(9021), seen(9022), seen(9023), seen(9024)];
        const owners = yield* memberDb(owner);
        yield* linkInstallation(workspace, installation);
        yield* carryOverUnchecked(workspace, installationId, [one, hidden], new Date(5));
        yield* setAppRepositoriesChecked(owners, workspace, [one, hidden], false, new Date(6));
        yield* setAppRepositoriesChecked(owners, workspace, [one], true, new Date(7));
        yield* linkInstallation(workspace, installation);
        yield* carryOverUnchecked(workspace, installationId, [one, hidden, later], new Date(8));
        const relinked = yield* checkedIn(workspace);

        yield* setInstallationStatus(installationId, GITHUB_INSTALLATION_STATUS.DELETED);
        yield* linkInstallation(workspace, again);
        yield* carryOverUnchecked(
          workspace,
          again.installationId,
          [one, hidden, last],
          new Date(9),
        );
        const reinstalled = yield* checkedIn(workspace);

        yield* setInstallationStatus(again.installationId, GITHUB_INSTALLATION_STATUS.DELETED);
        yield* linkInstallation(elsewhere, again);
        yield* carryOverUnchecked(elsewhere, again.installationId, [one, hidden], new Date(10));

        expect(relinked).toEqual([9021]);
        expect(reinstalled).toEqual([9021, 9024]);
        expect(yield* checkedIn(elsewhere)).toEqual([9021, 9022]);
      }),
  );

  it.effect(
    "a reinstall on the account moves its row onto the new installation within its workspace, keeping its first moment, and another workspace cannot take it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        const installation = freshInstallation();
        yield* linkInstallation(workspace, installation);
        yield* setInstallationStatus(
          installation.installationId,
          GITHUB_INSTALLATION_STATUS.DELETED,
        );
        const [before] = yield* rowsOfAccount(installation.accountId);
        yield* TestClock.adjust("1 hour");
        const reinstalled = { ...installation, installationId: installation.installationId + 1 };
        const stolen = { ...installation, installationId: installation.installationId + 2 };

        const moved = yield* linkInstallation(workspace, reinstalled);
        const refused = yield* linkInstallation(elsewhere, stolen);

        assert.deepEqual([moved, refused], [LINK_OUTCOME.LINKED, LINK_OUTCOME.ALREADY_CONNECTED]);
        assert.deepEqual(yield* rowsOfAccount(installation.accountId), [
          {
            organizationId: workspace,
            installationId: reinstalled.installationId,
            status: GITHUB_INSTALLATION_STATUS.ACTIVE,
            createdAt: before?.createdAt,
          },
        ]);
      }),
  );

  it.effect(
    "an account whose installation is live, active or suspended, is never taken by another workspace's install",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const holder = yield* openWorkspace(owner);
        const other = yield* openWorkspace(owner);
        const active = freshInstallation("acme-org");
        const suspended = { ...freshInstallation("acme-labs"), suspended: true };
        yield* linkInstallation(holder, active);
        yield* linkInstallation(holder, suspended);
        const kept = yield* rowsOf(active.installationId, suspended.installationId);
        yield* TestClock.adjust("1 hour");

        const outcomes = yield* Effect.forEach([active, suspended], (installation) =>
          linkInstallation(other, {
            ...installation,
            installationId: installation.installationId + 1,
            accountLogin: "taken",
            suspended: false,
          }),
        );

        assert.deepEqual(outcomes, [
          LINK_OUTCOME.ALREADY_CONNECTED,
          LINK_OUTCOME.ALREADY_CONNECTED,
        ]);
        assert.deepEqual(yield* installationsOfWorkspace(other), []);
        assert.deepEqual(yield* rowsOf(active.installationId, suspended.installationId), kept);
      }),
  );

  it.effect(
    "the callback's link writes for an owner or an admin as their role stands at the write, and for a member or a stranger writes nothing",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const admin = yield* openGithubUser();
        const demoted = yield* openGithubUser();
        const teammate = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, admin, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspace, demoted, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspace, teammate, WORKSPACE_ROLE.MEMBER);
        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: WORKSPACE_ROLE.MEMBER })
            .where(and(eq(member.organizationId, workspace), eq(member.userId, demoted))),
        );

        const [asOwner, asAdmin, asDemoted, asTeammate, asStranger] = [
          freshInstallation(),
          freshInstallation(),
          freshInstallation(),
          freshInstallation(),
          freshInstallation(),
        ] as const;

        const outcomes = [
          yield* linkInstallationAs(owner, workspace, asOwner),
          yield* linkInstallationAs(admin, workspace, asAdmin),
          yield* linkInstallationAs(demoted, workspace, asDemoted),
          yield* linkInstallationAs(teammate, workspace, asTeammate),
          yield* linkInstallationAs(stranger, workspace, asStranger),
        ];

        expect(outcomes.map((each) => each.outcome)).toEqual([
          LINK_OUTCOME.LINKED,
          LINK_OUTCOME.LINKED,
          LINK_OUTCOME.NOT_PERMITTED,
          LINK_OUTCOME.NOT_PERMITTED,
          LINK_OUTCOME.NOT_PERMITTED,
        ]);
        assert.deepEqual(
          (yield* rowsOf(
            asDemoted.installationId,
            asTeammate.installationId,
            asStranger.installationId,
          )).length,
          0,
        );
      }),
  );

  it.effect("a webhook's status reaches the installation it names and no other workspace's", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const first = freshInstallation();
      const second = freshInstallation();
      const firstWorkspace = yield* openWorkspace(owner);
      const secondWorkspace = yield* openWorkspace(owner);
      yield* linkInstallation(firstWorkspace, first);
      yield* linkInstallation(secondWorkspace, second);

      yield* setInstallationStatus(first.installationId, GITHUB_INSTALLATION_STATUS.DELETED);

      assert.deepEqual(
        (yield* rowsOf(first.installationId, second.installationId)).map((row) => [
          row.installationId,
          row.status,
        ]),
        [
          [first.installationId, GITHUB_INSTALLATION_STATUS.DELETED],
          [second.installationId, GITHUB_INSTALLATION_STATUS.ACTIVE],
        ].sort(([left], [right]) => Number(left) - Number(right)),
      );
    }),
  );

  it.effect(
    "a workspace's GitHub accounts are read by its members, and an account outside it reads no workspace at all",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const teammate = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate, WORKSPACE_ROLE.MEMBER);
        const installation = freshInstallation();
        yield* linkInstallation(workspace, installation);

        const connected = {
          github: { login: installation.accountLogin, active: true },
          githubInstallations: [
            {
              installationId: installation.installationId,
              login: installation.accountLogin,
              active: true,
            },
          ],
        };

        const asTeammate = yield* workspaceOf(teammate, workspace);
        const listed = (yield* listWorkspaces(teammate)).filter((one) => one.id === workspace);

        assert.ok(Option.isSome(asTeammate));
        assert.deepEqual(
          {
            github: asTeammate.value.github,
            githubInstallations: asTeammate.value.githubInstallations,
          },
          connected,
        );
        assert.deepEqual(
          listed.map(({ github, githubInstallations }) => ({ github, githubInstallations })),
          [connected],
        );
        assert.deepEqual(yield* workspaceOf(stranger, workspace), Option.none());
        assert.deepEqual(yield* listWorkspaces(stranger), []);
      }),
  );

  it.effect(
    "moving active accounts transfers their checked repositories, clears approval, and leaves suspended accounts in place",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const mac = yield* openHost(owner);
        const source = mac.organizationId;
        const target = yield* openWorkspace(owner);
        const moved = freshInstallation("acme-org");
        const suspended = { ...freshInstallation("paused-org"), suspended: true };
        const existingOnTarget = freshInstallation("target-org");
        yield* linkInstallation(source, moved);
        yield* linkInstallation(source, suspended);
        yield* linkInstallation(target, existingOnTarget);
        const now = new Date("2026-12-23T00:00:00Z");
        const chosen = { ...seen(9031), fullName: "Acme-Org/chosen" };
        const stale = { ...seen(9032), fullName: "acme-org/stale" };
        const paused = { ...seen(9033), fullName: "paused-org/app" };
        const standing = { ...seen(9034), fullName: "target-org/app" };
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          source,
          [chosen, paused],
          true,
          now,
        );
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          target,
          [stale, standing],
          true,
          now,
        );
        yield* recordGitHubApprovalRequest(yield* memberDb(owner), target, now);

        const cached = {
          ...mac,
          base: "seed-1.raw",
          generation: 1,
          repositories: ["acme-org/relay"],
          sizeBytes: 1024,
          imageDigest: "sha256:pinned",
          at: now,
        };

        yield* recordHostWorkspaceSeedPublished(cached);

        const outcome = yield* moveInstallationsAs(yield* memberDb(owner), source, target);
        yield* recordHostWorkspaceSeedPublished({ ...cached, generation: 2, base: "seed-2.raw" });

        expect(Option.getOrThrow(yield* hostWorkspaceSeed(mac))).toMatchObject({
          base: SANDBOX_SEED.EMPTY_BASE,
          repositories: [],
        });

        expect(outcome).toBe(MOVE_OUTCOME.MOVED);
        expect((yield* installationsOfWorkspace(source)).map((row) => row.installationId)).toEqual([
          suspended.installationId,
        ]);
        expect(
          (yield* installationsOfWorkspace(target)).map((row) => row.installationId).sort(),
        ).toEqual([moved.installationId, existingOnTarget.installationId].sort());
        expect(yield* checkedIn(source)).toEqual([paused.id]);
        expect(yield* checkedIn(target)).toEqual([chosen.id, standing.id]);
        const targetWorkspace = yield* workspaceOf(owner, target);

        expect(Option.getOrThrow(targetWorkspace).githubApprovalRequestedAt).toBeUndefined();
      }),
  );

  it.effect(
    "moving installations refuses unless the caller manages both source and target workspaces",
    () =>
      Effect.gen(function* () {
        const sourceOwner = yield* openGithubUser();
        const targetOwner = yield* openGithubUser();
        const caller = yield* openGithubUser();
        const source = yield* openWorkspace(sourceOwner);
        const target = yield* openWorkspace(targetOwner);
        const installation = freshInstallation("acme-org");
        yield* linkInstallation(source, installation);

        const stranger = yield* moveInstallationsAs(yield* memberDb(caller), source, target);
        yield* joinWorkspace(source, caller, WORKSPACE_ROLE.MEMBER);
        yield* joinWorkspace(target, caller, WORKSPACE_ROLE.ADMIN);
        const memberOfSource = yield* moveInstallationsAs(yield* memberDb(caller), source, target);

        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: WORKSPACE_ROLE.ADMIN })
            .where(and(eq(member.organizationId, source), eq(member.userId, caller))),
        );
        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: WORKSPACE_ROLE.MEMBER })
            .where(and(eq(member.organizationId, target), eq(member.userId, caller))),
        );
        const memberOfTarget = yield* moveInstallationsAs(yield* memberDb(caller), source, target);

        expect([stranger, memberOfSource, memberOfTarget]).toEqual([
          MOVE_OUTCOME.NOT_FOUND,
          MOVE_OUTCOME.NOT_PERMITTED,
          MOVE_OUTCOME.NOT_PERMITTED,
        ]);
        expect((yield* installationsOfWorkspace(source)).map((row) => row.installationId)).toEqual([
          installation.installationId,
        ]);
        expect(yield* installationsOfWorkspace(target)).toEqual([]);
      }),
  );

  it.effect(
    "the callback link transfers an installation when the caller manages both workspaces, and refuses otherwise",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const other = yield* openGithubUser();
        const mac = yield* openHost(owner);
        const source = mac.organizationId;
        const target = yield* openWorkspace(owner);
        const otherTarget = yield* openWorkspace(other);
        const installation = freshInstallation("acme-org");
        yield* linkInstallation(source, installation);
        yield* uncarried(installation.installationId);
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          source,
          [{ ...seen(9041), fullName: "acme-org/private" }],
          false,
          new Date(1),
        );

        const retained = freshInstallation("retained");
        yield* linkInstallation(source, retained);
        yield* recordHostWorkspaceSeedPublished({
          ...mac,
          base: "retained.raw",
          generation: 1,
          repositories: ["retained/app"],
          sizeBytes: 1024,
          imageDigest: "sha256:pinned",
          at: new Date("2026-12-23T00:00:00Z"),
        });

        const refused = yield* linkInstallationAs(other, otherTarget, installation);
        const transferred = yield* linkInstallationAs(owner, target, installation);

        expect(refused).toEqual({ outcome: LINK_OUTCOME.ALREADY_CONNECTED });
        expect(transferred).toEqual({ outcome: LINK_OUTCOME.LINKED, movedFrom: source });
        expect(Option.getOrThrow(yield* hostWorkspaceSeed(mac))).toMatchObject({
          base: "retained.raw",
          repositories: ["retained/app"],
          imageDigest: "sha256:pinned",
        });
        expect((yield* installationsOfWorkspace(source)).map((row) => row.installationId)).toEqual([
          retained.installationId,
        ]);
        expect((yield* installationsOfWorkspace(target)).map((row) => row.installationId)).toEqual([
          installation.installationId,
        ]);
        expect(yield* uncheckedNamesIn(source)).toEqual([]);
        expect(yield* uncheckedNamesIn(target)).toEqual(["acme-org/private"]);

        yield* carryOverUnchecked(
          target,
          installation.installationId,
          [
            { ...seen(9041), fullName: "acme-org/private" },
            { ...seen(9042), fullName: "acme-org/open" },
          ],
          new Date(5),
        );

        expect(yield* checkedIn(target)).toEqual([9042]);
      }),
  );
});
