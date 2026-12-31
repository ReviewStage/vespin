import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { GITHUB_CONNECT_CLAIM } from "@repo/features/github-connection-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { COMPUTER_BOUNDS } from "@repo/features/machine-command-wire";
import {
  CHATGPT_DEVICE_LOGIN,
  GEMINI_PLAN_LOGIN,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { SOUND_CLIP_SLOT, SOUND_CLIP_TYPE } from "@repo/features/sound-clip-wire";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import { EXPERIMENT, WORKING_STYLE } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, Exit, Option, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { Database, type DatabaseServices, type StoreFailure } from "../../core/query.js";
import { Redis } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import { LATER_SUBJECT } from "../../later-vocabulary.js";
import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  user,
} from "../../schemas/auth.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { task } from "../../schemas/task.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openAccounts,
  openInboxItem,
  openTaskAgent,
  openWorkspace,
  startTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { addSound, chooseSound, readSoundClip } from "../account-sounds.js";
import {
  readAccountAccess,
  readAccountPreferences,
  readMemberPreferences,
  writeAccountPreferences,
  writeMemberPreferences,
} from "../account-store.js";
import { readAccountTimeZone, writeAccountTimeZone } from "../account-time-zone.js";
import { writeViewChoice } from "../account-view-choices.js";
import { createAgent } from "../agent-store.js";
import {
  beginChatGptDeviceLogin,
  dropChatGptDeviceLogin,
  settleChatGptDeviceLogin,
  withChatGptDeviceLoginLocked,
} from "../chatgpt-device-login-store.js";
import {
  addCustomMcpServer,
  beginCustomMcpSignIn,
  listConnectedCustomMcpServers,
  listCustomMcpServers,
  readConnectedCustomMcpServer,
  readCustomMcpServer,
  removeCustomMcpServer,
  renameCustomMcpServer,
  replaceCustomMcpServer,
} from "../custom-mcp-server-store.js";
import {
  beginGeminiPlanLogin,
  claimGeminiPlanLoginCode,
  dropGeminiPlanLogin,
  dropGeminiPlanLogins,
  readGeminiPlanLogin,
  recordGeminiPlanLoginCommand,
  settleGeminiPlanLogin,
  withGeminiPlanLoginLocked,
} from "../gemini-plan-login-store.js";
import {
  claimGitHubConnectIntent,
  fillGitHubLogin,
  githubConnection,
  openGitHubConnectIntent,
} from "../github-connection-store.js";
import {
  type GitHubTokenFacts,
  insertGithubAccount,
  lockGithubAccount,
  readGitHubTokenRow,
  saveGitHubToken,
  setGitHubTokenStatus,
} from "../github-token-store.js";
import { putLaterItem } from "../later-items.js";
import { readLiveActivityState } from "../live-activity-state.js";
import {
  claimLiveActivityStart,
  endLiveActivityOnPhone,
  forgetLiveActivityToken,
  LIVE_ACTIVITY_TOKEN,
  listLiveActivityPhones,
  pullLiveActivityRefreshDue,
  readAgentManagers,
  readNextSnoozeEnd,
  recordAgentsWidgetPushed,
  recordLiveActivityEnded,
  recordLiveActivityPushed,
  recordLiveActivityRefreshDue,
  registerLiveActivityToken,
  releaseLiveActivityStart,
} from "../live-activity-store.js";
import {
  forgetMacAppIcons,
  keepMacAppIcon,
  keepMacAppIconUnlessMoved,
  MAC_APP_ICON_STANDING,
  readMacAppIcon,
} from "../mac-app-icon-store.js";
import { listOAuthGrants, revokeOAuthClient } from "../oauth-grants.js";
import { readLastActive, stampPresence } from "../presence-store.js";
import { sealProviderKey } from "../provider-key-seal.js";
import {
  claimPlanUsageAsk,
  copyProviderKeysToWorkspace,
  listAccountProviderKeyRows,
  listOtherWorkspaceProviderKeys,
  listProviderKeyRows,
  listWorkspaceProviderKeyRows,
  removeProviderKey,
  removeWorkspaceProviderKey,
  reorderSubscriptions,
  resealProviderKey,
  saveProviderKey,
  saveWorkspaceProviderKey,
  setPlanOfferedModels,
  setPlanStatus,
  setPlanUsageWindows,
  setProviderKeyForAgents,
  setSubscriptionLabel,
  setSubscriptionStopAt,
  withProviderKeyLocked,
} from "../provider-key-store.js";
import {
  deletePushDeviceToken,
  listPushDevices,
  registerPushDevice,
  unregisterPushDevice,
} from "../push-device-store.js";
import { keepRunsOnPick, readRunsOnPick } from "../runs-on-pick.js";
import { keepWriteReceipt, writeReceiptStands } from "../write-receipts.js";

const STUDIO = "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11";

it.layer(getTestDB())("one account's own rows, which no other account reads or writes", (it) => {
  const OWN_ROWS: readonly {
    readonly model: string;
    readonly keep: (
      owner: string,
      other: string,
    ) => Effect.Effect<string, StoreFailure, DatabaseServices>;
    readonly read: (
      account: string,
      key: string,
    ) => Effect.Effect<unknown, StoreFailure, DatabaseServices>;
    readonly asOwner: unknown;
    readonly asOther: unknown;
  }[] = [
    {
      model: "an account's experiments",
      keep: (owner, other) =>
        Effect.gen(function* () {
          yield* writeAccountPreferences(yield* memberDb(owner), {
            experiments: { [EXPERIMENT.INBOX_VIEWS]: true },
          });
          yield* writeAccountPreferences(yield* memberDb(other), { preferences: {} });

          return "";
        }),
      read: (account) =>
        Effect.map(
          Effect.flatMap(memberDb(account), (db) => readAccountPreferences(db)),
          (row) => row?.experiments,
        ),
      asOwner: { [EXPERIMENT.INBOX_VIEWS]: true },
      asOther: {},
    },
    {
      model: "a write receipt",
      keep: (owner) =>
        Effect.gen(function* () {
          const key = randomUUID();
          yield* keepWriteReceipt(owner, key, 30 * 24 * 60 * 60_000);

          return key;
        }),
      read: writeReceiptStands,
      asOwner: true,
      asOther: false,
    },
    {
      model: "an account's last Runs on pick",
      keep: (owner) =>
        Effect.as(keepRunsOnPick(owner, { machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }), ""),
      read: (account) => readRunsOnPick(account),
      asOwner: Option.some({ machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO }),
      asOther: Option.none(),
    },
  ];

  it.effect.each(OWN_ROWS)("$model is read by the account that kept it alone", (row) =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const key = yield* row.keep(owner, other);

      assert.deepEqual(yield* row.read(owner, key), row.asOwner);
      assert.deepEqual(yield* row.read(other, key), row.asOther);
    }),
  );

  it.effect("a member's agent preferences are read only in the workspace they were set in", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const studio = yield* openWorkspace(owner);
      const lab = yield* openWorkspace(owner);
      yield* joinWorkspace(studio, other, WORKSPACE_ROLE.MEMBER);

      yield* writeMemberPreferences(yield* memberDb(owner), studio, {
        agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
        workingStyle: WORKING_STYLE.AUTONOMOUS,
      });

      const inStudio = yield* readMemberPreferences(yield* memberDb(owner), studio);
      const inLab = yield* readMemberPreferences(yield* memberDb(owner), lab);
      const asOther = yield* readMemberPreferences(yield* memberDb(other), studio);

      assert.deepEqual(inStudio?.agent, { model: "anthropic/claude-opus-5.5", effort: "high" });
      assert.equal(inStudio?.preferences.workingStyle, WORKING_STYLE.AUTONOMOUS);
      assert.equal(inLab?.agent, undefined);
      assert.equal(inLab?.preferences.workingStyle, undefined);
      assert.equal(asOther, undefined);
    }),
  );

  describe("the account sounds store", () => {
    it.effect("one account cannot read or choose another's sound", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        const sound = yield* addSound(yield* memberDb(owner), "Glass", {
          contentType: SOUND_CLIP_TYPE.WAV,
          bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]),
        });

        assert.ok(Option.isNone(yield* readSoundClip(yield* memberDb(other), sound.id)));
        assert.deepEqual(
          yield* chooseSound(yield* memberDb(other), SOUND_CLIP_SLOT.FINISH, sound.id),
          { id: null },
        );
        assert.ok(Option.isSome(yield* readSoundClip(yield* memberDb(owner), sound.id)));
      }),
    );
  });

  describe("the account store's access", () => {
    it.effect(
      "reads the role and the grant of support access on the account's own row, and no other account's",
      () =>
        Effect.gen(function* () {
          const admin = yield* openAccount;
          const member = yield* openAccount;
          const db = yield* Database;
          const until = new Date("2026-11-12T09:00:00.000Z");
          yield* db
            .update(user)
            .set({ role: "admin", supportAccessUntil: until })
            .where(eq(user.id, admin));

          assert.deepEqual(yield* readAccountAccess(yield* memberDb(admin)), {
            role: "admin",
            supportAccessUntil: until,
          });
          assert.deepEqual(yield* readAccountAccess(yield* memberDb(member)), {
            role: "user",
            supportAccessUntil: undefined,
          });
        }),
    );
  });

  describe("the account time zone", () => {
    it.effect("a write keeps the caller's own zone alone, and a later one replaces it", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        assert.ok(Option.isNone(yield* readAccountTimeZone(yield* memberDb(owner))));

        yield* writeAccountTimeZone(yield* memberDb(owner), "America/New_York");
        assert.deepEqual(
          yield* readAccountTimeZone(yield* memberDb(owner)),
          Option.some("America/New_York"),
        );
        assert.ok(Option.isNone(yield* readAccountTimeZone(yield* memberDb(other))));

        yield* writeAccountTimeZone(yield* memberDb(other), "Asia/Tokyo");
        yield* writeAccountTimeZone(yield* memberDb(owner), "Europe/Lisbon");
        assert.deepEqual(
          yield* readAccountTimeZone(yield* memberDb(owner)),
          Option.some("Europe/Lisbon"),
        );
        assert.deepEqual(
          yield* readAccountTimeZone(yield* memberDb(other)),
          Option.some("Asia/Tokyo"),
        );
      }),
    );
  });

  describe("the account view choices store", () => {
    const KEY = VIEW_CHOICE_KEY.MANAGER_SORT;

    const openAccounts = Effect.gen(function* () {
      const db = yield* Database;
      const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

      for (const id of [owner, other]) {
        yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
      }

      return {
        owner,
        other,
        ownerWorkspace: yield* openWorkspace(owner),
        otherWorkspace: yield* openWorkspace(other),
      };
    });

    const choicesOf = (userId: string) =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [row] = yield* db
          .select({ preferences: user.preferences })
          .from(user)
          .where(eq(user.id, userId));

        const { account = {}, workspaces = {} } = row?.preferences.viewChoices ?? {};

        return Object.fromEntries(
          Object.entries({ ...workspaces, account }).flatMap(([place, kept]) =>
            Object.values(kept).map(({ value }) => [place, value]),
          ),
        );
      });

    it.effect("one account cannot keep a choice in another's workspace, or touch another's", () =>
      Effect.gen(function* () {
        const { owner, other, ownerWorkspace, otherWorkspace } = yield* openAccounts;
        yield* writeViewChoice(yield* memberDb(owner), {
          id: randomUUID(),
          key: KEY,
          organizationId: ownerWorkspace,
          value: MANAGER_SORT.NAME,
        });

        assert.ok(
          Option.isNone(
            yield* writeViewChoice(yield* memberDb(other), {
              id: randomUUID(),
              key: KEY,
              organizationId: ownerWorkspace,
              value: MANAGER_SORT.CREATED,
            }),
          ),
        );
        assert.ok(
          Option.isNone(
            yield* writeViewChoice(yield* memberDb(other), {
              id: randomUUID(),
              key: KEY,
              organizationId: ownerWorkspace,
              value: null,
            }),
          ),
        );
        yield* writeViewChoice(yield* memberDb(other), {
          id: randomUUID(),
          key: KEY,
          organizationId: otherWorkspace,
          value: MANAGER_SORT.CREATED,
        });
        assert.deepEqual(yield* choicesOf(owner), { [ownerWorkspace]: MANAGER_SORT.NAME });
        assert.deepEqual(yield* choicesOf(other), { [otherWorkspace]: MANAGER_SORT.CREATED });
      }),
    );
  });

  describe("the presence store", () => {
    it.effect("a beat stamps the caller's own account alone, and a later one moves it on", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const start = yield* Clock.currentTimeMillis;

        yield* stampPresence(owner);
        assert.deepEqual(
          Option.map(yield* readLastActive(owner), (at) => at.getTime()),
          Option.some(start),
        );
        assert.ok(Option.isNone(yield* readLastActive(other)));

        yield* TestClock.adjust("30 seconds");
        yield* stampPresence(owner);
        assert.deepEqual(
          Option.map(yield* readLastActive(owner), (at) => at.getTime()),
          Option.some(start + 30_000),
        );
      }),
    );
  });

  describe("the push device store", () => {
    const BUNDLE_ID = "dev.vespin.ios";

    const token = () => randomUUID().replaceAll("-", "").repeat(2);
    it.effect(
      "one account neither reads nor unregisters another's phone, and a token Apple says is gone goes whoever holds it",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;

          const phone = {
            token: token(),
            environment: PUSH_ENVIRONMENT.SANDBOX,
            bundleId: BUNDLE_ID,
          };

          yield* registerPushDevice(yield* memberDb(owner), phone);

          assert.deepEqual(yield* listPushDevices(other), []);
          assert.equal(yield* unregisterPushDevice(yield* memberDb(other), phone), false);
          assert.equal((yield* listPushDevices(owner)).length, 1);

          assert.equal(yield* unregisterPushDevice(yield* memberDb(owner), phone), true);
          assert.equal(yield* unregisterPushDevice(yield* memberDb(owner), phone), false);
          assert.deepEqual(yield* listPushDevices(owner), []);

          yield* registerPushDevice(yield* memberDb(owner), phone);
          assert.equal(yield* deletePushDeviceToken(phone), true);
          assert.equal(yield* deletePushDeviceToken(phone), false);
          assert.deepEqual(yield* listPushDevices(owner), []);
        }),
    );
  });

  describe("the provider key store", () => {
    const openKeyAccounts = Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;

      return {
        owner,
        other,
        ownerWorkspace: yield* openWorkspace(owner),
        otherWorkspace: yield* openWorkspace(other),
      };
    });

    const sealed = (sealedKey: string) => ({ keyVersion: 1, sealedDataKey: "wrap", sealedKey });

    const shown = (
      rows: readonly { provider: string; kind: string; sealedKey: string; status: string }[],
    ) => rows.map((row) => [row.provider, row.kind, row.sealedKey, row.status]);

    it.effect(
      "copy requires both memberships and ownership even when both workspaces are shared",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace } = yield* openKeyAccounts;
          const destination = yield* openWorkspace(owner);
          const now = yield* DateTime.nowAsDate;
          const ring = { current: 1, keys: new Map([[1, Redacted.make(new Uint8Array(32))]]) };
          const provider = PROVIDER_KEY_PROVIDER.OPENAI;
          const kind = PROVIDER_KEY_KIND.API_KEY;

          const key = sealProviderKey(
            ring,
            { userId: owner, provider, kind },
            Redacted.make("test key"),
          );

          const credential = {
            userId: owner,
            provider,
            kind,
            sealed: key,
            hint: "…key",
            fastAccess: null,
            now,
          };

          const sourceCredentialId = yield* saveProviderKey({
            ...credential,
            workspaceId: ownerWorkspace,
          });

          const destinationId = yield* saveProviderKey({
            ...credential,
            workspaceId: destination,
            placement: { status: PROVIDER_KEY_STATUS.INVALID },
          });

          const copy = (userId: string) =>
            copyProviderKeysToWorkspace({
              userId,
              sourceWorkspaceId: ownerWorkspace,
              sourceCredentialId,
              workspaceId: destination,
              providers: [provider],
              ring,
              now,
            });

          yield* joinWorkspace(ownerWorkspace, other);
          yield* joinWorkspace(destination, other);

          const offers = (userId: string) =>
            listOtherWorkspaceProviderKeys({ userId, workspaceId: destination, ring });

          expect(yield* offers(owner)).toMatchObject([{ id: sourceCredentialId }]);
          expect(yield* offers(other)).toEqual([]);
          expect(yield* copy(other)).toEqual(Option.some({ copied: [], connected: [] }));
          expect(yield* listAccountProviderKeyRows(other, destination)).toEqual([]);
          expect(yield* listAccountProviderKeyRows(owner, destination)).toMatchObject([
            { id: destinationId, status: PROVIDER_KEY_STATUS.INVALID },
          ]);
          yield* copy(owner);
          expect(yield* listAccountProviderKeyRows(owner, destination)).toMatchObject([
            { id: destinationId, status: PROVIDER_KEY_STATUS.UNVERIFIED },
          ]);

          for (const revoked of [destination, ownerWorkspace]) {
            yield* leaveWorkspace(revoked, owner);
            expect(yield* copy(owner)).toEqual(Option.none());
            expect(yield* listAccountProviderKeyRows(owner, destination)).toHaveLength(0);
            yield* joinWorkspace(revoked, owner);
          }
        }),
    );

    it.effect(
      "an account's keys of every kind are read together in the providers' order, and no other account's among them",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace, otherWorkspace } = yield* openKeyAccounts;
          const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;
          const { API_KEY, CHATGPT_OAUTH, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;
          const { UNVERIFIED } = PROVIDER_KEY_STATUS;
          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: OPENAI,
            kind: CHATGPT_OAUTH,
            sealed: sealed("plan"),
            hint: "…a",
            fastAccess: null,
            now: new Date(1),
          });
          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("key"),
            hint: "…b",
            fastAccess: null,
            now: new Date(2),
          });
          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            sealed: sealed("token"),
            hint: "…c",
            fastAccess: null,
            now: new Date(3),
          });
          yield* saveProviderKey({
            userId: other,
            workspaceId: otherWorkspace,
            provider: OPENAI,
            kind: API_KEY,
            sealed: sealed("theirs"),
            hint: "…d",
            fastAccess: null,
            now: new Date(4),
          });

          assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner, ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "key", UNVERIFIED],
            [ANTHROPIC, CLAUDE_SETUP_TOKEN, "token", UNVERIFIED],
            [OPENAI, CHATGPT_OAUTH, "plan", UNVERIFIED],
          ]);
          assert.deepEqual(shown(yield* listAccountProviderKeyRows(other, otherWorkspace)), [
            [OPENAI, API_KEY, "theirs", UNVERIFIED],
          ]);
        }),
    );

    it.effect(
      "a member's keys in one workspace are neither read, changed, nor removed from another workspace they belong to",
      () =>
        Effect.gen(function* () {
          const { owner, ownerWorkspace } = yield* openKeyAccounts;
          const elsewhere = yield* openWorkspace(owner);
          const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
          const { API_KEY, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;
          const { UNVERIFIED } = PROVIDER_KEY_STATUS;
          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("here"),
            hint: "…h",
            fastAccess: null,
            now: new Date(1),
          });

          const plan = yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            sealed: sealed("plan"),
            hint: "…p",
            fastAccess: null,
            now: new Date(2),
          });

          yield* setSubscriptionLabel(
            yield* memberDb(owner),
            elsewhere,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            plan,
            "x",
          );
          assert.equal(
            yield* setSubscriptionStopAt(yield* memberDb(owner), elsewhere, plan, 50),
            false,
          );
          assert.deepEqual(
            (yield* listProviderKeyRows(owner, ownerWorkspace, CLAUDE_SETUP_TOKEN)).map((row) => [
              row.label,
              row.stopAtPercent,
            ]),
            [[null, null]],
          );
          assert.deepEqual(yield* listAccountProviderKeyRows(owner, elsewhere), []);
          yield* removeProviderKey(yield* memberDb(owner), elsewhere, ANTHROPIC, API_KEY);
          assert.equal(
            yield* setProviderKeyForAgents(
              yield* memberDb(owner),
              elsewhere,
              ANTHROPIC,
              API_KEY,
              false,
            ),
            false,
          );
          assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner, ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "here", UNVERIFIED],
            [ANTHROPIC, CLAUDE_SETUP_TOKEN, "plan", UNVERIFIED],
          ]);
        }),
    );

    it.effect(
      "workspace API keys stay isolated per workspace and separate from personal account keys",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace, otherWorkspace } = yield* openKeyAccounts;
          const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;
          const { API_KEY } = PROVIDER_KEY_KIND;
          const { UNVERIFIED } = PROVIDER_KEY_STATUS;
          const ownerWorkspaceDb = yield* workspaceDb(owner, ownerWorkspace, WORKSPACE_ROLE.ADMIN);
          const otherWorkspaceDb = yield* workspaceDb(other, otherWorkspace, WORKSPACE_ROLE.ADMIN);

          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("personal"),
            hint: "…p",
            fastAccess: null,
            now: new Date(1),
          });

          const shared = yield* saveWorkspaceProviderKey(ownerWorkspaceDb, {
            provider: ANTHROPIC,
            sealed: sealed("ws-owner"),
            hint: "…wo",
            fastAccess: null,
            now: new Date(2),
          });

          yield* saveWorkspaceProviderKey(otherWorkspaceDb, {
            provider: OPENAI,
            sealed: sealed("ws-other"),
            hint: "…wt",
            fastAccess: null,
            now: new Date(3),
          });

          assert.deepEqual(shown(yield* listWorkspaceProviderKeyRows(ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "ws-owner", UNVERIFIED],
          ]);
          assert.deepEqual(shown(yield* listWorkspaceProviderKeyRows(otherWorkspace)), [
            [OPENAI, API_KEY, "ws-other", UNVERIFIED],
          ]);
          assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner, ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "personal", UNVERIFIED],
          ]);
          assert.deepEqual(shown(yield* listAccountProviderKeyRows(other, otherWorkspace)), []);

          const limitedFrom = (userId: string, workspaceId: string) =>
            setPlanStatus({
              userId,
              workspaceId,
              provider: ANTHROPIC,
              kind: API_KEY,
              status: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
              limitResetsAt: undefined,
              savedBy: new Date(4),
              now: new Date(4),
              subscriptionId: shared,
            });

          yield* limitedFrom(other, otherWorkspace);
          yield* limitedFrom(other, ownerWorkspace);
          yield* setSubscriptionLabel(
            yield* memberDb(owner),
            ownerWorkspace,
            ANTHROPIC,
            API_KEY,
            shared,
            "Mine",
          );
          yield* removeProviderKey(
            yield* memberDb(owner),
            ownerWorkspace,
            ANTHROPIC,
            API_KEY,
            shared,
          );
          yield* saveWorkspaceProviderKey(otherWorkspaceDb, {
            provider: ANTHROPIC,
            sealed: sealed("ws-other-2"),
            hint: "…w2",
            fastAccess: null,
            now: new Date(4),
            placement: { subscriptionId: shared },
          });
          assert.deepEqual(
            (yield* listWorkspaceProviderKeyRows(ownerWorkspace)).map((row) => [
              row.sealedKey,
              row.status,
              row.label,
            ]),
            [["ws-owner", UNVERIFIED, null]],
          );

          yield* limitedFrom(owner, ownerWorkspace);
          assert.deepEqual(
            (yield* listWorkspaceProviderKeyRows(ownerWorkspace)).map((row) => row.status),
            [PROVIDER_KEY_STATUS.QUOTA_EXCEEDED],
          );

          yield* removeWorkspaceProviderKey(otherWorkspaceDb, ANTHROPIC, shared);
          assert.deepEqual(shown(yield* listWorkspaceProviderKeyRows(ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "ws-owner", PROVIDER_KEY_STATUS.QUOTA_EXCEEDED],
          ]);

          yield* removeWorkspaceProviderKey(ownerWorkspaceDb, ANTHROPIC);
          assert.deepEqual(yield* listWorkspaceProviderKeyRows(ownerWorkspace), []);
          assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner, ownerWorkspace)), [
            [ANTHROPIC, API_KEY, "personal", UNVERIFIED],
          ]);
        }),
    );

    it.effect(
      "a gateway's base URL is kept on its own account's key, unverified even after a failed run, and is cleared by a save without one",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace, otherWorkspace } = yield* openKeyAccounts;
          const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
          const { API_KEY } = PROVIDER_KEY_KIND;
          const { UNVERIFIED } = PROVIDER_KEY_STATUS;
          const baseUrl = "https://gateway.example.test/v1";

          const gatewayOf = (
            rows: readonly { sealedKey: string; status: string; baseUrl: string | null }[],
          ) => rows.map((row) => [row.sealedKey, row.status, row.baseUrl]);

          const id = yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("token"),
            hint: "…t",
            fastAccess: null,
            now: new Date(1),
            placement: { baseUrl },
          });

          yield* saveProviderKey({
            userId: other,
            workspaceId: otherWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("theirs"),
            hint: "…d",
            fastAccess: null,
            now: new Date(2),
          });

          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: API_KEY,
            status: PROVIDER_KEY_STATUS.INVALID,
            limitResetsAt: undefined,
            savedBy: new Date(2),
            now: new Date(2),
            subscriptionId: id,
          });

          assert.deepEqual(gatewayOf(yield* listProviderKeyRows(owner, ownerWorkspace, API_KEY)), [
            ["token", UNVERIFIED, baseUrl],
          ]);
          assert.deepEqual(gatewayOf(yield* listAccountProviderKeyRows(other, otherWorkspace)), [
            ["theirs", UNVERIFIED, null],
          ]);

          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: ANTHROPIC,
            kind: API_KEY,
            sealed: sealed("key"),
            hint: "…k",
            fastAccess: null,
            now: new Date(3),
            placement: { subscriptionId: id },
          });

          assert.deepEqual(gatewayOf(yield* listProviderKeyRows(owner, ownerWorkspace, API_KEY)), [
            ["key", UNVERIFIED, null],
          ]);
        }),
    );

    it.effect("a plan's usage is claimed and written on its own account's row alone", () =>
      Effect.gen(function* () {
        const { owner, other, ownerWorkspace } = yield* openKeyAccounts;
        const { CHATGPT_OAUTH } = PROVIDER_KEY_KIND;
        const windows = [{ usedPercent: 40 }];
        const at = new Date(2_000);

        const id = yield* saveProviderKey({
          userId: owner,
          workspaceId: ownerWorkspace,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: CHATGPT_OAUTH,
          sealed: sealed("plan"),
          hint: "ChatGPT",
          fastAccess: null,
          now: new Date(1),
        });

        const usageOf = Effect.map(
          listProviderKeyRows(owner, ownerWorkspace, CHATGPT_OAUTH),
          (rows) => rows.map((row) => [row.usageWindows, row.usageAskedAt]),
        );

        const before = yield* usageOf;

        expect(yield* claimPlanUsageAsk(other, id, at, new Date(1_000))).toBe(false);
        yield* setPlanUsageWindows(other, id, windows, at);
        expect(yield* usageOf).toEqual(before);

        expect(yield* claimPlanUsageAsk(owner, id, at, new Date(1_000))).toBe(true);
        yield* setPlanUsageWindows(owner, id, windows, at);
        expect(yield* usageOf).toEqual([[windows, at]]);
      }),
    );

    it.effect(
      "a plan's offered models are read and written by its own account alone, and cleared as it is reconnected",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace } = yield* openKeyAccounts;
          const { GEMINI_PLAN } = PROVIDER_KEY_KIND;
          const provider = PROVIDER_KEY_PROVIDER.GOOGLE;
          const models = ["gemini-4-hydrogen"];

          const plan = {
            userId: owner,
            workspaceId: ownerWorkspace,
            provider,
            kind: GEMINI_PLAN,
            sealed: sealed("plan"),
            hint: "Google AI",
            fastAccess: null,
            now: new Date(1),
          };

          const subscriptionId = yield* saveProviderKey(plan);

          const write = (userId: string) =>
            setPlanOfferedModels({
              userId,
              provider,
              kind: GEMINI_PLAN,
              models,
              savedBy: new Date(1),
              subscriptionId,
            });

          const modelsOf = (userId: string) =>
            Effect.map(listProviderKeyRows(userId, ownerWorkspace, GEMINI_PLAN), (rows) =>
              rows.map((row) => row.offeredModels),
            );

          yield* write(other);
          expect(yield* modelsOf(owner)).toEqual([null]);

          yield* write(owner);
          expect(yield* modelsOf(owner)).toEqual([models]);
          expect(yield* modelsOf(other)).toEqual([]);

          yield* saveProviderKey({ ...plan, now: new Date(2), placement: { subscriptionId } });
          expect(yield* modelsOf(owner)).toEqual([null]);
        }),
    );

    it.effect(
      "a ChatGPT sign-in is kept as its own kind with its expiry, resealed in place under its lock only from the seal it was read with, and no other account reads or reseals it",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace, otherWorkspace } = yield* openKeyAccounts;
          const { OPENAI } = PROVIDER_KEY_PROVIDER;
          const { API_KEY, CHATGPT_OAUTH } = PROVIDER_KEY_KIND;
          yield* saveProviderKey({
            userId: owner,
            workspaceId: ownerWorkspace,
            provider: OPENAI,
            kind: CHATGPT_OAUTH,
            sealed: sealed("signin-1"),
            hint: "ChatGPT",
            fastAccess: null,
            now: new Date(1),
            accessExpiresAt: new Date(3_600_000),
          });

          const [held] = yield* listProviderKeyRows(owner, ownerWorkspace, CHATGPT_OAUTH);
          const id = held?.id ?? "";

          const resealed = yield* withProviderKeyLocked(
            owner,
            ownerWorkspace,
            OPENAI,
            CHATGPT_OAUTH,
            undefined,
            (row) =>
              resealProviderKey(
                owner,
                Option.getOrThrow(row).id,
                Option.getOrThrow(row).sealedKey,
                sealed("signin-2"),
                new Date(7_200_000),
              ),
          );

          const stale = yield* resealProviderKey(
            owner,
            id,
            "signin-1",
            sealed("signin-3"),
            new Date(9_000_000),
          );

          const othersReseal = yield* resealProviderKey(
            other,
            id,
            "signin-2",
            sealed("signin-4"),
            new Date(9_000_000),
          );

          const othersLocked = yield* withProviderKeyLocked(
            other,
            otherWorkspace,
            OPENAI,
            CHATGPT_OAUTH,
            id,
            (row) => Effect.succeed(Option.isNone(row)),
          );

          assert.deepEqual([resealed, stale, othersReseal], [true, false, false]);
          assert.equal(othersLocked, true);
          const [row] = yield* listProviderKeyRows(owner, ownerWorkspace, CHATGPT_OAUTH);
          assert.deepEqual(
            [
              row?.sealedKey,
              row?.status,
              row?.accessExpiresAt?.getTime(),
              row?.createdAt.getTime(),
            ],
            ["signin-2", PROVIDER_KEY_STATUS.UNVERIFIED, 7_200_000, 1],
          );
          assert.deepEqual(yield* listProviderKeyRows(owner, ownerWorkspace, API_KEY), []);
          assert.deepEqual(yield* listProviderKeyRows(other, otherWorkspace, CHATGPT_OAUTH), []);
        }),
    );

    it.effect(
      "a call naming a subscription reaches that one alone, one naming none the first, and no account reaches another's by its id",
      () =>
        Effect.gen(function* () {
          const { owner, other, ownerWorkspace, otherWorkspace } = yield* openKeyAccounts;
          const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
          const { CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

          const add = (account: string, workspaceId: string, seal: string) =>
            saveProviderKey({
              userId: account,
              workspaceId,
              provider: ANTHROPIC,
              kind: CLAUDE_SETUP_TOKEN,
              sealed: sealed(seal),
              hint: "sk-ant-oat…",
              fastAccess: null,
              now: new Date(1_000),
              placement: { add: true },
            });

          const first = yield* add(owner, ownerWorkspace, "first");
          const second = yield* add(owner, ownerWorkspace, "second");
          yield* add(other, otherWorkspace, "theirs");

          const shownOf = (account: string, workspaceId: string) =>
            Effect.map(listProviderKeyRows(account, workspaceId, CLAUDE_SETUP_TOKEN), (rows) =>
              rows.map((row) => [row.sealedKey, row.status, row.forAgents]),
            );

          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            limitResetsAt: new Date(9_000),
            savedBy: new Date(2_000),
            now: new Date(5_000),
            subscriptionId: second,
          });
          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            status: PROVIDER_KEY_STATUS.INVALID,
            limitResetsAt: undefined,
            savedBy: new Date(2_000),
            now: new Date(5_000),
            subscriptionId: first,
          });
          assert.equal(
            yield* setProviderKeyForAgents(
              yield* memberDb(owner),
              ownerWorkspace,
              ANTHROPIC,
              CLAUDE_SETUP_TOKEN,
              false,
              second,
            ),
            true,
          );
          assert.deepEqual(yield* shownOf(owner, ownerWorkspace), [
            ["first", PROVIDER_KEY_STATUS.INVALID, true],
            ["second", PROVIDER_KEY_STATUS.LIMIT_REACHED, false],
          ]);

          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            status: PROVIDER_KEY_STATUS.VERIFIED,
            limitResetsAt: undefined,
            savedBy: new Date(1_000),
            statusBy: new Date(4_000),
            now: new Date(6_000),
            subscriptionId: second,
          });
          assert.deepEqual(
            yield* shownOf(owner, ownerWorkspace),
            [
              ["first", PROVIDER_KEY_STATUS.INVALID, true],
              ["second", PROVIDER_KEY_STATUS.LIMIT_REACHED, false],
            ],
            "verified from a turn that opened before statusAt never lifts a newer limit",
          );

          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            status: PROVIDER_KEY_STATUS.VERIFIED,
            limitResetsAt: undefined,
            savedBy: new Date(1_000),
            statusBy: new Date(6_000),
            now: new Date(7_000),
            subscriptionId: second,
          });
          yield* setPlanStatus({
            userId: owner,
            provider: ANTHROPIC,
            kind: CLAUDE_SETUP_TOKEN,
            status: PROVIDER_KEY_STATUS.VERIFIED,
            limitResetsAt: undefined,
            savedBy: new Date(1_000),
            statusBy: new Date(6_000),
            now: new Date(7_000),
            subscriptionId: first,
          });
          assert.deepEqual(
            yield* shownOf(owner, ownerWorkspace),
            [
              ["first", PROVIDER_KEY_STATUS.INVALID, true],
              ["second", PROVIDER_KEY_STATUS.VERIFIED, false],
            ],
            "verified from a warm runner's later turn lifts a limit on the same credential while invalid stays sticky",
          );

          assert.equal(
            yield* setProviderKeyForAgents(
              yield* memberDb(other),
              otherWorkspace,
              ANTHROPIC,
              CLAUDE_SETUP_TOKEN,
              false,
              first,
            ),
            false,
          );
          yield* removeProviderKey(
            yield* memberDb(other),
            otherWorkspace,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            second,
          );
          yield* reorderSubscriptions(yield* memberDb(other), ownerWorkspace, ANTHROPIC, [
            second,
            first,
          ]);

          const othersLock = yield* withProviderKeyLocked(
            other,
            otherWorkspace,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            first,
            (row) => Effect.succeed(Option.isNone(row)),
          );

          assert.equal(othersLock, true);
          yield* add(other, otherWorkspace, "theirs-2");
          assert.deepEqual(
            (yield* shownOf(owner, ownerWorkspace)).map(([seal]) => seal),
            ["first", "second"],
            "another account's calls by the owner's ids reach none of the owner's subscriptions",
          );

          yield* removeProviderKey(
            yield* memberDb(owner),
            ownerWorkspace,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
          );
          assert.deepEqual(
            (yield* shownOf(owner, ownerWorkspace)).map(([seal]) => seal),
            ["second"],
            "a removal naming none removes the first, and the next one becomes the first",
          );
          yield* removeProviderKey(
            yield* memberDb(owner),
            ownerWorkspace,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            second,
          );
          assert.deepEqual(yield* shownOf(owner, ownerWorkspace), []);
          assert.deepEqual(
            (yield* shownOf(other, otherWorkspace)).map(([seal]) => seal),
            ["theirs", "theirs-2"],
          );
        }),
    );
  });

  describe("a pending ChatGPT device-code login", () => {
    const AT = new Date("2026-11-06T01:00:00Z");
    const LAPSES = new Date("2026-11-06T01:15:00Z");
    const LATER = new Date("2026-11-06T01:30:00Z");

    const readLogin = (userId: string, loginId: string) =>
      withChatGptDeviceLoginLocked({ userId, loginId }, (row) =>
        Effect.succeed(Option.getOrUndefined(row)),
      );

    it.effect("one account neither reads, settles, nor drops another's login", () =>
      Effect.gen(function* () {
        const [owner, other] = [yield* openAccount, yield* openAccount];

        const [ownerWorkspace, otherWorkspace] = [
          yield* openWorkspace(owner),
          yield* openWorkspace(other),
        ];

        const loginId = randomUUID();
        yield* beginChatGptDeviceLogin(
          { userId: owner, loginId },
          ownerWorkspace,
          "sealed",
          LAPSES,
          AT,
        );

        assert.equal(yield* readLogin(other, loginId), undefined);
        yield* settleChatGptDeviceLogin({ userId: other, loginId }, CHATGPT_DEVICE_LOGIN.REFUSED);
        yield* dropChatGptDeviceLogin({ userId: other, loginId });
        yield* beginChatGptDeviceLogin(
          { userId: other, loginId: randomUUID() },
          otherWorkspace,
          "s",
          LATER,
          LATER,
        );

        const standing = yield* readLogin(owner, loginId);
        assert.equal(standing?.sealedCodes, "sealed");
        assert.equal(standing?.outcome, null);
      }),
    );
  });

  describe("a pending Google AI plan login", () => {
    const AT = new Date("2026-12-01T19:00:00Z");
    const LAPSES = new Date("2026-12-01T19:10:00Z");

    const readLogin = (userId: string, loginId: string) =>
      Effect.map(readGeminiPlanLogin({ userId, loginId }), Option.getOrUndefined);

    it.effect(
      "a login started or dropped in one workspace leaves the member's pending login in another",
      () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const [here, elsewhere] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
          const loginId = randomUUID();
          yield* beginGeminiPlanLogin(
            { userId: owner, loginId },
            here,
            "sandbox-here",
            {},
            LAPSES,
            AT,
          );

          const dropped = yield* beginGeminiPlanLogin(
            { userId: owner, loginId: randomUUID() },
            elsewhere,
            "sandbox-elsewhere",
            {},
            LAPSES,
            AT,
          );

          assert.deepEqual(dropped, []);
          assert.deepEqual(yield* dropGeminiPlanLogins(owner, elsewhere), ["sandbox-elsewhere"]);
          assert.equal((yield* readLogin(owner, loginId))?.sandboxName, "sandbox-here");
        }),
    );

    it.effect("one account neither reads, moves, nor drops another's login", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const ownerWorkspace = yield* openWorkspace(owner);
        const loginId = randomUUID();
        yield* beginGeminiPlanLogin(
          { userId: owner, loginId },
          ownerWorkspace,
          "sandbox-own",
          { add: true },
          LAPSES,
          AT,
        );

        const theirs = { userId: other, loginId };
        assert.equal(yield* readLogin(other, loginId), undefined);
        assert.deepEqual(yield* withGeminiPlanLoginLocked(theirs, Effect.succeed), Option.none());
        assert.equal(
          yield* recordGeminiPlanLoginCommand(theirs, "sandbox-other", "cmd-other"),
          false,
        );
        assert.equal(yield* claimGeminiPlanLoginCode(theirs, AT), false);
        yield* settleGeminiPlanLogin(theirs, GEMINI_PLAN_LOGIN.REFUSED);
        assert.deepEqual(yield* dropGeminiPlanLogin(theirs), Option.none());
        yield* beginGeminiPlanLogin(
          { userId: other, loginId: randomUUID() },
          yield* openWorkspace(other),
          "sandbox-other",
          {},
          LAPSES,
          AT,
        );

        assert.deepEqual(yield* readLogin(owner, loginId), {
          organizationId: ownerWorkspace,
          sandboxName: "sandbox-own",
          adds: true,
          replaces: null,
          commandId: null,
          codeSentAt: null,
          outcome: null,
          expiresAt: LAPSES,
        });
      }),
    );
  });

  describe("a member's OAuth grants", () => {
    const DESKTOP = "desktop";
    const ALLOWED_AT = new Date("2026-11-03T10:00:00Z");
    const REFRESHED_AT = new Date("2026-11-04T09:00:00Z");

    const openGrants = Effect.gen(function* () {
      const db = yield* Database;
      const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];
      const [claude, codex] = [`client-${randomUUID()}`, `client-${randomUUID()}`];
      yield* db
        .insert(user)
        .values([owner, other].map((id) => ({ id, name: "Test User", email: `${id}@app.test` })));
      yield* db.insert(oauthClient).values([
        {
          id: randomUUID(),
          clientId: claude,
          name: "Claude",
          redirectUris: ["https://claude.test/cb"],
        },
        { id: randomUUID(), clientId: codex, name: null, redirectUris: ["http://127.0.0.1/cb"] },
      ]);
      yield* db
        .insert(oauthClient)
        .values({ id: DESKTOP, clientId: DESKTOP, name: "Desktop", redirectUris: [] })
        .onConflictDoNothing();

      return { owner, other, claude, codex };
    });

    const allow = (userId: string, clientId: string) =>
      Database.use((db) =>
        db.insert(oauthConsent).values({
          id: randomUUID(),
          userId,
          clientId,
          scopes: ["vespin:mcp", "offline_access"],
          createdAt: ALLOWED_AT,
          updatedAt: ALLOWED_AT,
        }),
      );

    const mint = (userId: string, clientId: string, rotatedAt: Date | null = null) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const refreshId = randomUUID();
        yield* db.insert(oauthRefreshToken).values({
          id: refreshId,
          token: randomUUID(),
          userId,
          clientId,
          scopes: ["vespin:mcp", "offline_access"],
          rotatedAt,
          revoked: rotatedAt,
        });
        yield* db.insert(oauthAccessToken).values({
          id: randomUUID(),
          token: randomUUID(),
          userId,
          clientId,
          refreshId,
          scopes: ["vespin:mcp"],
        });
      });

    const held = (userId: string, clientId: string) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const refresh = yield* db.select().from(oauthRefreshToken);
        const access = yield* db.select().from(oauthAccessToken);
        const consents = yield* db.select().from(oauthConsent);

        const theirs = (row: { userId: string | null; clientId: string }) =>
          row.userId === userId && row.clientId === clientId;

        return {
          refresh: refresh.filter(theirs).length,
          access: access.filter(theirs).length,
          consents: consents.filter(theirs).length,
        };
      });

    it.effect(
      "a member lists only their own grants, and a revoke deletes their tokens and Allow for that client and nobody else's",
      () =>
        Effect.gen(function* () {
          const { owner, other, claude, codex } = yield* openGrants;
          yield* allow(owner, claude);
          yield* allow(owner, codex);
          yield* allow(other, claude);
          yield* mint(owner, claude);
          yield* mint(owner, claude, REFRESHED_AT);
          yield* mint(owner, codex);
          yield* mint(other, claude);

          const listed = (userId: string) =>
            Effect.gen(function* () {
              const grants = yield* listOAuthGrants(yield* memberDb(userId), {
                except: [],
                tokenOnly: [DESKTOP],
              });

              return grants.map((grant) => grant.clientId).toSorted();
            });

          yield* mint(owner, DESKTOP);
          assert.deepEqual(yield* listed(owner), [claude, codex, DESKTOP].toSorted());
          assert.deepEqual(yield* listed(other), [claude]);

          yield* revokeOAuthClient(yield* memberDb(owner), claude);

          assert.deepEqual(yield* held(owner, claude), { refresh: 0, access: 0, consents: 0 });
          assert.deepEqual(yield* held(owner, codex), { refresh: 1, access: 1, consents: 1 });
          assert.deepEqual(yield* held(other, claude), { refresh: 1, access: 1, consents: 1 });
        }),
    );
  });

  describe("the GitHub connection store", () => {
    const HOUR_MS = Duration.toMillis(Duration.hours(1));

    const linkProvider = (userId: string, providerId: string) =>
      Database.use((db) =>
        db.insert(account).values({
          id: randomUUID(),
          accountId: "4242",
          providerId,
          userId,
          accessToken: "sealed-fixture-token",
          refreshToken: "sealed-fixture-refresh",
          accessTokenExpiresAt: new Date(8 * HOUR_MS),
          refreshTokenExpiresAt: new Date(180 * 24 * HOUR_MS),
          updatedAt: new Date(0),
        }),
      );

    it.effect("an intent is claimed by its own account as often as asked, never by another", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const intent = yield* openGitHubConnectIntent(yield* memberDb(owner));

        assert.equal(
          yield* claimGitHubConnectIntent(yield* memberDb(other), intent),
          GITHUB_CONNECT_CLAIM.OTHER_ACCOUNT,
        );
        assert.equal(
          yield* claimGitHubConnectIntent(yield* memberDb(owner), intent),
          GITHUB_CONNECT_CLAIM.CLAIMED,
        );
        assert.equal(
          yield* claimGitHubConnectIntent(yield* memberDb(owner), intent),
          GITHUB_CONNECT_CLAIM.CLAIMED,
        );
        assert.equal(
          yield* claimGitHubConnectIntent(yield* memberDb(other), intent),
          GITHUB_CONNECT_CLAIM.OTHER_ACCOUNT,
        );
        assert.equal(
          yield* claimGitHubConnectIntent(yield* memberDb(owner), "never-minted"),
          GITHUB_CONNECT_CLAIM.EXPIRED,
        );
      }),
    );

    it.effect("an account reads as connected only with a GitHub account row of its own", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        yield* linkProvider(other, "google");
        assert.deepEqual(yield* githubConnection(yield* memberDb(owner)), {
          connected: false,
          login: null,
        });

        yield* linkProvider(owner, "github");
        yield* fillGitHubLogin(yield* memberDb(other), "4242", "intruder");

        assert.deepEqual(yield* githubConnection(yield* memberDb(owner)), {
          connected: true,
          login: null,
        });

        yield* fillGitHubLogin(yield* memberDb(owner), "4242", "octocat");

        assert.deepEqual(yield* githubConnection(yield* memberDb(owner)), {
          connected: true,
          login: "octocat",
        });
        assert.deepEqual(yield* githubConnection(yield* memberDb(other)), {
          connected: false,
          login: null,
        });
      }),
    );
  });

  describe("the GitHub token store", () => {
    const FACTS: GitHubTokenFacts = {
      hint: "ghp_…test",
      githubUserId: "7",
      githubLogin: "member",
      expiresAt: null,
    };

    const sealed = (sealedToken: string) => ({ keyVersion: 1, sealedDataKey: "wrap", sealedToken });
    it.effect(
      "a save replaces the member's row, no other member reads it, and a status lands only on the seal it names",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          yield* saveGitHubToken(yield* memberDb(owner), sealed("first"), FACTS, new Date(1));
          yield* saveGitHubToken(yield* memberDb(owner), sealed("second"), FACTS, new Date(2));

          yield* setGitHubTokenStatus(
            yield* memberDb(owner),
            "first",
            GITHUB_TOKEN_STATUS.INVALID,
            new Date(3),
          );
          const afterStale = yield* readGitHubTokenRow(yield* memberDb(owner));
          yield* setGitHubTokenStatus(
            yield* memberDb(owner),
            "second",
            GITHUB_TOKEN_STATUS.INVALID,
            new Date(4),
          );
          const afterCurrent = yield* readGitHubTokenRow(yield* memberDb(owner));

          assert.equal(afterStale?.sealedToken, "second");
          assert.equal(afterStale?.status, GITHUB_TOKEN_STATUS.VERIFIED);
          assert.equal(afterCurrent?.status, GITHUB_TOKEN_STATUS.INVALID);
          assert.equal(yield* readGitHubTokenRow(yield* memberDb(other)), undefined);
        }),
    );

    it.effect("an account's GitHub sign-in tokens are locked for that account alone", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const id = randomUUID();

        yield* insertGithubAccount({
          id,
          userId: owner,
          githubUserId: "4242",
          login: "octocat",
          accessToken: "sealed-fixture-token",
          refreshToken: "sealed-fixture-refresh",
          accessTokenExpiresAt: new Date(1),
          refreshTokenExpiresAt: new Date(2),
          updatedAt: new Date(0),
        });

        assert.equal(Option.getOrUndefined(yield* lockGithubAccount(owner))?.id, id);
        assert.ok(Option.isNone(yield* lockGithubAccount(other)));
      }),
    );
  });

  describe("the account's Mac app icons", () => {
    const SAFARI = "com.apple.Safari";
    const NOTES = "com.apple.Notes";
    const DRAWN = { standing: MAC_APP_ICON_STANDING.DRAWN, iconPng: "iVBORw0KGgo=" } as const;
    const MISSING = { standing: MAC_APP_ICON_STANDING.MISSING } as const;
    const UNHEARD = { standing: MAC_APP_ICON_STANDING.UNHEARD } as const;
    const MONTH_SECONDS = 2_592_000;

    const iconsLastSeconds = (userId: string) =>
      Redis.use(({ use }) => use((client) => client.ttl(`mac-app-icon:${userId}`)));

    it.effect("a keep is the caller's own account's alone, and leaves with the account", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const readAt = yield* DateTime.nowAsDate;

        yield* keepMacAppIcon(owner, SAFARI, DRAWN);
        yield* keepMacAppIcon(owner, NOTES, MISSING);
        assert.ok(Option.isNone(yield* readMacAppIcon(other, SAFARI)));

        yield* keepMacAppIcon(other, SAFARI, MISSING);
        yield* forgetMacAppIcons(yield* memberDb(other));
        assert.ok(Option.isNone(yield* readMacAppIcon(other, SAFARI)));
        assert.deepEqual(yield* readMacAppIcon(owner, SAFARI), Option.some({ ...DRAWN, readAt }));

        yield* forgetMacAppIcons(yield* memberDb(owner));
        assert.ok(Option.isNone(yield* readMacAppIcon(owner, SAFARI)));
        assert.ok(Option.isNone(yield* readMacAppIcon(owner, NOTES)));
      }),
    );

    it.effect("each keep holds the account's icons for 30 days more", () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const { use } = yield* Redis;

        const keeps = [
          keepMacAppIcon(owner, SAFARI, DRAWN),
          keepMacAppIconUnlessMoved(owner, NOTES, UNHEARD, undefined),
        ];

        for (const keep of keeps) {
          yield* keep;
          const seconds = yield* iconsLastSeconds(owner);
          assert.ok(seconds > MONTH_SECONDS - 60 && seconds <= MONTH_SECONDS, `${seconds}`);
          yield* use((client) => client.expire(`mac-app-icon:${owner}`, 60));
        }
      }),
    );

    it.effect("a keep that expects what it found gives way to a newer answer", () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const first = yield* DateTime.nowAsDate;

        yield* keepMacAppIconUnlessMoved(owner, SAFARI, MISSING, undefined);
        yield* TestClock.adjust("1 second");
        yield* keepMacAppIconUnlessMoved(owner, SAFARI, UNHEARD, undefined);
        assert.deepEqual(
          yield* readMacAppIcon(owner, SAFARI),
          Option.some({ ...MISSING, readAt: first }),
        );

        const second = yield* DateTime.nowAsDate;
        yield* keepMacAppIconUnlessMoved(owner, SAFARI, DRAWN, first);
        yield* TestClock.adjust("1 second");
        yield* keepMacAppIconUnlessMoved(owner, SAFARI, UNHEARD, first);
        assert.deepEqual(
          yield* readMacAppIcon(owner, SAFARI),
          Option.some({ ...DRAWN, readAt: second }),
        );
      }),
    );

    it.effect("keeps an icon at the size limit whole, and refuses a larger one", () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const readAt = yield* DateTime.nowAsDate;
        const largest = { ...DRAWN, iconPng: "A+/=".repeat(COMPUTER_BOUNDS.MAX_ICON_CHARS / 4) };

        yield* keepMacAppIcon(owner, SAFARI, largest);

        const refused = yield* Effect.exit(
          keepMacAppIcon(owner, SAFARI, { ...DRAWN, iconPng: `${largest.iconPng}A` }),
        );

        assert.ok(Exit.isFailure(refused));
        assert.deepEqual(yield* readMacAppIcon(owner, SAFARI), Option.some({ ...largest, readAt }));
      }),
    );
  });

  describe("the live activity store", () => {
    const BUNDLE_ID = "dev.vespin.ios";

    const token = () => randomUUID().replaceAll("-", "").repeat(2);

    const phoneOf = (userId: string) =>
      Effect.gen(function* () {
        const phone = { token: token(), environment: PUSH_ENVIRONMENT.PRODUCTION };
        yield* registerPushDevice(yield* memberDb(userId), { ...phone, bundleId: BUNDLE_ID });

        return phone;
      });

    const managerIn = (userId: string, workspaceId: string) =>
      Effect.gen(function* () {
        const started = yield* createAgent(userId, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
        });

        return Option.getOrThrow(started).agent.id;
      });

    const openWorkingAgent = (userId: string) =>
      Effect.gen(function* () {
        const { id: taskId, workspaceId } = yield* startTask(userId, { name: "Session refresh" });
        const agentId = yield* openTaskAgent(userId, workspaceId, taskId);

        return { agentId, taskId, workspaceId };
      });

    it.effect(
      "an agent works under its task's Manager where the account sees it and reaches the task, and no account reads another's agents' Managers",
      () =>
        Effect.gen(function* () {
          const db = yield* Database;
          const { owner, other } = yield* openAccounts;
          const seen = yield* openWorkingAgent(owner);
          const unseen = yield* openWorkingAgent(owner);
          const unreached = yield* openWorkingAgent(owner);

          const ownManager = yield* managerIn(owner, seen.workspaceId);
          const theirWorkspace = yield* openWorkspace(other);
          const theirManager = yield* managerIn(other, theirWorkspace);
          yield* db
            .update(task)
            .set({ managerAgentId: ownManager })
            .where(eq(task.id, seen.taskId));
          yield* db
            .update(task)
            .set({ managerAgentId: theirManager })
            .where(eq(task.id, unseen.taskId));

          yield* db
            .update(task)
            .set({ organizationId: theirWorkspace, managerAgentId: ownManager })
            .where(eq(task.id, unreached.taskId));
          const agentIds = [seen.agentId, unseen.agentId, unreached.agentId];

          assert.deepEqual(
            [...(yield* readAgentManagers(owner, agentIds))].map(([agentId, manager]) => [
              agentId,
              manager.id,
            ]),
            [[seen.agentId, ownManager]],
          );
          assert.equal((yield* readAgentManagers(other, agentIds)).size, 0);
        }),
    );

    it.effect("an account's next snooze end is its own, never another's", () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, other } = yield* openAccounts;
        const now = new Date(yield* Clock.currentTimeMillis);
        const ends = new Date(now.getTime() + Duration.toMillis(Duration.hours(1)));
        const { agentId, taskId, workspaceId } = yield* openWorkingAgent(owner);

        const itemId = yield* openInboxItem(owner, workspaceId, taskId, agentId, true);

        const [message] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, itemId));

        assert.ok(message);
        yield* putLaterItem(
          yield* memberDb(owner),
          { kind: LATER_SUBJECT.MESSAGE, messageId: message.id },
          ends,
        );

        assert.deepEqual(yield* readNextSnoozeEnd(owner, now), ends);
        assert.equal(yield* readNextSnoozeEnd(other, now), null);
      }),
    );

    it.effect("one account neither records nor forgets another's activity by its phone id", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const phone = yield* phoneOf(owner);
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.START,
          token(),
        );
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );
        const [before] = yield* listLiveActivityPhones(owner);
        assert.ok(before);

        assert.ok(before.startToken && before.startedAt && before.activityToken);
        assert.equal(
          yield* claimLiveActivityStart(other, before.pushDeviceId, {
            startToken: before.startToken,
            read: before,
            now: new Date(1_000),
          }),
          false,
        );
        yield* recordLiveActivityPushed(other, before.pushDeviceId, {
          sentAt: before.startedAt,
          sentState: "theirs",
          startedAt: before.startedAt,
        });
        yield* releaseLiveActivityStart(other, before.pushDeviceId, before.startedAt);
        assert.equal(yield* recordLiveActivityEnded(other, before.pushDeviceId, before), false);
        yield* forgetLiveActivityToken(
          other,
          before.pushDeviceId,
          LIVE_ACTIVITY_TOKEN.START,
          before.startToken,
        );
        yield* forgetLiveActivityToken(
          other,
          before.pushDeviceId,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          before.activityToken,
        );
        yield* endLiveActivityOnPhone(yield* memberDb(other), phone);
        assert.equal(
          yield* recordLiveActivityRefreshDue(other, before.pushDeviceId, {
            read: before.refreshDueAt,
            dueAt: new Date(1_000),
          }),
          false,
        );
        assert.equal(yield* pullLiveActivityRefreshDue(other, new Date(1_000)), false);
        yield* recordAgentsWidgetPushed(other, before.pushDeviceId, {
          sentAt: new Date(1_000),
          sentState: "theirs",
        });

        assert.deepEqual(yield* listLiveActivityPhones(owner), [before]);
        assert.deepEqual(yield* listLiveActivityPhones(other), []);
        assert.equal(
          yield* readLiveActivityState({ userId: other, pushDeviceId: before.pushDeviceId }),
          null,
        );
      }),
    );

    it.effect("a phone that moves to another account leaves its activity behind", () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const phone = yield* phoneOf(owner);
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );

        yield* registerPushDevice(yield* memberDb(owner), { ...phone, bundleId: BUNDLE_ID });
        assert.equal((yield* listLiveActivityPhones(owner)).length, 1);

        yield* registerPushDevice(yield* memberDb(other), { ...phone, bundleId: BUNDLE_ID });
        assert.deepEqual(yield* listLiveActivityPhones(owner), []);
        assert.deepEqual(yield* listLiveActivityPhones(other), []);

        yield* registerPushDevice(yield* memberDb(owner), { ...phone, bundleId: BUNDLE_ID });
        assert.deepEqual(yield* listLiveActivityPhones(owner), []);
      }),
    );
  });

  describe("a member's custom MCP servers", () => {
    const serverNamed = (name: string) => ({
      id: randomUUID(),
      name,
      url: `https://${name}.example.test/mcp`,
      auth: CUSTOM_MCP_AUTH.HEADER,
      status: CUSTOM_MCP_STATUS.CONNECTED,
      sealed: { keyVersion: 1, sealedDataKey: "wrapped", sealedCredential: "sealed" },
      tools: [],
      at: new Date(1_000),
    });

    it.effect(
      "a server kept in one workspace is not read or changed from another, nor by a teammate there",
      () =>
        Effect.gen(function* () {
          const { owner, other } = yield* openAccounts;
          const first = yield* openWorkspace(owner);
          const second = yield* openWorkspace(owner);
          yield* joinWorkspace(first, other);
          const kept = { organizationId: first, userId: owner };
          const elsewhere = { organizationId: second, userId: owner };
          const teammate = { organizationId: first, userId: other };

          const server = serverNamed("tracker");
          const signIn = { state: randomUUID(), sealed: server.sealed, at: new Date(2_000) };

          const signingIn = {
            ...serverNamed("docs"),
            auth: CUSTOM_MCP_AUTH.OAUTH,
            status: CUSTOM_MCP_STATUS.SIGN_IN,
          };

          assert.equal(yield* addCustomMcpServer(kept, server), true);
          assert.equal(yield* addCustomMcpServer(kept, signingIn), true);
          const before = yield* listCustomMcpServers(kept);

          for (const reader of [elsewhere, teammate]) {
            assert.deepEqual(yield* listCustomMcpServers(reader), []);
            assert.deepEqual(yield* listConnectedCustomMcpServers(reader), []);
            assert.equal(yield* readCustomMcpServer(reader, "tracker"), undefined);
            assert.equal(yield* readConnectedCustomMcpServer(reader, "tracker"), undefined);
            assert.equal(
              yield* renameCustomMcpServer(reader, server.id, { name: "taken", at: signIn.at }),
              false,
            );
            assert.equal(yield* replaceCustomMcpServer(reader, { ...server, tools: ["x"] }), false);
            assert.equal(yield* beginCustomMcpSignIn(reader, signingIn.id, signIn), false);
            assert.equal(yield* removeCustomMcpServer(reader, "tracker"), false);
          }

          assert.deepEqual(yield* listCustomMcpServers(kept), before);

          yield* leaveWorkspace(first, owner);
          assert.deepEqual(yield* listCustomMcpServers(kept), []);
        }),
    );
  });
});
