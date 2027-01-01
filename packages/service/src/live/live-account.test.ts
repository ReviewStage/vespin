import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { addSound } from "@repo/database/models/account-sounds";
import { writeMemberPreferences } from "@repo/database/models/account-store";
import {
  changeMachine,
  registerDevice,
  removeMachine,
  saveCommandDeviceSettings,
} from "@repo/database/models/device-store";
import {
  approveHostPairing,
  openHostPairing,
  pollHostPairing,
} from "@repo/database/models/host-pairing-store";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import {
  type InstalledSkillOwner,
  installSkill,
} from "@repo/database/models/installed-skill-store";
import { queueMachineCommand } from "@repo/database/models/machine-command-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { markTargetRead } from "@repo/database/models/read-state";
import { keepRunsOnPick } from "@repo/database/models/runs-on-pick";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { jsonMerged } from "@repo/database/preferences-json";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { inboxItem } from "@repo/database/schemas/inbox";
import { task } from "@repo/database/schemas/task";
import {
  acceptInvitation,
  asMember,
  DEVICE_LAYOUT,
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import {
  ACCOUNT_PREFERENCES_READ,
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { CLIENT_HEADER, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { HOSTS_READ, hostsOfLiveRows } from "@repo/features/host-live";
import { HOST_PAIRING_POLL_STATUS } from "@repo/features/host-wire";
import { INBOX_ITEMS_READ, INBOX_THREAD_READ } from "@repo/features/inbox-live";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  INSTALLED_SKILLS_READ,
  installedSkillSummaryOf,
} from "@repo/features/installed-skill-live";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { INTEGRATION_STATUSES_READ, integrationLiveRowsOf } from "@repo/features/integration-live";
import { INTEGRATION_PROVIDER, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { orderedLiveParts, orderedLiveRows } from "@repo/features/live-read";
import { INBOX_RECENT, INBOX_THREADS, LIVE_POLL_URL } from "@repo/features/live-wire";
import {
  MACHINE_COMMANDS_READ,
  machineCommandsOfLiveRows,
} from "@repo/features/machine-command-live";
import { MACHINE_COMMAND_KIND, MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MACHINES_READ } from "@repo/features/machine-live";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { SOUND_CLIP_SLOT, SOUND_CLIP_TYPE } from "@repo/features/sound-clip-wire";
import { WORKSPACES_READ, workspacesOf } from "@repo/features/workspace-live";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { eq, inArray, sql } from "drizzle-orm";
import { Clock, Duration, Effect, Fiber, Option, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  markInboxItemRead,
  postInboxMessage,
  postInboxThread,
  withdrawInboxMessage,
} from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { firstIntegrationAccount, openIntegrationOwner } from "../testing/integration-connect.js";
import {
  ask,
  askHeld,
  askTask,
  clientKeysOf,
  idsOf,
  openItem,
  openUser,
  textsOf,
} from "../testing/live-asks.js";

const clipOf = (mark: number) => ({
  contentType: SOUND_CLIP_TYPE.WAV,
  bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, mark]),
});

it.layer(getTestDB())("the account's live reads", (it) => {
  it.effect("a request without a bearer is refused, and one by another method is not taken", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* ask({}), {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      });
      assert.deepEqual(yield* ask({ bearer: "user-dana", method: "POST" }), {
        status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
      });
    }),
  );

  it.effect(
    "the commands no Mac has claimed are answered polled for the bearer's own account, of the kinds the read names that this service queues, and a read naming another account is signed out",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dana = yield* openUser;

        const shell = {
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.SHELL,
          command: "git branch --show-current",
          timeoutSeconds: 60,
        };

        yield* queueMachineCommand(dana, shell);
        const queuedAt = new Date(yield* Clock.currentTimeMillis).toISOString();
        yield* db.execute(
          sql`INSERT INTO machine_command (id, user_id, kind, timeout_seconds, queued_at)
              VALUES (${randomUUID()}, ${dana}, 'browser', 30, ${queuedAt})`,
        );

        const answered = yield* ask({
          bearer: dana,
          path: "/api/live/mac-commands?kinds=shell,browser",
        });

        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(MACHINE_COMMANDS_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          machineCommandsOfLiveRows(
            Schema.decodeUnknownSync(MACHINE_COMMANDS_READ.rows)({
              commands: answer.queries.commands.rows,
            }),
          ),
          [shell],
          "a kind this service no longer queues is passed over",
        );
        assert.deepEqual(
          yield* ask({ bearer: dana, forUser: "user-eli", path: "/api/live/mac-commands" }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
      }),
  );

  it.effect(
    "the account's preferences are answered polled for the bearer's own account and carry none of another account's row",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danaHome = yield* openWorkspace(dana);
        yield* TestClock.adjust("1 second");
        const danaOther = yield* openWorkspace(dana);
        yield* writeMemberPreferences(yield* memberDb(dana), danaHome, {
          agent: { model: "openai/gpt-6.1-sol", effort: "medium" },
          chaptersModel: CHAPTERS_MODEL.SONNET,
        });
        yield* writeMemberPreferences(yield* memberDb(dana), danaOther, {
          agent: { model: "anthropic/claude-opus-5.5", effort: "low" },
        });
        yield* writeMemberPreferences(yield* memberDb(eli), yield* openWorkspace(eli), {
          agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
          chaptersModel: CHAPTERS_MODEL.OPUS,
        });

        const danaSound = yield* addSound(
          yield* memberDb(dana),
          "Glass",
          clipOf(1),
          SOUND_CLIP_SLOT.ASK,
        );

        yield* addSound(yield* memberDb(eli), "Knock", clipOf(2), SOUND_CLIP_SLOT.FINISH);
        yield* keepRunsOnPick(dana, { machine: AGENT_MACHINE.VERCEL });
        yield* keepRunsOnPick(eli, { machine: AGENT_MACHINE.DEVICE, deviceId: randomUUID() });

        const answered = yield* ask({ bearer: dana, path: "/api/live/account-preferences" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(answered.body);

        const {
          preferences: rows,
          sounds,
          soundChoices,
        } = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.rows)({
          preferences: answer.queries.preferences.rows,
          sounds: answer.queries.sounds.rows,
          soundChoices: answer.queries.soundChoices.rows,
        });

        assert.equal(rows.length, 1, "one row, the account's own");
        assert.equal(
          rows[0]?.chaptersModel,
          CHAPTERS_MODEL.SONNET,
          "released clients still read it",
        );
        assert.deepEqual(
          accountPreferencesOfLiveRows(rows, accountSoundsOfLiveRows(sounds, soundChoices)),
          {
            agent: { model: "openai/gpt-6.1-sol", effort: "medium" },
            sounds: {
              list: [danaSound],
              choices: { [SOUND_CLIP_SLOT.FINISH]: undefined, [SOUND_CLIP_SLOT.ASK]: danaSound.id },
            },
            runsOn: { machine: AGENT_MACHINE.VERCEL },
          },
          "dana's own row, clip, and last Runs on pick alone",
        );

        const inOther = yield* ask({
          bearer: dana,
          path: `/api/live/account-preferences?workspaceId=${danaOther}`,
        });

        const otherAnswer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(inOther.body);

        const { preferences: otherRows } = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.rows)({
          preferences: otherAnswer.queries.preferences.rows,
          sounds: [],
          soundChoices: [],
        });

        assert.deepEqual(
          accountPreferencesOfLiveRows(otherRows, accountSoundsOfLiveRows([], [])).agent,
          { model: "anthropic/claude-opus-5.5", effort: "low" },
          "dana's default in the workspace the read names",
        );
      }),
  );

  it.effect(
    "a write to a setting the desktop keeps apart from this read still moves the account's preferences answer",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* writeMemberPreferences(yield* memberDb(dana), workspaceId, {
          agentPermissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
        });

        const digest = () =>
          Effect.map(ask({ bearer: dana, path: "/api/live/account-preferences" }), (answered) => {
            const answer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(answered.body);

            return answer.queries.preferences.digest;
          });

        const before = yield* digest();
        yield* writeMemberPreferences(yield* memberDb(dana), workspaceId, {
          agentPermissionMode: AGENT_PERMISSION_MODE.AUTO,
        });

        const after = yield* digest();
        assert.notEqual(after, before);

        const keptElsewhere = { viewChoices: { account: {} }, allowedCommands: [] };
        yield* Database.use((db) =>
          db
            .update(user)
            .set({ preferences: jsonMerged(user.preferences, [], keptElsewhere) })
            .where(eq(user.id, dana)),
        );
        assert.equal(yield* digest(), after, "keys other reads answer do not move this one");
      }),
  );
});

it.layer(getTestDB())("the account's workspaces' live read", (it) => {
  it.effect(
    "the account's workspaces are answered polled as its workspaces and their installations, the bearer's own among them",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const personal = yield* ensurePersonalWorkspace(dana, yield* fakeWorkspaceSeams);
        assert.ok(Option.isSome(personal));
        const workspaceId = personal.value;
        const path = "/api/live/workspaces";
        const polled = yield* ask({ bearer: dana, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACES_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), [
          "experiments",
          "installations",
          "workspaces",
        ]);
        assert.deepEqual(
          Schema.decodeUnknownSync(WORKSPACES_READ.rows)({
            workspaces: answer.queries.workspaces.rows,
            installations: answer.queries.installations.rows,
            experiments: answer.queries.experiments.rows,
          }).workspaces.map(({ id }) => id),
          [workspaceId],
        );
        assert.deepEqual(yield* ask({ path }), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        });
        assert.deepEqual(yield* ask({ bearer: dana, forUser: "user-erin", path }), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        });
      }),
  );
  it.effect(
    "a workspace names who invited the reader to them alone, and no one once the inviter has left",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace, alan] = [yield* openUser, yield* openUser, yield* openUser];
        yield* db.update(user).set({ name: "Ada" }).where(eq(user.id, ada));
        const acme = yield* openWorkspace(ada);
        yield* acceptInvitation(acme, { inviterId: ada, inviteeId: grace });
        yield* joinWorkspace(acme, alan);
        const left = yield* openWorkspace(ada);
        yield* acceptInvitation(left, { inviterId: ada, inviteeId: grace });
        yield* leaveWorkspace(left, ada);

        const invited = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path: "/api/live/workspaces" });
            const { queries } = Schema.decodeUnknownSync(WORKSPACES_READ.answer)(polled.body);

            const rows = Schema.decodeUnknownSync(WORKSPACES_READ.rows)({
              workspaces: queries.workspaces.rows,
              installations: queries.installations.rows,
              experiments: queries.experiments.rows,
            });

            return workspacesOf(orderedLiveParts(WORKSPACES_READ, rows)).flatMap(
              ({ id, invitedBy }) => (invitedBy === undefined ? [] : [{ id, invitedBy }]),
            );
          });

        assert.deepEqual(yield* invited(grace), [{ id: acme, invitedBy: { name: "Ada" } }]);
        assert.deepEqual(yield* invited(alan), []);
        assert.deepEqual(yield* invited(ada), []);
      }),
  );
});

it.layer(getTestDB())("the account's hosts' live read", (it) => {
  it.effect(
    "the account is answered its own hosts polled, with the install script's address, never a teammate's, a host it removed no more, and one whose box never collected its secret until its pairing lapses; past a sync id, held while only a teammate's host moves, and the one host that moved once a box collects its secret or a host is removed",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, teammate] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, teammate]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const enrolled = (userId: string, name: string) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* enrollOwnDevice(yield* memberDb(userId), {
              id,
              version: "0.5.0",
              secretHash: `secret-${randomUUID()}`,
              machine: { name, platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
            });

            return id;
          });

        const kept = yield* enrolled(owner, "fra-03");
        const removed = yield* enrolled(owner, "ams-01");
        const teammateBox = yield* enrolled(teammate, "teammate-box");
        yield* removeHost(yield* memberDb(owner), removed);
        const userCode = randomUUID();
        const pollSecretHash = `poll-${randomUUID()}`;
        yield* openHostPairing({
          pollSecretHash,
          userCode,
          name: "lis-02",
          platform: DEVICE_PLATFORM.LINUX,
          arch: DEVICE_ARCH.X64,
          version: "0.5.0",
          ip: null,
        });
        yield* approveHostPairing(yield* memberDb(owner), userCode, randomUUID());

        const polled = yield* ask({ bearer: owner, path: "/api/live/hosts" });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(HOSTS_READ.answer)(polled.body);

        const { hosts } = Schema.decodeUnknownSync(HOSTS_READ.rows)({
          hosts: answer.queries.hosts.rows,
        });

        assert.equal(answer.url, LIVE_POLL_URL);
        assert.equal(answer.installScriptUrl, "https://app.test/install.sh");
        const lapse = 10 * 60_000;
        assert.deepEqual(
          hostsOfLiveRows(hosts, lapse - 1).map((host) => [host.name, host.platform]),
          [
            ["fra-03", DEVICE_PLATFORM.LINUX],
            ["lis-02", DEVICE_PLATFORM.LINUX],
          ],
        );
        assert.deepEqual(
          hostsOfLiveRows(hosts, lapse).map((host) => host.name),
          ["fra-03"],
        );

        const askHosts = (sync: string) =>
          Effect.map(
            askHeld(owner, "/api/live/hosts", sync),
            (body) => Schema.decodeUnknownSync(HOSTS_READ.answer)(body).queries.hosts,
          );

        const whole = yield* askHosts("");
        const past = whole.sync?.next;
        assert.ok(past !== undefined && whole.sync?.past === undefined);
        yield* db.update(device).set({ name: "renamed" }).where(eq(device.id, teammateBox));
        const quiet = yield* Effect.forkChild(askHosts(past));
        yield* TestClock.adjust(Duration.seconds(54));
        assert.equal(quiet.pollUnsafe(), undefined, "the read is still held");
        yield* TestClock.adjust(Duration.seconds(1));
        const held = yield* Fiber.join(quiet);
        assert.deepEqual(
          [held.rows, held.sync?.past],
          [[], past],
          "a hold nothing of the account's moved ends with nothing",
        );
        const next = held.sync?.next;
        assert.ok(next !== undefined);

        const collected = yield* pollHostPairing(pollSecretHash, `secret-${randomUUID()}`);
        assert.equal(collected.status, HOST_PAIRING_POLL_STATUS.APPROVED);
        const moved = yield* askHosts(next);
        assert.equal(moved.sync?.past, next);
        assert.deepEqual(
          hostsOfLiveRows(
            Schema.decodeUnknownSync(HOSTS_READ.rows)({ hosts: moved.rows }).hosts,
            lapse,
          ).map((host) => host.name),
          ["lis-02"],
          "the deleted pairing names its host, which no longer lapses",
        );

        yield* removeHost(yield* memberDb(owner), kept);
        const left = yield* askHosts(moved.sync?.next ?? "");
        assert.deepEqual([left.rows, left.gone], [[], [kept]]);
      }),
  );
});

it.layer(getTestDB())("the account's machines' live read", (it) => {
  it.effect(
    "past a sync id, a machine's move answers it and the machines it may take the default from, never a teammate's, and a removed one gone",
    () =>
      Effect.gen(function* () {
        const [owner, teammate] = [yield* openUser, yield* openUser];
        yield* joinWorkspace(yield* openWorkspace(owner), teammate);

        const registered = (userId: string, name: string, commands: boolean) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });

            if (commands) {
              yield* saveCommandDeviceSettings(yield* memberDb(userId), id, {
                commandMode: MACHINE_COMMAND_MODE.ALWAYS,
                alwaysAllowedApps: [],
                computerUse: false,
              });
            }

            yield* TestClock.adjust("1 second");

            return id;
          });

        const laptop = yield* registered(owner, "laptop", true);
        const studio = yield* registered(owner, "studio", true);
        const plain = yield* registered(owner, "plain", false);
        const theirs = yield* registered(teammate, "theirs", true);

        const askMachines = (sync: string) =>
          Effect.map(askHeld(owner, "/api/live/machines", sync), (body) => {
            const part = Schema.decodeUnknownSync(MACHINES_READ.answer)(body).queries.machines;

            const { machines } = Schema.decodeUnknownSync(MACHINES_READ.rows)({
              machines: part.rows,
            });

            return {
              part,
              next: part.sync?.next ?? "",
              defaults: Object.fromEntries(machines.map((row) => [row.id, row.isDefault])),
            };
          });

        const whole = yield* askMachines("");
        assert.deepEqual(whole.defaults, { [laptop]: true, [studio]: false, [plain]: false });

        yield* changeMachine(yield* memberDb(teammate), theirs, { computerUse: true });
        yield* changeMachine(yield* memberDb(owner), studio, { makeDefault: true });
        const moved = yield* askMachines(whole.next);
        assert.equal(moved.part.sync?.past, whole.next);
        assert.deepEqual(
          moved.defaults,
          { [laptop]: false, [studio]: true },
          "the machine that lost the default did not move itself",
        );

        yield* removeMachine(yield* memberDb(owner), studio);
        const removed = yield* askMachines(moved.next);
        assert.deepEqual([removed.defaults, removed.part.gone], [{ [laptop]: true }, [studio]]);
      }),
  );
});

it.layer(getTestDB())("the installed skills' live read", (it) => {
  it.effect(
    "a member is answered their workspace's skills and their own polled, never a teammate's own, each manageable by its installer and an admin but no other member, and an outsider is not found",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, installer, admin, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const id of [owner, installer, admin, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, installer);
        yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(outsider);

        const install = (userId: string, name: string, owned: InstalledSkillOwner) =>
          asMember(userId, (db) =>
            installSkill(db, {
              owner: owned,
              name,
              description: `Does ${name}.`,
              userInvocable: true,
              source: { type: INSTALLED_SKILL_SOURCE.TEXT },
              files: [
                {
                  path: "SKILL.md",
                  bytes: new TextEncoder().encode(`---\nname: ${name}\n---\n# ${name}\n`),
                },
              ],
            }),
          );

        yield* install(installer, "release-notes", {
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
          organizationId: workspaceId,
        });
        yield* install(teammate, "pr-style", { scope: INSTALLED_SKILL_SCOPE.PERSONAL });
        const path = `/api/live/installed-skills?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(INSTALLED_SKILLS_READ.answer)(polled.body);
            assert.equal(answer.url, LIVE_POLL_URL);

            const { skills } = Schema.decodeUnknownSync(INSTALLED_SKILLS_READ.rows)({
              skills: answer.queries.skills.rows,
            });

            return orderedLiveRows(INSTALLED_SKILLS_READ.parts.skills, skills)
              .map(installedSkillSummaryOf)
              .map((skill) => [skill.name, skill.scope, skill.manageable]);
          });

        const shared = ["release-notes", INSTALLED_SKILL_SCOPE.WORKSPACE] as const;

        assert.deepEqual(yield* read(installer), [[...shared, true]]);
        assert.deepEqual(yield* read(admin), [[...shared, true]]);
        assert.deepEqual(yield* read(teammate), [
          [...shared, false],
          ["pr-style", INSTALLED_SKILL_SCOPE.PERSONAL, true],
        ]);
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );
});

it.layer(getTestDB())("the account's integrations' live read", (it) => {
  it.effect(
    "an account is answered its own rows polled, each where it stands as stored and a sign-in past its window not pending, with the providers it is offered; another account's never, and a read naming another account is signed out",
    () =>
      Effect.gen(function* () {
        const { LINEAR, NOTION, POSTHOG } = INTEGRATION_PROVIDER;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danaHome = yield* openIntegrationOwner(dana);
        yield* TestClock.adjust(Duration.seconds(1));
        const danaOther = yield* openIntegrationOwner(dana);
        const eliHome = yield* openIntegrationOwner(eli);
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, POSTHOG),
          "state-lapsed",
        );
        yield* TestClock.adjust(Duration.minutes(11));
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, LINEAR),
          "state-linear",
        );
        yield* completeIntegrationSignIn(danaHome, LINEAR, "state-linear", "Acme");
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, NOTION),
          "state-notion",
        );
        yield* beginIntegrationSignIn(
          danaOther,
          { provider: LINEAR, connectionName: LINEAR, connectSubject: "subject-other" },
          "state-other",
        );
        yield* beginIntegrationSignIn(eliHome, firstIntegrationAccount(eli, LINEAR), "state-eli");
        yield* TestClock.adjust(Duration.minutes(5));

        const connectionsIn = (workspaceId: string) =>
          Effect.map(
            ask({
              bearer: dana,
              path: `/api/live/integration-statuses?workspaceId=${workspaceId}`,
            }),
            (read) =>
              integrationLiveRowsOf(
                Schema.decodeUnknownSync(INTEGRATION_STATUSES_READ.answer)(read.body).queries
                  .connections.rows ?? [],
              )
                .map((row) => [row.connection, row.status])
                .toSorted((a, b) => a.join().localeCompare(b.join())),
          );

        assert.deepEqual(yield* connectionsIn(danaHome.organizationId), [
          [LINEAR, INTEGRATION_STATUS.CONNECTED],
          [NOTION, INTEGRATION_STATUS.PENDING],
          [POSTHOG, INTEGRATION_STATUS.DISCONNECTED],
        ]);
        assert.deepEqual(yield* connectionsIn(danaOther.organizationId), [
          [LINEAR, INTEGRATION_STATUS.PENDING],
        ]);
        assert.deepEqual(yield* connectionsIn(eliHome.organizationId), []);

        const answered = yield* ask({ bearer: dana, path: "/api/live/integration-statuses" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(INTEGRATION_STATUSES_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          integrationLiveRowsOf(answer.queries.connections.rows ?? [])
            .map((row) => [row.connection, row.label, row.status])
            .toSorted((a, b) => a.join().localeCompare(b.join())),
          [
            [LINEAR, "Acme", INTEGRATION_STATUS.CONNECTED],
            [NOTION, null, INTEGRATION_STATUS.PENDING],
            [POSTHOG, null, INTEGRATION_STATUS.DISCONNECTED],
          ],
        );
        assert.ok(!answer.offered.includes(INTEGRATION_PROVIDER.GRANOLA));
        assert.ok(answer.offered.includes(LINEAR));
        assert.deepEqual(answer.multiple, [NOTION]);
        assert.deepEqual(
          yield* ask({ bearer: dana, forUser: eli, path: "/api/live/integration-statuses" }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
      }),
  );
});

const ITEMS_PATH = `/api/live/inbox-items?${INBOX_RECENT.SETTLED_FROM}=0`;

const askItems = (bearer: string, sync: string) =>
  Effect.map(
    askHeld(bearer, ITEMS_PATH, sync),
    (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
  );

const askPagedItems = (bearer: string, sync: string, paged: boolean) =>
  Effect.map(
    askHeld(
      bearer,
      paged ? `${ITEMS_PATH}&${INBOX_THREADS.QUERY}=${INBOX_THREADS.PAGED}` : ITEMS_PATH,
      sync,
    ),
    (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
  );

it.layer(getTestDB())("the account's inbox items' live read in delta mode", (it) => {
  it.effect(
    "a reply past the sync id carries the new message alone to a reader paging threads, and the thread whole to one that does not page them",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const task = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, task.workspaceId, task.id);

        const posted = yield* postInboxThread(
          { userId: dana, taskId: task.id, agentId },
          { key: "review", title: "Review the invite flow", body: "It is up." },
        );

        const itemId = Result.getOrThrow(posted).id;

        for (const text of ["Looking", "Two nits", "Fixed"]) {
          yield* postInboxMessage(yield* memberDb(dana), itemId, { text, clientKey: randomUUID() });
        }

        const pagedPast = (yield* askPagedItems(dana, "", true)).stamps.sync?.next;
        const wholePast = (yield* askPagedItems(dana, "", false)).stamps.sync?.next;
        assert.ok(pagedPast !== undefined && wholePast !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), itemId, {
          text: "Shipped",
          clientKey: randomUUID(),
        });
        const paged = yield* askPagedItems(dana, pagedPast, true);
        const whole = yield* askPagedItems(dana, wholePast, false);

        assert.deepEqual(idsOf(paged.items), [itemId]);
        assert.deepEqual(textsOf(paged.messages), ["Shipped"]);
        assert.deepEqual(idsOf(whole.items), [itemId]);
        assert.deepEqual(textsOf(whole.messages).toSorted(), [
          "Fixed",
          "It is up.",
          "Looking",
          "Shipped",
          "Two nits",
        ]);
      }),
  );

  it.effect("a thread's messages are read by none who may not read its item", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const erin = yield* openUser;
      const itemId = yield* openItem(dana);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* postInboxMessage(yield* memberDb(dana), itemId, {
        text: "On it",
        clientKey: randomUUID(),
      });
      const path = "/api/live/inbox-thread";
      const decoded = Schema.decodeUnknownSync(INBOX_THREAD_READ.answer);
      const own = yield* askTask({ bearer: dana, taskId: itemId, path });
      assert.equal(own.status, HOSTED_HTTP_STATUS.OK);

      // SAFETY: a messages part's rows are the read's own rows, each naming its id and when it was said.
      const said = (decoded(own.body).queries.messages.rows ?? []) as readonly {
        readonly id: string;
        readonly createdAt: number;
      }[];

      const [first, reply] = said.toSorted((one, other) => one.createdAt - other.createdAt);

      assert.ok(first !== undefined && reply !== undefined);
      const below = `${path}?before=${reply.id}`;
      const older = yield* askTask({ bearer: dana, taskId: itemId, path: below });
      assert.equal(older.status, HOSTED_HTTP_STATUS.OK);
      assert.deepEqual(idsOf(decoded(older.body).queries.messages), [first.id]);
      assert.equal(decoded(older.body).older, false);

      const refused = {
        status: HOSTED_HTTP_STATUS.NOT_FOUND,
        body: { error: HOSTED_API_ERROR.NOT_FOUND },
      };

      assert.deepEqual(yield* askTask({ bearer: erin, taskId: itemId, path }), refused);
      assert.deepEqual(yield* askTask({ bearer: erin, taskId: itemId, path: below }), refused);
    }),
  );

  it.effect(
    "a thread another member's Chief of Staff posts past the reader's sync id is answered neither moved nor gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const danas = yield* openChiefOfStaff(dana, workspaceId);
        const own = { key: "review", title: "Review the invite flow", body: "It is up." };

        const posted = yield* postInboxThread(
          { userId: dana, taskId: null, agentId: danas.id },
          own,
        );

        const itemId = Result.getOrThrow(posted).id;
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const whole = yield* askItems(dana, "");
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxThread(
          { userId: eli, taskId: null, agentId: elis.id },
          { key: "standup", title: "Standup notes?", body: "Want them?" },
        );
        yield* markInboxItemRead(yield* memberDb(dana), itemId);
        yield* markTargetRead(
          yield* memberDb(dana),
          { kind: READ_STATE_TARGET.AGENT, id: danas.id },
          new Date(yield* Clock.currentTimeMillis),
        );
        const moved = yield* askItems(dana, past);

        assert.deepEqual(
          [idsOf(moved.stamps), moved.stamps.gone, idsOf(moved.items), moved.items.gone],
          [[itemId], undefined, [itemId], undefined],
        );
      }),
  );

  it.effect(
    "an unread item past the window a recent build holds is carried to it until it is read, then answered gone, and one handed to a teammate is answered with its new owner",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-10-15T09:00:00Z"));
        const dana = yield* openUser;
        const eli = yield* openUser;
        const read = yield* openItem(dana);
        const handed = yield* openItem(dana);
        const now = yield* Clock.currentTimeMillis;
        const settledAt = new Date(now - 2 * 86_400_000);
        const settledFrom = String(now - 86_400_000);
        const db = yield* Database;

        const [handedRow] = yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.CLOSED, updatedAt: settledAt, settledAt })
          .where(inArray(inboxItem.id, [read, handed]))
          .returning({
            id: inboxItem.id,
            taskId: inboxItem.taskId,
            workspaceId: inboxItem.organizationId,
          })
          .pipe(Effect.map((rows) => rows.filter((row) => row.id === handed)));

        assert.ok(handedRow?.taskId != null);
        yield* joinWorkspace(handedRow.workspaceId, eli);

        const build = {
          [CLIENT_HEADER.CLIENT]: "desktop/1.0.0",
          [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
        };

        const ask = (sync: string) =>
          Effect.map(
            askHeld(
              dana,
              `/api/live/inbox-items?${INBOX_RECENT.SETTLED_FROM}=${settledFrom}`,
              sync,
              undefined,
              { build },
            ),
            (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
          );

        const whole = yield* ask("");
        assert.deepEqual(idsOf(whole.stamps), [read, handed].toSorted());
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);

        yield* markInboxItemRead(yield* memberDb(dana), read);
        yield* db.update(task).set({ assigneeId: eli }).where(eq(task.id, handedRow.taskId));
        const moved = yield* ask(past);

        // SAFETY: an items part's rows are the read's own rows, each naming whom it waits on.
        const waitsOn = (moved.items.rows ?? []).map(
          (row) => (row as { readonly waitsOn: string }).waitsOn,
        );

        assert.deepEqual(
          [idsOf(moved.stamps), moved.stamps.gone, idsOf(moved.items), moved.items.gone, waitsOn],
          [[handed], [read], [handed], [read], [eli]],
        );
      }),
  );

  it.effect(
    "a Manager's unread ask past the window a build holds is answered read once its thread is, to the member who read it alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const manager = yield* openChiefOfStaff(dana, workspaceId);
        const now = yield* Clock.currentTimeMillis;
        const key = randomUUID();

        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId: manager.id,
          id: key,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Chief of Staff",
          text: "Approve the merge?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(now),
        });

        const { id } = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: null, agentId: manager.id },
            { key, title: "Approve the merge?", body: "Approve the merge?", onChatRow: true },
          ),
        );

        const settledAt = new Date(now - 2 * 86_400_000);
        yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.CLOSED, updatedAt: settledAt, settledAt })
          .where(eq(inboxItem.id, id));

        const asked = (sync: string) =>
          Effect.map(
            askHeld(
              dana,
              `/api/live/inbox-items?${INBOX_RECENT.SETTLED_FROM}=${now - 86_400_000}`,
              sync,
            ),
            (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
          );

        const unreadIn = ({ stamps }: Effect.Success<ReturnType<typeof asked>>) =>
          (stamps.rows ?? []).map((row) => {
            // SAFETY: a stamps part's rows are the read's own rows, each naming whether it is unread.
            const { id: stamped, unread } = row as {
              readonly id: string;
              readonly unread: boolean;
            };

            return [stamped, unread];
          });

        const whole = yield* asked("");
        assert.deepEqual(unreadIn(whole), [[id, true]]);
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);

        const thread = {
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          agentId: manager.id,
          threadId: key,
        };

        yield* markTargetRead(yield* memberDb(eli), thread, new Date(now));
        yield* markTargetRead(
          yield* memberDb(dana),
          { ...thread, threadId: randomUUID() },
          new Date(now),
        );
        assert.deepEqual(unreadIn(yield* asked("")), [[id, true]]);
        yield* markTargetRead(yield* memberDb(dana), thread, new Date(now));
        assert.deepEqual(unreadIn(yield* asked(past)), [[id, false]]);
      }),
  );

  it.effect(
    "a message withdrawn moves its item, answered whole without it in every part, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const itemId = yield* openItem(dana);
        const erinsItem = yield* openItem(erin);
        const clientKey = randomUUID();
        assert.ok(
          Option.isSome(
            yield* postInboxMessage(yield* memberDb(dana), itemId, { text: "On it", clientKey }),
          ),
        );
        const whole = yield* askItems(dana, "");
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);
        assert.ok(clientKeysOf(whole.messages).includes(clientKey), "the message stands");

        yield* withdrawInboxMessage(yield* memberDb(dana), itemId, clientKey);
        yield* markInboxItemRead(yield* memberDb(erin), erinsItem);
        const asked = yield* Effect.forkChild(askItems(dana, past));
        yield* TestClock.adjust(Duration.seconds(55));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.stamps), [itemId]);
        assert.deepEqual(idsOf(moved.items), [itemId]);
        assert.ok(!clientKeysOf(moved.messages).includes(clientKey), "the message is withdrawn");
        assert.ok(clientKeysOf(moved.messages).length > 0, "the item's thread comes whole");
        assert.equal(moved.items.sync?.past, past);
      }),
  );
});
