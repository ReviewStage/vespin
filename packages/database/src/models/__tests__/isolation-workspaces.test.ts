import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { SENTRY_TRIGGER_EVENT, TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import {
  CLOUD_SETUP_SCRIPT,
  REPOSITORY_SCRIPT_KIND,
} from "@repo/features/workspace-sandbox-setup-wire";
import { eq, sql } from "drizzle-orm";
import { DateTime, Effect, Logger, Option, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import {
  INTEGRATION_INSTALLATION_STATUS,
  INTEGRATION_ROW_STATUS,
} from "../../integration-vocabulary.js";
import { PULL_REQUEST_CHAPTERS_STATUS } from "../../pull-request-chapters-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import {
  account,
  invitation,
  member,
  member as memberTable,
  organization,
  user,
} from "../../schemas/auth.js";
import { automation } from "../../schemas/automation.js";
import { integrationConnection } from "../../schemas/integration.js";
import { slackInstallation } from "../../schemas/slack-installation.js";
import { workspaceTokenRepository } from "../../schemas/workspace-token-repository.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  acceptInvitation,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openInstallationWorkspace,
  openTaskAgent,
  openWorkspace,
  startTask,
  WORKSPACE_ROLE,
} from "../../testing/index.js";
import {
  type AutomationChanges,
  automationRunPayload,
  createAutomation,
  createAutomationCommitted,
  deleteAutomation,
  githubAutomationsOn,
  integrationAutomationsOn,
  listAutomationRuns,
  listAutomations,
  type NewAutomation,
  readAutomation,
  recordAutomationRun,
  takeOverAutomationCommitted,
  updateAutomation,
  updateAutomationCommitted,
} from "../automation-store.js";
import { chiefsOfStaffServing, ensureChiefOfStaff } from "../chief-of-staff.js";
import {
  clearGitHubApprovalRequest,
  recordGitHubApprovalRequest,
} from "../github-approval-request-store.js";
import { githubMentionMember, githubMentionWorkspace } from "../github-mention-store.js";
import {
  type InstalledSkillFile,
  type InstalledSkillOwner,
  installSkill,
  listInstalledSkills,
  type NewInstalledSkill,
  readInstalledSkill,
  removeInstalledSkill,
} from "../installed-skill-store.js";
import {
  activeInstallationWorkspace,
  INSTALLATION_LINK,
  linkIntegrationInstallation,
  markIntegrationInstallationDeleted,
  workspaceIntegrationInstallations,
} from "../integration-installation-store.js";
import {
  cancelWorkspaceInvitation,
  createWorkspaceInvitation,
  isWorkspaceMemberAddress,
  listWorkspaceInvitations,
  pendingWorkspaceInvitations,
} from "../invitation-store.js";
import {
  deleteWorkspaceRows,
  handOverWorkspace,
  removeWorkspaceMember,
  setWorkspaceMemberRole,
} from "../organization-store.js";
import { parseKeyRing, sealWorkspaceVariable } from "../provider-key-seal.js";
import {
  CHAPTER_CLAIM_OUTCOME,
  type ChapterClaim,
  type ChapterClaimAnswer,
  type ChapterGenerationRequest,
  claimChapterGeneration,
  finishChapterGeneration,
  latestPullRequestChapters,
} from "../pull-request-chapters-store.js";
import {
  deleteSlackInstallation,
  linkSlackInstallation,
  openSlackBot,
  recordSlackMemberLookup,
  saveSlackBotToken,
  slackMemberByEmail,
  slackMemberLookup,
  slackMemberOf,
  slackUnresolvedConnections,
  workspaceSlackInstallation,
} from "../slack-installation-store.js";
import { createTask } from "../task-store.js";
import {
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "../workspace-drive-repositories.js";
import {
  listWorkspaceVariables,
  openWorkspaceEnvironment,
  removeWorkspaceVariable,
  setWorkspaceVariables,
} from "../workspace-environment-store.js";
import { listScriptRuns, recordScriptRun } from "../workspace-sandbox-script-run-store.js";
import {
  listRepositorySetups,
  listRunActions,
  readInstallScript,
  readRepositorySetup,
  readRunActions,
  removeInstallScript,
  removeRepositorySetup,
  setInstallScript,
  setRepositorySetup,
  setRunActions,
} from "../workspace-sandbox-script-store.js";
import {
  readWorkspaceSandboxVcpus,
  setWorkspaceSandboxVcpus,
  workspaceSandboxVcpusOf,
} from "../workspace-sandbox-size-store.js";
import {
  formerSlugHeld,
  setWorkspaceSlug,
  WorkspaceSlugTaken,
  workspaceIdOfSlug,
} from "../workspace-slug-store.js";
import { claimSoleWorkspace, listWorkspaces, workspacesWithTasks } from "../workspace-store.js";
import {
  addWorkspaceTokenRepositories,
  listWorkspaceTokenRepositories,
  removeWorkspaceTokenRepositories,
  workspaceTokenRepositoryAdder,
} from "../workspace-token-repository-store.js";

it.layer(getTestDB())(
  "a workspace's rows, which no other workspace or outsider reads or writes",
  (it) => {
    describe("the workspace store", () => {
      describe("a sole member's claim", () => {
        it.effect(
          "a member of a workspace someone else is still in is not made its owner, nor in their other workspace",
          () =>
            Effect.gen(function* () {
              const [ada, grace] = [yield* openAccount, yield* openAccount];
              const shared = yield* openWorkspace(ada);
              yield* joinWorkspace(shared, grace);
              const alone = yield* openWorkspace(ada);
              yield* joinWorkspace(alone, grace);
              yield* leaveWorkspace(alone, ada);

              yield* claimSoleWorkspace(grace, shared);

              const roles = (yield* listWorkspaces(grace)).map(({ id, role }) => ({ id, role }));
              assert.deepEqual(
                roles.toSorted((a, b) => a.id.localeCompare(b.id)),
                [
                  { id: shared, role: WORKSPACE_ROLE.MEMBER },
                  { id: alone, role: WORKSPACE_ROLE.MEMBER },
                ].toSorted((a, b) => a.id.localeCompare(b.id)),
              );
            }),
        );
      });
      describe("who invited a member", () => {
        it.effect(
          "names the inviter to the member they invited alone, and to no one once the inviter has left",
          () =>
            Effect.gen(function* () {
              const db = yield* Database;

              const [ada, grace, alan, linus] = [
                yield* openAccount,
                yield* openAccount,
                yield* openAccount,
                yield* openAccount,
              ];

              yield* db.update(user).set({ name: "Ada" }).where(eq(user.id, ada));
              const acme = yield* openWorkspace(ada);
              yield* acceptInvitation(acme, { inviterId: ada, inviteeId: grace });
              yield* joinWorkspace(acme, alan);
              const own = yield* openWorkspace(grace);
              const left = yield* openWorkspace(ada);
              yield* acceptInvitation(left, { inviterId: ada, inviteeId: grace });
              yield* leaveWorkspace(left, ada);
              const rejoined = yield* openWorkspace(ada);
              yield* joinWorkspace(rejoined, linus);
              yield* acceptInvitation(rejoined, { inviterId: ada, inviteeId: grace });
              yield* leaveWorkspace(rejoined, grace);
              yield* TestClock.adjust("1 minute");
              yield* acceptInvitation(rejoined, { inviterId: linus, inviteeId: grace });
              yield* leaveWorkspace(rejoined, linus);

              const invitedBy = (userId: string) =>
                Effect.map(listWorkspaces(userId), (workspaces) =>
                  workspaces
                    .map(({ id, invitedBy }) => ({ id, invitedBy }))
                    .toSorted((a, b) => a.id.localeCompare(b.id)),
                );

              assert.deepEqual(
                yield* invitedBy(grace),
                [
                  { id: acme, invitedBy: { name: "Ada" } },
                  { id: own, invitedBy: undefined },
                  { id: left, invitedBy: undefined },
                  { id: rejoined, invitedBy: undefined },
                ].toSorted((a, b) => a.id.localeCompare(b.id)),
              );
              assert.deepEqual(yield* invitedBy(alan), [{ id: acme, invitedBy: undefined }]);
              assert.deepEqual(
                yield* invitedBy(ada),
                [
                  { id: acme, invitedBy: undefined },
                  { id: rejoined, invitedBy: undefined },
                ].toSorted((a, b) => a.id.localeCompare(b.id)),
              );
            }),
        );
      });
      describe("a GitHub approval request", () => {
        it.effect(
          "is recorded by the workspace's own managers alone, read by its members alone, and cleared in its workspace alone",
          () =>
            Effect.gen(function* () {
              const [ada, grace, outsider] = [
                yield* openAccount,
                yield* openAccount,
                yield* openAccount,
              ];

              const acme = yield* openWorkspace(ada);
              yield* joinWorkspace(acme, grace);
              const other = yield* openWorkspace(outsider);
              const at = new Date(1_000);

              const requestedAt = (userId: string) =>
                Effect.map(listWorkspaces(userId), (workspaces) =>
                  workspaces.map((one) => [one.id, one.githubApprovalRequestedAt]),
                );

              assert.equal(yield* recordGitHubApprovalRequest(outsider, acme, at), false);
              assert.equal(yield* recordGitHubApprovalRequest(grace, acme, at), false);
              assert.deepEqual(yield* requestedAt(ada), [[acme, undefined]]);

              assert.equal(yield* recordGitHubApprovalRequest(ada, acme, at), true);
              yield* clearGitHubApprovalRequest(other);

              assert.deepEqual(yield* requestedAt(ada), [[acme, 1_000]]);
              assert.deepEqual(yield* requestedAt(grace), [[acme, 1_000]]);
              assert.deepEqual(yield* requestedAt(outsider), [[other, undefined]]);
            }),
        );
      });
      describe("the workspaces holding a task", () => {
        it.effect(
          "name each workspace with a task the account reaches, a finished one too, and none of another account's",
          () =>
            Effect.gen(function* () {
              const [ada, grace] = [yield* openAccount, yield* openAccount];
              const own = yield* openWorkspace(ada);
              yield* startTask(ada, { name: "Teammate invitations", status: TASK_STATUS.DONE });
              yield* startTask(grace, { name: "Billing export" });
              const shared = yield* openWorkspace(grace);
              yield* joinWorkspace(shared, ada);

              assert.deepEqual(yield* workspacesWithTasks(ada), [own]);
            }),
        );
      });
    });

    describe("a workspace drive's repositories", () => {
      it.effect("one workspace never reads or forgets another's", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];

          const home = { provider: "fixture-provider", namespace: "" };
          yield* recordWorkspaceDriveRepositories(acme, home, ["acme/relay"], new Date(1));
          yield* forgetWorkspaceDriveRepositories(globex, home, ["acme/relay"]);

          assert.deepEqual(yield* workspaceDriveRepositories(globex, home), []);
          assert.deepEqual(yield* workspaceDriveRepositories(acme, home), ["acme/relay"]);
        }),
      );
    });

    describe("the workspace environment store", () => {
      const AT = new Date("2026-11-06T12:00:00Z");

      const ring = Result.getOrThrow(
        parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
      );

      const newMember = (name: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const userId = `user-${randomUUID()}`;
          yield* db.insert(user).values({ id: userId, name, email: `${userId}@app.test` });

          return userId;
        });

      const OWNER = new Map<string, string>();

      const openOwnedWorkspace = Effect.gen(function* () {
        const userId = yield* newMember("Test User");
        const workspace = yield* openWorkspace(userId);
        OWNER.set(workspace, userId);

        return workspace;
      });

      const sealed = (organizationId: string, name: string, value: string) =>
        sealWorkspaceVariable(ring, { organizationId, name }, Redacted.make(value));

      const set = (
        organizationId: string,
        name: string,
        value: string,
        now: Date,
        secret?: boolean,
        by = OWNER.get(organizationId) ?? "",
      ) =>
        setWorkspaceVariables(
          organizationId,
          [{ name, sealed: sealed(organizationId, name, value) }],
          secret,
          by,
          now,
        );

      it.effect("one workspace neither reads nor removes another's variables", () =>
        Effect.gen(function* () {
          const mine = yield* openOwnedWorkspace;
          const theirs = yield* openOwnedWorkspace;
          yield* set(theirs, "SECRET", "theirs", AT);

          assert.deepEqual(yield* listWorkspaceVariables(mine), []);
          assert.deepEqual(yield* openWorkspaceEnvironment(ring, mine), {});
          assert.equal(yield* removeWorkspaceVariable(mine, "SECRET"), false);
          assert.deepEqual(yield* openWorkspaceEnvironment(ring, theirs), { SECRET: "theirs" });
        }),
      );

      it.effect(
        "a value sealed for another workspace or another name is left out, not opened",
        () =>
          Effect.gen(function* () {
            const mine = yield* openOwnedWorkspace;
            const theirs = yield* openOwnedWorkspace;

            const sealedFor = (organizationId: string, name: string) =>
              sealWorkspaceVariable(ring, { organizationId, name }, Redacted.make("moved"));

            const by = OWNER.get(mine) ?? "";
            yield* setWorkspaceVariables(
              mine,
              [
                { name: "FROM_THEIRS", sealed: sealedFor(theirs, "FROM_THEIRS") },
                { name: "RENAMED", sealed: sealedFor(mine, "ORIGINAL") },
              ],
              undefined,
              by,
              AT,
            );
            yield* set(mine, "KEPT", "kept", AT);

            assert.deepEqual(yield* openWorkspaceEnvironment(ring, mine), { KEPT: "kept" });
          }),
      );
    });

    describe("the workspace sandbox script store", () => {
      const AT = new Date("2026-11-08T12:00:00Z");

      const { SETUP } = REPOSITORY_SCRIPT_KIND;

      const openOwnedWorkspace = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

        return yield* openWorkspace(userId);
      });

      it.effect("one workspace neither reads nor removes another's scripts", () =>
        Effect.gen(function* () {
          const mine = yield* openOwnedWorkspace;
          const theirs = yield* openOwnedWorkspace;
          yield* setInstallScript(theirs, "theirs", AT);
          yield* setRepositorySetup(theirs, "acme/relay", SETUP, "theirs", AT);
          yield* setRunActions(theirs, "acme/relay", [{ label: "Dev", command: "theirs" }], AT);

          assert.equal(Option.isNone(yield* readInstallScript(mine)), true);
          assert.deepEqual(yield* listRepositorySetups(mine), []);
          assert.equal(Option.isNone(yield* readRepositorySetup(mine, "acme/relay", SETUP)), true);
          assert.equal(yield* removeInstallScript(mine), false);
          assert.equal(yield* removeRepositorySetup(mine, "acme/relay", SETUP), false);
          assert.deepEqual(yield* listRunActions(mine), []);
          assert.deepEqual(yield* readRunActions(mine, "acme/relay"), []);
          yield* setRunActions(mine, "acme/relay", [], AT);
          assert.equal(Option.isSome(yield* readInstallScript(theirs)), true);
          assert.equal((yield* listRepositorySetups(theirs)).length, 1);
          assert.equal((yield* readRunActions(theirs, "acme/relay")).length, 1);
        }),
      );
    });

    describe("the workspace sandbox script run store", () => {
      const AT = new Date("2026-11-08T12:00:00Z");

      const { INSTALL } = CLOUD_SETUP_SCRIPT;

      const openOwnedWorkspace = Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspace = yield* openWorkspace(userId);
        const agentId = yield* openAgentOnOwnTask(userId, workspace);

        return { userId, workspace, agentId };
      });

      it.effect("one workspace never reads another's runs", () =>
        Effect.gen(function* () {
          const mine = yield* openOwnedWorkspace;
          const theirs = yield* openOwnedWorkspace;
          yield* recordScriptRun({
            organizationId: theirs.workspace,
            agentId: theirs.agentId,
            script: INSTALL,
            repository: null,
            exitCode: 0,
            ranAt: AT,
          });

          assert.deepEqual(yield* listScriptRuns(mine.workspace, mine.userId), []);
        }),
      );

      it.effect("a member reads no run of an agent on a task they do not see", () =>
        Effect.gen(function* () {
          const starter = yield* openAccount;
          const teammate = yield* openAccount;
          const workspace = yield* openWorkspace(starter);
          yield* joinWorkspace(workspace, teammate);

          const task = yield* createTask(starter, {
            organizationId: workspace,
            name: "Billing",
            repository: "acme/relay",
            githubAccess: GITHUB_ACCESS.TOKEN,
          });

          const agentId = yield* openTaskAgent(starter, workspace, task.id);
          yield* recordScriptRun({
            organizationId: workspace,
            agentId,
            script: INSTALL,
            repository: null,
            exitCode: 0,
            ranAt: AT,
          });

          assert.deepEqual(
            [
              (yield* listScriptRuns(workspace, starter)).map((row) => row.agent.id),
              yield* listScriptRuns(workspace, teammate),
            ],
            [[agentId], []],
          );
        }),
      );
    });

    describe("a workspace's sandbox size", () => {
      const AT = new Date("2026-11-15T12:00:00Z");

      const openAccountWorkspace = Effect.gen(function* () {
        const db = yield* Database;
        const id = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

        return yield* openWorkspace(id);
      });

      it.effect(
        "reads the provider's default until set, then the size last set, and is its own workspace's alone",
        () =>
          Effect.gen(function* () {
            const acme = yield* openAccountWorkspace;
            const beta = yield* openAccountWorkspace;

            assert.equal(yield* readWorkspaceSandboxVcpus(acme, 2), 2);

            yield* setWorkspaceSandboxVcpus(acme, 8, AT);
            yield* setWorkspaceSandboxVcpus(acme, 4, AT);
            assert.equal(yield* readWorkspaceSandboxVcpus(acme, 2), 4);
            assert.equal(yield* readWorkspaceSandboxVcpus(beta, 8), 8);

            const vcpusOf = yield* workspaceSandboxVcpusOf([acme, beta], 2);
            assert.deepEqual([vcpusOf(acme), vcpusOf(beta)], [4, 2]);
          }),
      );
    });

    describe("a workspace's slug", () => {
      const slugOf = (organizationId: string) =>
        Effect.map(
          Database.use((db) =>
            db
              .select({ slug: organization.slug })
              .from(organization)
              .where(eq(organization.id, organizationId)),
          ),
          ([row]) => row?.slug,
        );

      it.effect(
        "the slug a workspace leaves stays its own: it names the workspace to its members alone, is refused to another workspace, and is taken back by itself",
        () =>
          Effect.gen(function* () {
            const [ada, bob] = [yield* openAccount, yield* openAccount];
            const acme = yield* openWorkspace(ada);
            const beta = yield* openWorkspace(bob);
            const first = yield* slugOf(acme);
            assert.ok(first !== undefined);

            yield* setWorkspaceSlug(acme, "acme");
            yield* setWorkspaceSlug(acme, "acme-labs");
            const listed = yield* listWorkspaces(ada);
            const outsiders = yield* listWorkspaces(bob);

            const named = {
              byOld: yield* workspaceIdOfSlug(ada, "ACME"),
              byCurrent: yield* workspaceIdOfSlug(ada, "acme-labs"),
              toOutsider: yield* workspaceIdOfSlug(bob, "acme"),
            };

            const takeOld = yield* Effect.flip(setWorkspaceSlug(beta, "ACME"));
            const takeCurrent = yield* Effect.flip(setWorkspaceSlug(beta, "acme-labs"));
            yield* setWorkspaceSlug(acme, "acme");

            assert.deepEqual(
              listed.map(({ slug, formerSlugs }) => ({ slug, formerSlugs })),
              [{ slug: "acme-labs", formerSlugs: ["acme", first].toSorted() }],
            );
            assert.deepEqual(
              outsiders.map(({ formerSlugs }) => formerSlugs),
              [undefined],
            );
            assert.deepEqual(named, {
              byOld: Option.some(acme),
              byCurrent: Option.some(acme),
              toOutsider: Option.none(),
            });
            assert.ok(takeOld instanceof WorkspaceSlugTaken);
            assert.ok(takeCurrent instanceof WorkspaceSlugTaken);
            assert.equal(yield* slugOf(beta), `workspace-${beta}`);
            assert.equal(yield* slugOf(acme), "acme");
            assert.equal(yield* formerSlugHeld("Acme-Labs"), true);
            assert.equal(yield* formerSlugHeld("acme"), false);
          }),
      );
    });

    describe("a workspace's token repositories", () => {
      it.effect(
        "members share them, the first adder stands whatever the case, a removal names its adder, and an outsider touches none",
        () =>
          Effect.gen(function* () {
            const [dean, charles, outsider] = [
              yield* openAccount,
              yield* openAccount,
              yield* openAccount,
            ];

            const workspace = yield* openWorkspace(dean);
            yield* joinWorkspace(workspace, charles);

            yield* addWorkspaceTokenRepositories(charles, workspace, ["acme/relay"], new Date(1));
            yield* addWorkspaceTokenRepositories(dean, workspace, ["Acme/Relay"], new Date(2));
            yield* addWorkspaceTokenRepositories(dean, workspace, ["acme/site"], new Date(3));
            yield* removeWorkspaceTokenRepositories(outsider, workspace, [
              { repository: "acme/site", addedByUserId: dean },
            ]);
            yield* removeWorkspaceTokenRepositories(dean, workspace, [
              { repository: "acme/relay", addedByUserId: dean },
            ]);

            assert.deepEqual(yield* listWorkspaceTokenRepositories(dean, workspace), [
              { repository: "acme/site", addedByUserId: dean, addedAt: 3 },
              { repository: "acme/relay", addedByUserId: charles, addedAt: 1 },
            ]);
            assert.deepEqual(yield* listWorkspaceTokenRepositories(outsider, workspace), []);
            assert.deepEqual(
              yield* workspaceTokenRepositoryAdder(dean, workspace, "acme/relay"),
              Option.some(charles),
            );
            assert.ok(
              Option.isNone(
                yield* workspaceTokenRepositoryAdder(outsider, workspace, "acme/relay"),
              ),
            );

            yield* removeWorkspaceTokenRepositories(charles, workspace, [
              { repository: "ACME/relay", addedByUserId: charles },
            ]);
            assert.deepEqual(
              (yield* listWorkspaceTokenRepositories(charles, workspace)).map(
                (row) => row.repository,
              ),
              ["acme/site"],
            );
          }),
      );

      it.effect(
        "a repository outlives the account that added it, listed to no one until another member adds it again",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const [ada, grace] = [yield* openAccount, yield* openAccount];
            const workspace = yield* openWorkspace(ada);
            yield* joinWorkspace(workspace, grace);
            yield* addWorkspaceTokenRepositories(grace, workspace, ["acme/relay"], new Date(1));

            yield* db.delete(user).where(eq(user.id, grace));

            const kept = yield* db
              .select({ addedBy: workspaceTokenRepository.addedByUserId })
              .from(workspaceTokenRepository)
              .where(eq(workspaceTokenRepository.organizationId, workspace));

            expect(kept).toEqual([{ addedBy: null }]);
            expect(yield* listWorkspaceTokenRepositories(ada, workspace)).toEqual([]);

            yield* addWorkspaceTokenRepositories(ada, workspace, ["acme/relay"], new Date(2));
            expect(yield* listWorkspaceTokenRepositories(ada, workspace)).toEqual([
              { repository: "acme/relay", addedByUserId: ada, addedAt: 2 },
            ]);
          }),
      );
    });

    describe("a workspace's invitations", () => {
      const NOW = new Date("2026-11-10T12:00:00Z");
      const LATER = new Date("2026-11-12T12:00:00Z");
      it.effect(
        "an invitation made stands pending until its expiry in its own workspace, and a cancel withdraws only its own workspace's pending one",
        () =>
          Effect.gen(function* () {
            const ada = yield* openAccount;
            const acme = yield* openWorkspace(ada);
            const beta = yield* openWorkspace(ada);

            const made = (organizationId: string, email: string) =>
              createWorkspaceInvitation({
                organizationId,
                email,
                role: WORKSPACE_ROLE.MEMBER,
                inviterId: ada,
                createdAt: NOW,
                expiresAt: LATER,
              });

            const grace = yield* made(acme, "grace@app.test");
            const alan = yield* made(acme, "alan@app.test");
            yield* made(beta, "linus@app.test");
            const pendingBefore = yield* pendingWorkspaceInvitations(acme, NOW);

            const canceled = {
              fromAnother: yield* cancelWorkspaceInvitation(beta, grace.id),
              own: yield* cancelWorkspaceInvitation(acme, grace.id),
              again: yield* cancelWorkspaceInvitation(acme, grace.id),
            };

            assert.deepEqual(grace, {
              id: grace.id,
              email: "grace@app.test",
              role: WORKSPACE_ROLE.MEMBER,
              status: "pending",
              expiresAt: LATER,
            });
            assert.deepEqual(
              pendingBefore.map((one) => one.id).toSorted(),
              [grace.id, alan.id].toSorted(),
            );
            assert.deepEqual(canceled, { fromAnother: false, own: true, again: false });
            assert.deepEqual(
              (yield* pendingWorkspaceInvitations(acme, NOW)).map((one) => one.id),
              [alan.id],
            );
            assert.deepEqual(yield* pendingWorkspaceInvitations(acme, LATER), []);
            assert.deepEqual(
              (yield* listWorkspaceInvitations(acme))
                .map(({ email, status }) => ({ email, status }))
                .toSorted((a, b) => a.email.localeCompare(b.email)),
              [
                { email: "alan@app.test", status: "pending" },
                { email: "grace@app.test", status: "canceled" },
              ],
            );
          }),
      );

      it.effect("an address is a member's only where its account is in the workspace named", () =>
        Effect.gen(function* () {
          const [ada, grace] = [yield* openAccount, yield* openAccount];
          const acme = yield* openWorkspace(ada);
          const beta = yield* openWorkspace(ada);
          yield* joinWorkspace(acme, grace);

          assert.equal(yield* isWorkspaceMemberAddress(acme, `${grace}@app.test`), true);
          assert.equal(yield* isWorkspaceMemberAddress(beta, `${grace}@app.test`), false);
          assert.equal(yield* isWorkspaceMemberAddress(acme, "nobody@app.test"), false);
        }),
      );
    });

    describe("the organization plugin's rows", () => {
      const membersOf = (organizationId: string) =>
        Database.use((db) =>
          db
            .select({ userId: member.userId, role: member.role })
            .from(member)
            .where(eq(member.organizationId, organizationId))
            .orderBy(member.userId),
        );

      const invite = (organizationId: string, inviterId: string) =>
        Effect.gen(function* () {
          const now = yield* DateTime.nowAsDate;
          yield* Database.use((db) =>
            db.insert(invitation).values({
              id: randomUUID(),
              organizationId,
              email: `${randomUUID()}@app.test`,
              role: WORKSPACE_ROLE.MEMBER,
              inviterId,
              expiresAt: now,
            }),
          );
        });

      const rowsOf = (organizationId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;

          const members = yield* db
            .select()
            .from(member)
            .where(eq(member.organizationId, organizationId));

          const invitations = yield* db
            .select()
            .from(invitation)
            .where(eq(invitation.organizationId, organizationId));

          return { members: members.length, invitations: invitations.length };
        });

      it.effect(
        "a member is removed from, or given a role in, the one workspace named, and a handover moves both roles",
        () =>
          Effect.gen(function* () {
            const [ada, grace] = [yield* openAccount, yield* openAccount];
            const acme = yield* openWorkspace(ada);
            const beta = yield* openWorkspace(ada);
            yield* joinWorkspace(acme, grace);
            yield* joinWorkspace(beta, grace);

            yield* setWorkspaceMemberRole(acme, grace, WORKSPACE_ROLE.ADMIN);
            yield* handOverWorkspace(acme, ada, grace);
            yield* removeWorkspaceMember(beta, grace);

            const byId = <A extends { userId: string }>(rows: readonly A[]) =>
              rows.toSorted((a, b) => a.userId.localeCompare(b.userId));

            assert.deepEqual(
              yield* membersOf(acme),
              byId([
                { userId: ada, role: WORKSPACE_ROLE.ADMIN },
                { userId: grace, role: WORKSPACE_ROLE.OWNER },
              ]),
            );
            assert.deepEqual(yield* membersOf(beta), [{ userId: ada, role: WORKSPACE_ROLE.OWNER }]);
          }),
      );

      it.effect(
        "a delete takes the workspace, its members, and its invitations, and leaves another workspace's",
        () =>
          Effect.gen(function* () {
            const [ada, grace] = [yield* openAccount, yield* openAccount];
            const acme = yield* openWorkspace(ada);
            yield* joinWorkspace(acme, grace);
            yield* invite(acme, ada);
            const kept = yield* openWorkspace(ada);
            yield* invite(kept, ada);

            yield* deleteWorkspaceRows(acme);

            const organizations = yield* Database.use((db) =>
              db
                .select({ id: organization.id })
                .from(organization)
                .where(eq(organization.id, acme)),
            );

            assert.deepEqual(organizations, []);
            assert.deepEqual(yield* rowsOf(acme), { members: 0, invitations: 0 });
            assert.deepEqual(yield* rowsOf(kept), { members: 1, invitations: 1 });
          }),
      );
    });

    describe("the Slack installation store", () => {
      const ring = Result.getOrThrow(
        parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
      );

      const openWorkspace = Effect.gen(function* () {
        const db = yield* Database;
        const id = randomUUID();
        yield* db.insert(organization).values({
          id,
          name: "Test Workspace",
          slug: `workspace-${id}`,
          createdAt: yield* DateTime.nowAsDate,
        });

        return id;
      });

      it.effect(
        "a workspace reads only its own installation and its own members' Slack ids, never one who left",
        () =>
          Effect.gen(function* () {
            const member = yield* openAccount;
            const ours = yield* openWorkspace;
            const theirs = yield* openWorkspace;
            yield* (yield* Database).insert(memberTable).values({
              id: randomUUID(),
              organizationId: ours,
              userId: member,
              createdAt: yield* DateTime.nowAsDate,
            });

            yield* linkSlackInstallation({
              organizationId: ours,
              teamId: "T0001",
              teamName: "Ours",
              userId: member,
            });
            yield* (yield* Database).insert(integrationConnection).values({
              id: randomUUID(),
              organizationId: ours,
              userId: member,
              provider: INTEGRATION_PROVIDER.SLACK,
              connectSubject: member,
              connectionName: INTEGRATION_PROVIDER.SLACK,
              status: INTEGRATION_ROW_STATUS.CONNECTED,
            });
            const elsewhere = yield* openAccount;
            yield* (yield* Database).insert(memberTable).values([
              {
                id: randomUUID(),
                organizationId: ours,
                userId: elsewhere,
                createdAt: yield* DateTime.nowAsDate,
              },
              {
                id: randomUUID(),
                organizationId: theirs,
                userId: elsewhere,
                createdAt: yield* DateTime.nowAsDate,
              },
            ]);
            yield* (yield* Database).insert(integrationConnection).values({
              id: randomUUID(),
              organizationId: theirs,
              userId: elsewhere,
              provider: INTEGRATION_PROVIDER.SLACK,
              connectSubject: elsewhere,
              connectionName: INTEGRATION_PROVIDER.SLACK,
              status: INTEGRATION_ROW_STATUS.CONNECTED,
            });
            const unresolved = yield* slackUnresolvedConnections(ours);
            const theirsUnresolved = yield* slackUnresolvedConnections(theirs);
            yield* recordSlackMemberLookup(ours, member, "U0001");

            assert.deepEqual(
              yield* workspaceSlackInstallation(ours),
              Option.some({ teamId: "T0001", teamName: "Ours" }),
            );
            assert.equal(Option.isNone(yield* workspaceSlackInstallation(theirs)), true);
            assert.deepEqual(unresolved, [{ userId: member, connectSubject: member }]);
            assert.deepEqual(theirsUnresolved, [{ userId: elsewhere, connectSubject: elsewhere }]);
            assert.deepEqual(yield* slackUnresolvedConnections(ours), []);
            assert.deepEqual(
              Option.map(yield* slackMemberLookup(ours, member), (found) => found.slackUserId),
              Option.some("U0001"),
            );
            assert.equal(Option.isNone(yield* slackMemberLookup(theirs, member)), true);
            assert.deepEqual(yield* slackMemberOf(ours, "T0001", "U0001"), Option.some(member));
            assert.equal(Option.isNone(yield* slackMemberOf(theirs, "T0001", "U0001")), true);
            assert.equal(Option.isNone(yield* slackMemberOf(ours, "T0002", "U0001")), true);
            const email = `${member}@APP.test`;
            assert.deepEqual(yield* slackMemberByEmail(ours, email), Option.some(member));
            assert.equal(Option.isNone(yield* slackMemberByEmail(theirs, email)), true);
            assert.equal(Option.isNone(yield* deleteSlackInstallation(theirs)), true);
            assert.equal(Option.isSome(yield* workspaceSlackInstallation(ours)), true);
            yield* leaveWorkspace(ours, member);
            assert.equal(
              Option.isNone(yield* slackMemberOf(ours, "T0001", "U0001")),
              true,
              "a member who left is no longer found by their kept Slack id",
            );
          }),
      );

      it.effect(
        "a workspace opens only its own bot token, which no other workspace's row opens",
        () =>
          Effect.gen(function* () {
            const member = yield* openAccount;
            const ours = yield* openWorkspace;
            const theirs = yield* openWorkspace;
            const db = yield* Database;

            for (const organizationId of [ours, theirs]) {
              yield* linkSlackInstallation({
                organizationId,
                teamId: "T0001",
                teamName: "T",
                userId: member,
              });
            }

            const bot = {
              teamId: "T0001",
              botUserId: "U0BOT",
              botId: "B0BOT",
              appId: "A0APP",
              scopes: ["chat:write", "users:read"],
              enterpriseId: null,
              isEnterpriseInstall: false,
            };

            const wrongTeam = yield* saveSlackBotToken(ring, {
              ...bot,
              organizationId: ours,
              teamId: "T0002",
              token: Redacted.make("xoxb-wrong-team"),
            });

            const saved = yield* saveSlackBotToken(ring, {
              ...bot,
              organizationId: ours,
              token: Redacted.make("xoxb-ours"),
            });

            const opened = yield* openSlackBot(ring, ours);
            const theirsBefore = yield* openSlackBot(ring, theirs);

            const [row] = yield* db
              .select()
              .from(slackInstallation)
              .where(eq(slackInstallation.organizationId, ours));

            yield* db
              .update(slackInstallation)
              .set({
                botKeyVersion: row?.botKeyVersion,
                botSealedDataKey: row?.botSealedDataKey,
                botSealedToken: row?.botSealedToken,
                botUserId: row?.botUserId,
                botScopes: row?.botScopes,
                botId: row?.botId,
                appId: row?.appId,
              })
              .where(eq(slackInstallation.organizationId, theirs));

            assert.equal(wrongTeam, false);
            assert.equal(saved, true);
            assert.equal(Option.isNone(theirsBefore), true);
            assert.deepEqual(
              Option.map(opened, (open) => ({ ...open, token: Redacted.value(open.token) })),
              Option.some({ ...bot, token: "xoxb-ours" }),
            );
            assert.equal(Option.isNone(yield* openSlackBot(ring, theirs)), true);
          }),
      );
    });

    describe("the integration installation store", () => {
      const SENTRY = TRIGGER_PROVIDER.SENTRY;

      const openWorkspace = Effect.gen(function* () {
        const db = yield* Database;
        const id = randomUUID();
        yield* db.insert(organization).values({
          id,
          name: "Test Workspace",
          slug: `workspace-${id}`,
          createdAt: yield* DateTime.nowAsDate,
        });

        return id;
      });

      it.effect(
        "an installation stands for the workspace that linked it, and another workspace neither takes it nor lists it",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const stranger = yield* openAccount;
            const ours = yield* openWorkspace;
            const theirs = yield* openWorkspace;
            const externalId = randomUUID();

            const linked = yield* linkIntegrationInstallation({
              provider: SENTRY,
              externalId,
              organizationId: ours,
              userId: owner,
            });

            const taken = yield* linkIntegrationInstallation({
              provider: SENTRY,
              externalId,
              organizationId: theirs,
              userId: stranger,
            });

            const relinked = yield* linkIntegrationInstallation({
              provider: SENTRY,
              externalId,
              organizationId: ours,
              userId: owner,
            });

            assert.equal(linked, INSTALLATION_LINK.LINKED);
            assert.equal(taken, INSTALLATION_LINK.ALREADY_CONNECTED);
            assert.equal(relinked, INSTALLATION_LINK.LINKED);
            assert.deepEqual(
              yield* activeInstallationWorkspace(SENTRY, externalId),
              Option.some(ours),
            );
            assert.deepEqual(
              (yield* workspaceIntegrationInstallations(ours)).map((row) => [
                row.externalId,
                row.status,
                row.linkedByUserId,
              ]),
              [[externalId, INTEGRATION_INSTALLATION_STATUS.ACTIVE, owner]],
            );
            assert.deepEqual(yield* workspaceIntegrationInstallations(theirs), []);
          }),
      );

      it.effect(
        "a workspace's disconnect ends only an installation linked to it, and leaves another workspace's standing",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const ours = yield* openWorkspace;
            const theirs = yield* openWorkspace;
            const externalId = randomUUID();
            yield* linkIntegrationInstallation({
              provider: SENTRY,
              externalId,
              organizationId: theirs,
              userId: owner,
            });

            const fromOurs = yield* markIntegrationInstallationDeleted(SENTRY, externalId, ours);
            const standing = yield* activeInstallationWorkspace(SENTRY, externalId);

            const fromTheirs = yield* markIntegrationInstallationDeleted(
              SENTRY,
              externalId,
              theirs,
            );

            assert.ok(Option.isNone(fromOurs));
            assert.deepEqual(standing, Option.some(theirs));
            assert.ok(Option.isSome(fromTheirs));
            assert.ok(Option.isNone(yield* activeInstallationWorkspace(SENTRY, externalId)));
          }),
      );
    });

    describe("the installed skill store", () => {
      const PERSONAL: InstalledSkillOwner = { scope: INSTALLED_SKILL_SCOPE.PERSONAL };

      const inWorkspace = (organizationId: string): InstalledSkillOwner => ({
        scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
        organizationId,
      });

      const text = (value: string) => new TextEncoder().encode(value);

      const skillFile = (name: string): InstalledSkillFile => ({
        path: "SKILL.md",
        bytes: text(`---\nname: ${name}\ndescription: Does ${name}.\n---\n# ${name}\n`),
      });

      const skill = (
        owner: InstalledSkillOwner,
        name: string,
        files: readonly InstalledSkillFile[] = [skillFile(name)],
      ): NewInstalledSkill => ({
        owner,
        name,
        description: `Does ${name}.`,
        userInvocable: true,
        source: { type: INSTALLED_SKILL_SOURCE.TEXT },
        files,
      });

      const installed = (userId: string, made: NewInstalledSkill) =>
        Effect.map(installSkill(userId, made), (row) => Option.getOrThrow(row).id);

      const namesSeen = (userId: string, organizationId: string) =>
        Effect.map(listInstalledSkills(userId, organizationId), (rows) =>
          rows.map((row) => `${row.scope}:${row.name}`),
        );

      const removed = (userId: string, id: string) =>
        Effect.map(removeInstalledSkill(userId, id), Option.isSome);

      const readable = (userId: string, id: string) =>
        Effect.map(readInstalledSkill(userId, id), Option.isSome);

      it.effect(
        "a personal skill is its installer's alone, in every workspace they are in, and no teammate reads or removes it",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const first = yield* openWorkspace(owner);
            const second = yield* openWorkspace(owner);
            yield* joinWorkspace(first, teammate, WORKSPACE_ROLE.ADMIN);
            const id = yield* installed(owner, skill(PERSONAL, "my-pr-style"));

            assert.deepEqual(yield* namesSeen(owner, first), ["personal:my-pr-style"]);
            assert.deepEqual(yield* namesSeen(owner, second), ["personal:my-pr-style"]);
            assert.deepEqual(yield* namesSeen(teammate, first), []);
            assert.equal(yield* readable(teammate, id), false);
            assert.equal(yield* removed(teammate, id), false);
            assert.equal(yield* readable(owner, id), true);

            assert.equal(yield* removed(owner, id), true);
            assert.equal(yield* readable(owner, id), false);
          }),
      );

      it.effect(
        "a workspace skill is installed and read by every current member, and removed by its installer, owners, and admins alone",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const admin = yield* openAccount;
            const installer = yield* openAccount;
            const teammate = yield* openAccount;
            const outsider = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, admin, WORKSPACE_ROLE.ADMIN);
            yield* joinWorkspace(workspace, installer, WORKSPACE_ROLE.MEMBER);
            yield* joinWorkspace(workspace, teammate, WORKSPACE_ROLE.MEMBER);

            assert.deepEqual(
              yield* installSkill(outsider, skill(inWorkspace(workspace), "release-notes")),
              Option.none(),
              "an outsider installs none",
            );
            const id = yield* installed(installer, skill(inWorkspace(workspace), "release-notes"));
            const byAdmin = yield* installed(admin, skill(inWorkspace(workspace), "sentry-triage"));

            for (const account of [owner, admin, installer, teammate]) {
              assert.deepEqual(yield* namesSeen(account, workspace), [
                "workspace:release-notes",
                "workspace:sentry-triage",
              ]);
              assert.equal(yield* readable(account, id), true);
            }

            assert.deepEqual(yield* namesSeen(outsider, workspace), []);
            assert.equal(yield* readable(outsider, id), false);

            assert.equal(yield* removed(teammate, id), false);
            assert.equal(yield* removed(outsider, id), false);
            assert.equal(
              yield* removed(installer, byAdmin),
              false,
              "a member removes no skill another installed",
            );
            assert.equal(yield* removed(owner, byAdmin), true);
            assert.equal(yield* removed(installer, id), true);
            assert.deepEqual(yield* namesSeen(teammate, workspace), []);
          }),
      );
    });

    describe("the pull request chapters store", () => {
      const AT = Date.UTC(2026, 9, 19, 12);
      const at = (minutes: number) => new Date(AT + minutes * 60_000);

      const REPOSITORY = "acme/widgets";
      const NUMBER = 42;
      const BASE = "b".repeat(40);
      const HEAD = "1".repeat(40);
      const MODEL = "test-model";
      const CHAPTERS = { chapters: [{ title: "Synthetic chapter" }] };

      const openPullRequest = Effect.gen(function* () {
        const requestedBy = yield* openAccount;
        const organizationId = yield* openWorkspace(requestedBy);

        const generate = (now: Date, headSha: string = HEAD): ChapterGenerationRequest => ({
          organizationId,
          repository: REPOSITORY,
          pullRequestNumber: NUMBER,
          baseSha: BASE,
          headSha,
          requestedBy,
          now,
        });

        return { organizationId, requestedBy, generate };
      });

      const claimedOf = (answer: ChapterClaimAnswer): ChapterClaim => {
        assert.equal(answer.outcome, CHAPTER_CLAIM_OUTCOME.CLAIMED);
        assert.ok(answer.outcome === CHAPTER_CLAIM_OUTCOME.CLAIMED);

        return answer.claim;
      };

      const latestOf = (organizationId: string) =>
        Effect.map(
          latestPullRequestChapters(organizationId, REPOSITORY, NUMBER),
          Option.getOrThrow,
        );

      it.effect("a workspace reads none of another's chapters, and its claim is its own", () =>
        Effect.gen(function* () {
          const one = yield* openPullRequest;
          const other = yield* openPullRequest;
          const claim = claimedOf(yield* claimChapterGeneration(one.generate(at(0))));
          yield* finishChapterGeneration(claim, { model: MODEL, chapters: CHAPTERS, now: at(1) });

          const read = yield* latestPullRequestChapters(other.organizationId, REPOSITORY, NUMBER);
          const ownClaim = yield* claimChapterGeneration(other.generate(at(1)));
          const kept = yield* latestOf(one.organizationId);

          assert.ok(Option.isNone(read), "another workspace's chapters read as none");
          assert.equal(ownClaim.outcome, CHAPTER_CLAIM_OUTCOME.CLAIMED);
          assert.notEqual(
            claimedOf(ownClaim).id,
            claim.id,
            "each workspace keeps a row of its own",
          );
          assert.deepEqual(
            [kept.status, kept.chapters],
            [PULL_REQUEST_CHAPTERS_STATUS.READY, CHAPTERS],
          );
        }),
      );
    });

    describe("a member's Chief of Staff", () => {
      const CHOICE = {
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
      } as const;

      const ownedAgents = (userId: string) =>
        Effect.flatMap(Database, (db) =>
          db
            .select({
              id: agentTable.id,
              organizationId: agentTable.organizationId,
              kind: agentTable.kind,
              taskId: agentTable.taskId,
              managerRole: agentTable.managerRole,
              servesUserId: agentTable.servesUserId,
              title: agentTable.title,
              conversationId: agentTable.conversationId,
              face: agentTable.face,
            })
            .from(agentTable)
            .where(eq(agentTable.userId, userId)),
        );

      it.effect("is made wearing a man office worker on blue", () =>
        Effect.gen(function* () {
          const ada = yield* openAccount;
          const workspaceId = yield* openWorkspace(ada);

          yield* ensureChiefOfStaff({ userId: ada, workspaceId }, CHOICE);

          const [chief] = yield* ownedAgents(ada);
          assert.deepEqual(chief?.face, { character: "ghost", color: "blue", emoji: "👨‍💼" });
        }),
      );

      it.effect("is read by the member it serves alone, one for each of their workspaces", () =>
        Effect.gen(function* () {
          const ada = yield* openAccount;
          const bob = yield* openAccount;
          const shared = yield* openWorkspace(ada);
          const own = yield* openWorkspace(ada);
          yield* joinWorkspace(shared, bob, WORKSPACE_ROLE.MEMBER);

          const adaShared = Option.getOrThrow(
            yield* ensureChiefOfStaff({ userId: ada, workspaceId: shared }, CHOICE),
          );

          const adaOwn = Option.getOrThrow(
            yield* ensureChiefOfStaff({ userId: ada, workspaceId: own }, CHOICE),
          );

          const bobShared = Option.getOrThrow(
            yield* ensureChiefOfStaff({ userId: bob, workspaceId: shared }, CHOICE),
          );

          assert.deepEqual(
            yield* chiefsOfStaffServing(ada),
            new Map([
              [shared, adaShared],
              [own, adaOwn],
            ]),
          );
          assert.deepEqual(yield* chiefsOfStaffServing(bob), new Map([[shared, bobShared]]));
        }),
      );

      it.effect("is made for no account that is not a member of the workspace", () =>
        Effect.gen(function* () {
          const ada = yield* openAccount;
          const stranger = yield* openAccount;
          const workspaceId = yield* openWorkspace(ada);

          const made = yield* ensureChiefOfStaff({ userId: stranger, workspaceId }, CHOICE);

          assert.ok(Option.isNone(made));
          assert.deepEqual(yield* ownedAgents(stranger), []);
        }),
      );
    });

    describe("the automation store", () => {
      const openWorkspace = (userId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const organizationId = randomUUID();
          const now = yield* DateTime.nowAsDate;
          yield* db.insert(organization).values({
            id: organizationId,
            name: "Test Workspace",
            slug: `workspace-${organizationId}`,
            createdAt: now,
          });
          yield* db
            .insert(member)
            .values({ id: randomUUID(), organizationId, userId, role: "owner", createdAt: now });

          return organizationId;
        });

      const nightly = (organizationId: string): NewAutomation => ({
        organizationId,
        repositories: ["acme/api"],
        name: "Nightly flaky-test sweep",
        trigger: {
          kind: AUTOMATION_TRIGGER.SCHEDULE,
          cron: "0 2 * * *",
          timezone: "Europe/London",
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Find and fix one flaky test." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: new Date("2026-10-15T01:00:00Z"),
        webhookSecretHash: null,
      });

      describe("the automation store", () => {
        it.effect(
          "an automation is made only on a workspace the account is a member of, and read, changed, and deleted by its own account alone",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const other = yield* openAccount;
              const workspaceId = yield* openWorkspace(owner);

              assert.deepEqual(
                yield* createAutomation(other, nightly(workspaceId)),
                Option.none(),
                "an account outside the workspace makes nothing on it",
              );
              const made = Option.getOrThrow(yield* createAutomation(owner, nightly(workspaceId)));
              assert.equal(made.enabled, true);
              assert.deepEqual(made.trigger, nightly(workspaceId).trigger);

              assert.deepEqual(
                (yield* listAutomations(owner)).map((each) => each.id),
                [made.id],
              );
              assert.deepEqual(yield* listAutomations(other), []);
              assert.deepEqual(yield* readAutomation(other, made.id), Option.none());
              assert.deepEqual(
                yield* updateAutomation(other, made.id, { enabled: false }),
                Option.none(),
              );
              assert.equal(yield* deleteAutomation(other, made.id), false);

              const paused = Option.getOrThrow(
                yield* updateAutomation(owner, made.id, {
                  enabled: false,
                  trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
                }),
              );

              assert.equal(paused.enabled, false);
              assert.equal(
                paused.nextRunAt,
                null,
                "a trigger that is no schedule keeps no due instant",
              );
              assert.deepEqual(paused.trigger, { kind: AUTOMATION_TRIGGER.WEBHOOK });
              assert.equal(paused.name, made.name, "a field the change leaves out stands");

              assert.equal(yield* deleteAutomation(owner, made.id), true);
              assert.deepEqual(yield* readAutomation(owner, made.id), Option.none());
            }),
        );

        it.effect(
          "a change of an automation's target replaces its kind and agent together, and any other change keeps both",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const workspaceId = yield* openWorkspace(owner);
              const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
              const made = Option.getOrThrow(yield* createAutomation(owner, nightly(workspaceId)));

              const changed = (changes: AutomationChanges) =>
                Effect.map(
                  updateAutomation(owner, made.id, changes),
                  Option.map(({ targetKind, targetAgentId }) => ({ targetKind, targetAgentId })),
                );

              const onAgent = { targetKind: AUTOMATION_TARGET.SAME_AGENT, targetAgentId: agentId };

              expect(
                yield* changed({ target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId } }),
              ).toEqual(Option.some(onAgent));
              expect(yield* changed({ name: "Renamed" })).toEqual(Option.some(onAgent));
              expect(yield* changed({ target: { kind: AUTOMATION_TARGET.NEW_AGENT } })).toEqual(
                Option.some({ targetKind: AUTOMATION_TARGET.NEW_AGENT, targetAgentId: null }),
              );
            }),
        );

        it.effect(
          "an account that leaves the workspace no longer reads, changes, or deletes its automations there, nor their runs",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;

              const made = Option.getOrThrow(
                yield* createAutomation(owner, nightly(yield* openWorkspace(owner))),
              );

              const recorded = Option.getOrThrow(
                yield* recordAutomationRun(made, {
                  dedupeKey: "manual-1",
                  firing: { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 16 },
                  payload: '{"event":"test"}',
                  firedAt: new Date(),
                }),
              );

              const outsider = yield* openAccount;

              assert.deepEqual(
                yield* automationRunPayload(owner, made.id, recorded.id),
                Option.some('{"event":"test"}'),
              );
              assert.deepEqual(
                yield* automationRunPayload(outsider, made.id, recorded.id),
                Option.none(),
              );
              yield* Database.use((db) => db.delete(member).where(eq(member.userId, owner)));

              assert.deepEqual(yield* listAutomations(owner), []);
              assert.deepEqual(yield* readAutomation(owner, made.id), Option.none());
              assert.deepEqual(
                yield* updateAutomation(owner, made.id, { enabled: false }),
                Option.none(),
              );
              assert.equal(yield* deleteAutomation(owner, made.id), false);
              assert.deepEqual(yield* listAutomationRuns(owner, made.id), []);
              assert.deepEqual(
                yield* automationRunPayload(owner, made.id, recorded.id),
                Option.none(),
              );
            }),
        );

        it.effect(
          "a Sentry delivery to one workspace finds that workspace's enabled automations on its event alone, never another's, and none of a departed creator",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const other = yield* openAccount;
              const ours = yield* openWorkspace(owner);
              const theirs = yield* openWorkspace(other);

              const alert = {
                kind: AUTOMATION_TRIGGER.INTEGRATION,
                provider: TRIGGER_PROVIDER.SENTRY,
                event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
                filters: { environment: ["production"] },
              } as const;

              const onWorkspace = (organizationId: string): NewAutomation => ({
                ...nightly(""),
                organizationId,
                repositories: ["acme/api"],
                trigger: alert,
                nextRunAt: null,
              });

              const listening = Option.getOrThrow(
                yield* createAutomation(owner, onWorkspace(ours)),
              );

              yield* createAutomation(owner, {
                ...onWorkspace(ours),
                trigger: { ...alert, event: SENTRY_TRIGGER_EVENT.ISSUE_CREATED },
              });
              const paused = Option.getOrThrow(yield* createAutomation(owner, onWorkspace(ours)));
              yield* updateAutomation(owner, paused.id, { enabled: false });

              const elsewhere = Option.getOrThrow(
                yield* createAutomation(other, onWorkspace(theirs)),
              );

              const found = yield* integrationAutomationsOn(
                ours,
                TRIGGER_PROVIDER.SENTRY,
                SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
              );

              const foundThere = yield* integrationAutomationsOn(
                theirs,
                TRIGGER_PROVIDER.SENTRY,
                SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
              );

              const db = yield* Database;
              yield* db.delete(member).where(eq(member.userId, owner));

              const departed = yield* integrationAutomationsOn(
                ours,
                TRIGGER_PROVIDER.SENTRY,
                SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
              );

              assert.deepEqual(
                found.map((each) => [each.id, each.trigger]),
                [[listening.id, alert]],
              );
              assert.deepEqual(
                foundThere.map((each) => each.id),
                [elsewhere.id],
              );
              assert.deepEqual(departed, []);
            }),
        );

        it.effect(
          "a GitHub event still finds the automations listening beside one whose stored trigger holds a value this build does not know",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const other = yield* openAccount;
              const repository = `acme/${randomUUID()}`;

              const onPullRequest = (organizationId: string): NewAutomation => ({
                ...nightly(organizationId),
                repositories: [repository],
                trigger: {
                  kind: AUTOMATION_TRIGGER.GITHUB,
                  event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
                },
                nextRunAt: null,
              });

              const unknown = Option.getOrThrow(
                yield* createAutomation(owner, onPullRequest(yield* openWorkspace(owner))),
              );

              const known = Option.getOrThrow(
                yield* createAutomation(other, onPullRequest(yield* openWorkspace(other))),
              );

              yield* Database.use((db) =>
                db
                  .update(automation)
                  .set({ trigger: sql`${automation.trigger} || '{"senders":["later-sender"]}'` })
                  .where(eq(automation.id, unknown.id)),
              );

              const logged: string[] = [];

              const found = yield* githubAutomationsOn(
                repository,
                GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
              ).pipe(
                Effect.provide(
                  Logger.layer([
                    Logger.make(({ message }) => logged.push(JSON.stringify(message))),
                  ]),
                ),
              );

              expect(found.map((each) => each.id)).toEqual([known.id]);
              expect(logged).toHaveLength(1);
              expect(logged[0]).toContain(unknown.id);
              expect(logged[0]).toContain("trigger.senders");
              expect(logged[0]).not.toContain("later-sender");
            }),
        );
      });
      describe("the automation store's failed runs", () => {
        it.effect(
          "an owner or an admin takes over an automation whose creator left, which becomes theirs and stays off; nobody takes one whose creator is still here, and a member takes none",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const creator = yield* openAccount;
              const teammate = yield* openAccount;
              const workspaceId = yield* openWorkspace(owner);
              yield* joinWorkspace(workspaceId, creator);
              yield* joinWorkspace(workspaceId, teammate);

              const made = Option.getOrThrow(
                yield* createAutomation(creator, nightly(workspaceId)),
              );

              const whileHere = yield* takeOverAutomationCommitted(owner, made.id);
              yield* leaveWorkspace(workspaceId, creator);
              const byMember = yield* takeOverAutomationCommitted(teammate, made.id);
              const byOwner = yield* takeOverAutomationCommitted(owner, made.id);

              assert.equal(Option.isNone(whileHere), true);
              assert.equal(Option.isNone(byMember), true);
              assert.deepEqual(
                Option.map(byOwner, ({ automation }) => ({
                  userId: automation.userId,
                  enabled: automation.enabled,
                })),
                Option.some({ userId: owner, enabled: false }),
              );
            }),
        );

        it.effect(
          "creating, updating, and taking over an automation return the row written by the statement without re-reading outside it",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const creator = yield* openAccount;
              const workspaceId = yield* openWorkspace(owner);
              yield* joinWorkspace(workspaceId, creator);

              const sql = yield* SqlClient.SqlClient;
              const suffix = randomUUID().replaceAll("-", "");
              const fnName = `mutate_automation_after_write_${suffix}`;
              const triggerName = `trg_${fnName}`;

              yield* Effect.ensuring(
                Effect.gen(function* () {
                  yield* sql.unsafe(`
                    create function ${fnName}() returns trigger as $$
                    begin
                      if new.organization_id = '${workspaceId}' then
                        if new.user_id = '${owner}' and new.name <> 'mutated-on-takeover' then
                          update automation set name = 'mutated-on-takeover' where id = new.id;
                        elsif new.user_id <> '${owner}' and new.name <> 'mutated-after-write' then
                          update automation set name = 'mutated-after-write' where id = new.id;
                        end if;
                      end if;
                      return new;
                    end;
                    $$ language plpgsql
                  `);
                  yield* sql.unsafe(`
                    create trigger ${triggerName}
                    after insert or update on automation
                    for each row execute function ${fnName}()
                  `);

                  const created = Option.getOrThrow(
                    yield* createAutomationCommitted(creator, {
                      ...nightly(workspaceId),
                      name: "Created name",
                    }),
                  );

                  expect(created.automation.name).toBe("Created name");
                  expect(created.txid).toMatch(/^\d+$/u);

                  const updated = Option.getOrThrow(
                    yield* updateAutomationCommitted(creator, created.automation.id, {
                      name: "Updated name",
                    }),
                  );

                  expect(updated.automation.name).toBe("Updated name");
                  expect(updated.txid).toMatch(/^\d+$/u);

                  yield* leaveWorkspace(workspaceId, creator);

                  const taken = Option.getOrThrow(
                    yield* takeOverAutomationCommitted(owner, created.automation.id),
                  );

                  expect(taken.automation.userId).toBe(owner);
                  expect(taken.automation.enabled).toBe(false);
                  expect(taken.automation.name).toBe("mutated-after-write");
                  expect(taken.txid).toMatch(/^\d+$/u);
                }),
                sql
                  .unsafe(`drop trigger if exists ${triggerName} on automation`)
                  .pipe(
                    Effect.andThen(sql.unsafe(`drop function if exists ${fnName}()`)),
                    Effect.ignore,
                  ),
              );
            }),
        );
      });
    });

    describe("the GitHub mention store", () => {
      const openLinkedAccount = (githubUserId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = `user-${randomUUID()}`;
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
          yield* db.insert(account).values({
            id: randomUUID(),
            accountId: githubUserId,
            providerId: "github",
            userId: id,
            updatedAt: new Date(),
          });

          return id;
        });

      const installationOf = (seed: number) => ({
        installationId: seed,
        accountId: seed + 1,
        accountLogin: `acme-${seed}`,
      });

      it.effect(
        "a mention is read in the installation's own workspace, as its own member alone",
        () =>
          Effect.gen(function* () {
            const writer = yield* openLinkedAccount("9001");
            const outsider = yield* openLinkedAccount("9002");
            const ours = yield* openInstallationWorkspace(writer, installationOf(71_001));
            const theirs = yield* openInstallationWorkspace(outsider, installationOf(71_011));

            assert.deepEqual(yield* githubMentionWorkspace(71_001), Option.some(ours));
            assert.deepEqual(yield* githubMentionMember(ours, "9001"), Option.some(writer));
            assert.deepEqual(yield* githubMentionMember(ours, "9002"), Option.none());
            yield* joinWorkspace(theirs, writer);
            assert.deepEqual(yield* githubMentionMember(theirs, "9001"), Option.some(writer));
          }),
      );
    });
  },
);
