import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  agentQueueNow,
  pauseAgentQueue,
  queueAgentMessage,
} from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  addCustomMcpServer,
  listCustomMcpServers,
} from "@repo/database/models/custom-mcp-server-store";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { installSkill } from "@repo/database/models/installed-skill-store";
import { commandMachinesOf } from "@repo/database/models/machine-command-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { account, member, organization } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { turns } from "@repo/database/schemas/storage";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  madeManagerInPlace,
  openRunningTurn,
  openWorkspace,
  type TestLineSender,
  takeChatLine,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  customMcpSetupProposalOf,
} from "@repo/features/custom-mcp-wire";
import { INBOX_ASK, INBOX_ASK_STATUS, INBOX_REPLY, SETUP_CARD } from "@repo/features/inbox-wire";
import {
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { SETTING_TIER, SETTINGS_PAGE, SOUND_WHEN, WORKING_STYLE } from "@repo/settings";
import { PLAN_USE, SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { TURN_STATUS, type WireBoundaryInput, type WireValue } from "@repo/wire";
import { HTTP_STATUS, noNetwork, recordingHttpClient } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import { Clock, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { expect } from "vitest";
import { readOwnPreferences } from "../accounts/account-preferences.js";
import { accountProcedureSeams } from "../accounts/account-seams.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { readOpenAsk, readOpenSetupAsks } from "../inbox/inbox-store.js";
import { confirmedSetupWrite } from "../inbox/setup-confirms.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { listIntegrationToolsAsMember } from "../member-mcp/integrations.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { managerOpened, OFFERED_EVERY_ACCOUNT } from "../testing/agents-app-inbox-rig.js";
import { openInbox, request, startedAgent } from "../testing/agents-app-support.js";
import { githubReaching, openGithubUser, type SentToGitHub } from "../testing/github-app-fake.js";
import { managerCall } from "../testing/inbox-asks.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import {
  LINEAR_AND_NOTION_CONNECT,
  linearServer,
  linearTokenOf,
} from "../testing/integration-mcp-fake.js";
import { runSettings } from "./settings-tool.js";
import { runSkills } from "./skills-tool.js";
import { runWorkspaceSetup } from "./workspace-setup-tool.js";

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

const SKILL_SOURCE = "acme/notes";

const SKILL_REPOSITORY = ({ url }: SentToGitHub): Response | undefined => {
  const { pathname } = new URL(url);
  const sha = "a".repeat(40);
  const text = "---\nname: notes\ndescription: Takes notes.\n---\n# Notes\n";
  const file = { type: "file", size: text.length, encoding: "base64" };
  const base = `/repos/${SKILL_SOURCE}`;

  if (pathname === base) {
    return Response.json({
      id: 1,
      name: "notes",
      full_name: SKILL_SOURCE,
      owner: { login: "acme" },
      default_branch: "main",
      private: false,
      updated_at: null,
    });
  }

  if (pathname.startsWith(`${base}/git/ref/`)) {
    return Response.json({ object: { type: "commit", sha } });
  }

  if (pathname.startsWith(`${base}/git/trees/`)) {
    const tree = [{ path: "SKILL.md", type: "blob", mode: "100644", size: text.length }];

    return Response.json({ sha, tree, truncated: false });
  }

  return pathname.startsWith(`${base}/contents/`)
    ? Response.json({ ...file, content: Buffer.from(text).toString("base64") })
    : undefined;
};

const PUBLIC_SERVER_URL = "https://93.184.215.14/mcp";

const keptServer = (name: string) => ({
  id: randomUUID(),
  name,
  url: PUBLIC_SERVER_URL,
  auth: CUSTOM_MCP_AUTH.NONE,
  status: CUSTOM_MCP_STATUS.CONNECTED,
  sealed: undefined,
  tools: [],
  at: new Date(0),
});

const readPlans = Schema.decodeUnknownSync(
  Schema.Struct({
    setting: Schema.Struct({
      value: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  }),
);

const readListed = Schema.decodeUnknownSync(
  Schema.Struct({ settings: Schema.Array(Schema.Struct({ key: Schema.String })) }),
);

const OFFERED_ELSEWHERE = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  allowedAccounts: { domains: [], emails: ["elsewhere@example.com"] },
}));

const readSetup = Schema.decodeUnknownSync(
  Schema.Struct({
    setup: Schema.Struct({
      kind: Schema.String,
      key: Schema.String,
      title: Schema.String,
      change: Schema.optionalKey(
        Schema.Struct({
          from: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
          to: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
        }),
      ),
    }),
  }),
);

it.layer(getTestDB())("the developer's inbox: settings and setup tools", (it) => {
  it.effect("a just-do setting the Manager sets is changed at once and answered done", () =>
    Effect.gen(function* () {
      const { settings, settingNow } = yield* managerOpened;
      const set = yield* settings({ action: "set", key: "soundWhen", value: SOUND_WHEN.ALWAYS });

      assert.deepEqual(readSetup(set).setup, {
        kind: SETUP_RESULT.DONE,
        key: "soundWhen",
        title: "Sounds",
        change: { from: SOUND_WHEN.BACKGROUND, to: SOUND_WHEN.ALWAYS },
      });
      assert.equal(yield* settingNow("soundWhen"), SOUND_WHEN.ALWAYS);
    }),
  );

  it.effect.each([
    {
      outcome: "their Change applies it",
      key: "agentPermissionMode",
      to: AGENT_PERMISSION_MODE.AUTO,
      taken: false,
    },
    {
      outcome: "their Change sets the default effort new agents start on",
      key: SETTINGS_SEARCH_ROW.AGENT_EFFORT,
      to: "low",
      taken: false,
    },
    {
      outcome:
        "a Change whose write fails reopens the card, and the Manager never hears it changed",
      key: SETTINGS_SEARCH_ROW.WORKSPACE_SLUG,
      to: `taken-${randomUUID().slice(0, 8)}`,
      taken: true,
    },
  ])("an ask-tier setting waits on the member's Change in the card it posts: $outcome", (row) =>
    Effect.gen(function* () {
      const { owner, manager, db, message, transcript, settings, settingNow } =
        yield* managerOpened;

      const before = yield* settingNow(row.key);
      const set = yield* settings({ action: "set", key: row.key, value: row.to });
      assert.equal(set.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(set));
      assert.equal(yield* settingNow(row.key), before);

      if (row.taken) {
        const other = yield* openWorkspace(owner);
        yield* db
          .update(organization)
          .set({ slug: String(row.to) })
          .where(eq(organization.id, other));
      }

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

      const pressed = yield* message(itemId, {
        text: "",
        clientKey: randomUUID(),
        answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
      });

      const heard = (yield* transcript()).lines.some((line) => line?.includes(" (was ") === true);

      assert.deepEqual(
        {
          pressed: pressed.status === HOSTED_HTTP_STATUS.OK,
          value: yield* settingNow(row.key),
          open: Option.isSome(yield* readOpenAsk(yield* memberDb(owner), itemId)),
          heard,
        },
        row.taken
          ? { pressed: false, value: before, open: true, heard: false }
          : { pressed: true, value: row.to, open: false, heard: true },
      );
    }),
  );

  it.effect(
    "a turn with several causes still posts a setting's card, which names none to pick",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, settings } = yield* managerOpened;

        const turnId = yield* openRunningTurn(
          { userId: owner, conversationId: manager.conversationId },
          [],
        );

        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId });

        const set = yield* settings({
          action: "set",
          key: "agentPermissionMode",
          value: AGENT_PERMISSION_MODE.AUTO,
        });

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        expect(set.status, JSON.stringify(set)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(cards.length).toBe(1);
      }),
  );

  it.effect("machine commands read each of the member's own machines at its mode now", () =>
    Effect.gen(function* () {
      const { owner, other, task, settings } = yield* managerOpened;
      yield* joinWorkspace(task.workspaceId, other);
      const id = randomUUID();
      yield* registerDevice(owner, { id, name: "Laptop", ...DEVICE_LAYOUT });
      yield* registerDevice(other, { id: randomUUID(), name: "Theirs", ...DEVICE_LAYOUT });

      for (const commandMode of [MACHINE_COMMAND_MODE.ASK, MACHINE_COMMAND_MODE.ALWAYS]) {
        yield* saveCommandDeviceSettings(yield* memberDb(owner), id, {
          commandMode,
          alwaysAllowedApps: [],
        });

        expect(
          yield* settings({ action: "get", key: SETTINGS_SEARCH_ROW.MACHINE_COMMANDS }),
        ).toMatchObject({ setting: { machines: [{ id, name: "Laptop", commandMode }] } });
      }
    }),
  );

  it.effect(
    "Machine commands changes on one Mac, by its owner's Change alone, and another account neither reads nor changes it",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, manager, db, message, settings, run, ask } =
          yield* managerOpened;

        const key = SETTINGS_SEARCH_ROW.MACHINE_COMMANDS;
        const { ASK, ALWAYS, NEVER } = MACHINE_COMMAND_MODE;
        yield* joinWorkspace(task.workspaceId, other);

        const machineOf = (userId: string, name: string, model?: string) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });
            yield* db
              .update(device)
              .set({ model: model ?? null })
              .where(eq(device.id, id));
            yield* saveCommandDeviceSettings(yield* memberDb(userId), id, {
              commandMode: ASK,
              alwaysAllowedApps: [],
            });

            return id;
          });

        const set = (machine?: string, value: string = ALWAYS) =>
          settings(
            machine === undefined
              ? { action: "set", key, value }
              : { action: "set", key, value, machine },
          );

        const without = yield* set();
        const studio = yield* machineOf(owner, "Studio");
        const theirs = yield* machineOf(other, "Theirs");
        const already = yield* set(undefined, ASK);
        const laptop = yield* machineOf(owner, "Laptop");
        const unnamed = yield* set();
        const reached = yield* set(theirs);
        const untaken = yield* set(studio, "sometimes");

        for (const refused of [without, unnamed, reached, untaken]) {
          assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
        }

        assert.ok(
          JSON.stringify(already).includes("Terminal commands on Studio is Ask every time"),
        );
        assert.ok(JSON.stringify(unnamed).includes(laptop));
        assert.ok(!JSON.stringify([unnamed, reached]).includes("Theirs"));

        const modes = Effect.map(commandMachinesOf([owner, other]), (machines) =>
          Object.fromEntries(machines.map((each) => [each.name, each.commandMode])),
        );

        const openAsks = Effect.gen(function* () {
          const items = yield* db
            .select({ id: inboxItem.id })
            .from(inboxItem)
            .where(eq(inboxItem.agentId, manager.id));

          const asks = yield* Effect.forEach(items, ({ id }) =>
            Effect.map(
              Effect.flatMap(memberDb(owner), (own) => readOpenAsk(own, id)),
              (found) =>
                Option.toArray(found).flatMap(({ id: askId, ask }) =>
                  ask.type === INBOX_ASK.SETUP ? [{ itemId: id, askId, ask }] : [],
                ),
            ),
          );

          return asks.flat();
        });

        yield* set("studio");
        yield* set(laptop);
        const posted = yield* openAsks;
        const card = posted.find(({ ask }) => ask.subject === studio) ?? assert.fail("no card");

        assert.equal(posted.length, 2);
        assert.equal(card.ask.title, "Terminal commands on Studio");
        assert.deepEqual(card.ask.change, { from: ASK, to: ALWAYS });
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        const press = (bearer: string) =>
          message(
            card.itemId,
            {
              text: "",
              clientKey: randomUUID(),
              answers: { ask: card.askId, reply: INBOX_REPLY.APPROVED },
            },
            bearer,
          );

        const pressedByOther = yield* press(other);
        assert.notEqual(pressedByOther.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        const confirmedByOther = yield* Effect.result(
          run(
            Effect.flatten(
              confirmedSetupWrite(other, manager.id, card.ask, {
                ask: card.askId,
                reply: INBOX_REPLY.APPROVED,
              }),
            ),
          ),
        );

        assert.ok(Result.isFailure(confirmedByOther));
        assert.equal(confirmedByOther.failure.error, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        yield* set(studio, ALWAYS);
        yield* set(studio, NEVER);
        assert.equal((yield* press(owner)).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* modes, { Studio: ALWAYS, Laptop: ASK, Theirs: ASK });
        assert.deepEqual(
          new Set((yield* openAsks).map(({ ask }) => `${ask.subject} ${ask.change?.to}`)),
          new Set([`${laptop} ${ALWAYS}`, `${studio} ${NEVER}`]),
          "the applied mode's cards settle; the other Mac's and the other mode's still wait",
        );

        const changed = yield* ask(
          request(HOSTED_SERVICE_PATH.MACHINE_CHANGE, owner, {
            method: "POST",
            body: { id: laptop, commandMode: ALWAYS },
          }),
        );

        assert.equal(changed.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          (yield* openAsks).map(({ ask: open }) => open.subject),
          [studio],
          "a change in Settings settles that Mac's card alone",
        );

        const synced = yield* ask(
          request(HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE_SETTINGS, owner, {
            method: "POST",
            body: { deviceId: studio, settings: { commandMode: NEVER, alwaysAllowedApps: [] } },
          }),
        );

        assert.equal(synced.status, HOSTED_HTTP_STATUS.OK, "the Mac syncs a mode picked on it");
        assert.deepEqual(yield* openAsks, []);

        const twin = yield* machineOf(owner, "Laptop", "MacBook Air");
        assert.equal((yield* set("laptop")).status, ACTION_RESULT_STATUS.REJECTED);
        yield* set("Laptop · MacBook Air");
        assert.equal(
          (yield* openAsks).find(({ ask }) => ask.subject === twin)?.ask.title,
          "Terminal commands on Laptop · MacBook Air",
          "Macs of one name are told apart by model",
        );
      }),
  );

  it.effect("a hand-off card names the Settings place it opens and the Manager's workspace", () =>
    Effect.gen(function* () {
      const { owner, manager, db, settings } = yield* managerOpened;

      yield* settings({ action: "set", key: SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES });

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const { ask } = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));

      assert.deepEqual(ask.type === INBOX_ASK.SETUP ? ask.destination : undefined, {
        page: "environment",
        anchor: "environment-variables",
        workspaceId: manager.organizationId,
      });
    }),
  );

  it.effect("a skill the Manager removes stays until the member presses Remove on its card", () =>
    Effect.gen(function* () {
      const { owner, manager, db, message, run, transcript } = yield* managerOpened;

      const installed = yield* installSkill(yield* memberDb(owner), {
        owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
        name: "release-notes",
        description: "Does release notes.",
        userInvocable: true,
        source: { type: INSTALLED_SKILL_SOURCE.TEXT },
        files: [
          {
            path: "SKILL.md",
            bytes: new TextEncoder().encode("---\nname: release-notes\n---\n# Notes\n"),
          },
        ],
      });

      const id = Option.getOrThrow(installed).id;

      const skills = (input: WireBoundaryInput) =>
        run(
          runSkills(managerCall(manager), unparsedWire(input), () =>
            assert.fail("the sandbox was opened"),
          ),
        );

      const listedNames = Effect.map(skills({ action: "list" }), (answered) =>
        JSON.stringify(answered).includes(id),
      );

      const asked = yield* skills({ action: "remove", id });
      assert.equal(asked.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(asked));
      const before = yield* listedNames;

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;
      yield* queueAgentMessage(owner, manager.id, { id: randomUUID(), text: "Then tidy up." });
      yield* pauseAgentQueue(manager.id, QUEUE_PAUSE.STOPPED);
      const pausedBefore = (yield* agentQueueNow(manager.id)).paused?.because;

      yield* message(itemId, {
        text: "",
        clientKey: randomUUID(),
        answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
      });

      const heard = (yield* transcript()).lines;

      assert.deepEqual(
        {
          listed: [before, yield* listedNames],
          heard: heard.some((line) => line?.includes(" removed release-notes.") === true),
          rawKey: heard.some((line) => line?.includes(SKILL_SETUP_KEY.REMOVE) === true),
          paused: [pausedBefore, (yield* agentQueueNow(manager.id)).paused?.because],
        },
        {
          listed: [true, false],
          heard: true,
          rawKey: false,
          paused: [QUEUE_PAUSE.STOPPED, undefined],
        },
      );
    }),
  );

  it.effect(
    "the setup tool's remove member posts a card, and only the owner's press removes them",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, message, transcript, run } = yield* managerOpened;
        yield* joinWorkspace(manager.organizationId, other);

        const memberNow = Effect.map(
          db
            .select({ id: member.id })
            .from(member)
            .where(
              and(eq(member.userId, other), eq(member.organizationId, manager.organizationId)),
            ),
          (rows) => rows.length === 1,
        );

        const posted = yield* run(
          runWorkspaceSetup(
            managerCall(manager),
            unparsedWire({ action: "remove", subject: "members", id: other }),
            () => assert.fail("the sandbox was opened"),
          ),
        );

        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        const before = yield* memberNow;

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no card was posted");
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

        const pressed = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.deepEqual(
          {
            before,
            pressed: pressed.status,
            after: yield* memberNow,
            heard: (yield* transcript()).lines.some((line) => line?.includes(" removed ")),
          },
          { before: true, pressed: HOSTED_HTTP_STATUS.OK, after: false, heard: true },
        );
      }),
  );

  it.effect(
    "a setup card a member asks for is built from their own account and applies to it, and an admin-only one goes to an admin",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, message, run, settings } = yield* managerOpened;
        const { organizationId } = manager;
        yield* joinWorkspace(organizationId, other);

        const turnId = yield* openRunningTurn(
          { userId: owner, conversationId: manager.conversationId },
          [],
        );

        const newest = new Date((yield* Clock.currentTimeMillis) + 1_000);
        yield* db
          .update(turns)
          .set({ queuedAt: newest, startedAt: newest })
          .where(eq(turns.id, turnId));
        yield* takeChatLine(manager, { member: other, chatId: "a1a1a1a1", turnId });

        const unopened = () => assert.fail("the sandbox was opened");

        const skills = (input: WireBoundaryInput) =>
          run(
            runSkills(managerCall(manager), unparsedWire(input), unopened).pipe(
              Effect.provide(githubReaching([], undefined, {}, SKILL_REPOSITORY).layer),
            ),
          );

        const setup = (input: WireBoundaryInput) =>
          run(runWorkspaceSetup(managerCall(manager), unparsedWire(input), unopened));

        const openTo = (key: string) =>
          Effect.gen(function* () {
            const theirs = yield* readOpenSetupAsks(other, key, organizationId);
            const owners = yield* readOpenSetupAsks(owner, key, organizationId);

            return { asker: theirs.length, owner: owners.length };
          });

        const accepted = (answer: { readonly status?: WireValue }) =>
          assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));

        const key = "agentPermissionMode";
        accepted(yield* settings({ action: "set", key, value: AGENT_PERMISSION_MODE.AUTO }));
        expect(yield* openTo(key)).toEqual({ asker: 1, owner: 0 });

        const [card] = yield* readOpenSetupAsks(other, key, organizationId);
        assert.ok(card !== undefined);

        const pressed = yield* message(
          card.itemId,
          {
            text: "",
            clientKey: randomUUID(),
            answers: { ask: card.askId, reply: INBOX_REPLY.APPROVED },
          },
          other,
        );

        assert.equal(pressed.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(pressed.body));

        const modeOf = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (own) =>
              run(readOwnPreferences(accountProcedureSeams(), own, organizationId)),
            ),
            ({ agentPermissionMode }) => agentPermissionMode,
          );

        expect(yield* modeOf(other)).toBe(AGENT_PERMISSION_MODE.AUTO);
        expect(yield* modeOf(owner)).not.toBe(AGENT_PERMISSION_MODE.AUTO);

        const source = `https://github.com/${SKILL_SOURCE}/tree/main/skills/notes`;
        accepted(yield* skills({ action: "install", source }));
        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_PERSONAL)).toEqual({ asker: 1, owner: 0 });

        const forAll = yield* skills({
          action: "install",
          source,
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
        });

        accepted(forAll);
        expect(forAll).toMatchObject({ to: expect.stringContaining(owner) });

        const skillOf = (
          name: string,
          scope: typeof INSTALLED_SKILL_SCOPE.PERSONAL | "workspace",
        ) =>
          Effect.gen(function* () {
            const installed = yield* installSkill(yield* memberDb(owner), {
              owner:
                scope === INSTALLED_SKILL_SCOPE.PERSONAL ? { scope } : { scope, organizationId },
              name,
              description: "Does it.",
              userInvocable: true,
              source: { type: INSTALLED_SKILL_SOURCE.TEXT },
              files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(`# ${name}\n`) }],
            });

            return Option.getOrThrow(installed).id;
          });

        const owners = yield* skillOf("owners-own", INSTALLED_SKILL_SCOPE.PERSONAL);
        const refused = yield* skills({ action: "remove", id: owners });
        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));

        const shared = yield* skillOf("team-style", INSTALLED_SKILL_SCOPE.WORKSPACE);
        accepted(yield* skills({ action: "remove", id: shared }));

        accepted(yield* setup({ action: "add", subject: "environment" }));
        accepted(
          yield* setup({
            action: "change",
            subject: "members",
            id: other,
            role: WORKSPACE_ROLE.ADMIN,
          }),
        );
        accepted(yield* setup({ action: "remove", subject: "members", id: other }));
        accepted(
          yield* settings({
            action: "set",
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            value: "Renamed",
          }),
        );

        for (const adminOnly of [
          SKILL_SETUP_KEY.INSTALL_WORKSPACE,
          SKILL_SETUP_KEY.REMOVE,
          SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES,
          WORKSPACE_SETUP_KEY.MEMBER_ROLE,
          WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
          SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
        ]) {
          expect(yield* openTo(adminOnly), adminOnly).toEqual({ asker: 0, owner: 1 });
        }

        yield* db.delete(account).where(eq(account.userId, other));

        for (const scope of Object.values(INSTALLED_SKILL_SCOPE)) {
          expect(
            yield* skills({ action: "install", source, scope }),
            "a source only the owner reads makes no card for the member who asked",
          ).toMatchObject({ reason: expect.stringContaining("the source could not be read") });
        }

        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_PERSONAL)).toEqual({ asker: 1, owner: 0 });
        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_WORKSPACE)).toEqual({ asker: 0, owner: 1 });

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(and(eq(member.userId, other), eq(member.organizationId, organizationId)));

        accepted(yield* setup({ action: "add", subject: "environment" }));
        expect(yield* openTo(SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES)).toEqual({
          asker: 1,
          owner: 1,
        });

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.MEMBER })
          .where(and(eq(member.userId, owner), eq(member.organizationId, organizationId)));

        const unasked = yield* setup({
          action: "add",
          subject: "environment",
          fromMessage: "none",
        });

        accepted(unasked);
        expect(unasked).toMatchObject({ to: expect.stringContaining(other) });
      }),
  );

  it.effect("the setup tool answers the integration tools the member's own MCP already read", () =>
    Effect.gen(function* () {
      const { owner, manager, run } = yield* managerOpened;
      const account = { organizationId: manager.organizationId, userId: owner };
      const state = randomUUID();
      yield* beginIntegrationSignIn(account, firstIntegrationAccount(owner, LINEAR), state);
      yield* completeIntegrationSignIn(account, LINEAR, state);

      const read = yield* run(
        listIntegrationToolsAsMember(account, LINEAR, LINEAR).pipe(
          Effect.provide([
            LINEAR_AND_NOTION_CONNECT,
            linearServer(linearTokenOf(owner), { calls: [], bearers: [] }),
          ]),
        ),
      );

      const listed = yield* run(
        runWorkspaceSetup(
          managerCall(manager),
          unparsedWire({ action: "list", subject: "integration-tools", id: LINEAR }),
          () => assert.fail("the sandbox was opened"),
        ).pipe(Effect.provide([LINEAR_AND_NOTION_CONNECT, noNetwork])),
      );

      expect(read).toHaveProperty("tools.0.name");
      expect(listed).toMatchObject(read);
    }),
  );

  it.effect("the setup tool's server list never hands the model a server's address", () =>
    Effect.gen(function* () {
      const { owner, manager, run } = yield* managerOpened;

      yield* addCustomMcpServer(
        { organizationId: manager.organizationId, userId: owner },
        {
          id: randomUUID(),
          name: "Docs",
          url: "https://mcp.example.com/sse?key=held-in-the-address",
          auth: CUSTOM_MCP_AUTH.NONE,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          sealed: undefined,
          tools: [],
          at: new Date(0),
        },
      );

      const listed = JSON.stringify(
        yield* run(
          runWorkspaceSetup(
            managerCall(manager),
            unparsedWire({ action: "list", subject: "mcp-servers" }),
            () => assert.fail("the sandbox was opened"),
          ),
        ),
      );

      assert.deepEqual(
        [listed.includes("Docs"), listed.includes("mcp.example.com")],
        [true, false],
      );
    }),
  );

  it.effect(
    "a named MCP server waits on a card that proposes it, saved nowhere, whoever else keeps the name",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, run } = yield* managerOpened;
        const { organizationId } = manager;
        const proposal = { name: "docs-search", url: PUBLIC_SERVER_URL };

        yield* joinWorkspace(organizationId, other);
        yield* addCustomMcpServer({ organizationId, userId: other }, keptServer(proposal.name));

        const added = yield* run(
          runWorkspaceSetup(
            managerCall(manager),
            unparsedWire({ action: "add", subject: "mcp-servers", ...proposal }),
            () => assert.fail("the sandbox was opened"),
          ),
        );

        assert.equal(added.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(added));

        const [card] = yield* readOpenSetupAsks(
          owner,
          SETTINGS_PAGE.CONNECTED_ACCOUNTS,
          organizationId,
        );

        assert.ok(card !== undefined);
        const { ask } = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), card.itemId));
        assert.ok(ask.type === INBOX_ASK.SETUP);
        expect(ask).toMatchObject({
          card: SETUP_CARD.HAND_OFF,
          title: "Add docs-search",
          subject: "docs-search",
          facts: [{ label: "Server", words: PUBLIC_SERVER_URL }],
        });
        assert.deepEqual(customMcpSetupProposalOf(ask), proposal);
        assert.deepEqual(yield* listCustomMcpServers({ organizationId, userId: owner }), []);
      }),
  );

  it.effect.each([
    { why: "no url", input: { name: "wiki" }, reason: "url with name" },
    { why: "no name", input: { url: PUBLIC_SERVER_URL }, reason: "name with url" },
    {
      why: "a name it cannot take",
      input: { name: "My Wiki", url: PUBLIC_SERVER_URL },
      reason: "the name must be",
    },
    {
      why: "an address that is not https",
      input: { name: "wiki", url: "http://93.184.215.14/mcp" },
      reason: "must be https",
    },
    {
      why: "a query in its address",
      input: { name: "wiki", url: `${PUBLIC_SERVER_URL}?password=fixture` },
      reason: "Call add without name and url",
    },
    {
      why: "a token in its address's path",
      input: { name: "wiki", url: `${PUBLIC_SERVER_URL}/${"Ab1".repeat(12)}` },
      reason: "Call add without name and url",
    },
    {
      why: "a private address",
      input: { name: "wiki", url: "https://10.0.0.7/mcp" },
      reason: "private, loopback",
    },
    {
      why: "a name the member already keeps",
      input: { name: "tracker", url: PUBLIC_SERVER_URL },
      reason: "already keeps",
    },
  ])("an MCP server proposed with $why is refused and posts no card", ({ input, reason }) =>
    Effect.gen(function* () {
      const { owner, manager, run } = yield* managerOpened;
      const theirs = { organizationId: manager.organizationId, userId: owner };
      yield* addCustomMcpServer(theirs, keptServer("tracker"));

      const refused = yield* run(
        runWorkspaceSetup(
          managerCall(manager),
          unparsedWire({ action: "add", subject: "mcp-servers", ...input }),
          () => assert.fail("the sandbox was opened"),
        ),
      );

      expect(refused).toMatchObject({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: expect.stringContaining(reason),
      });
      assert.deepEqual(
        yield* readOpenSetupAsks(owner, SETTINGS_PAGE.CONNECTED_ACCOUNTS, manager.organizationId),
        [],
      );
      assert.equal((yield* listCustomMcpServers(theirs)).length, 1);
    }),
  );

  it.effect(
    "an integration not offered to the member's account is left out of list, and its set posts no Connect card",
    () =>
      Effect.gen(function* () {
        const { manager, db, settings } = yield* managerOpened;
        const listed = readListed(yield* settings({ action: "list" }, OFFERED_ELSEWHERE));
        const set = yield* settings({ action: "set", key: "gmail" }, OFFERED_ELSEWHERE);

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          {
            listed: listed.settings.some((setting) => setting.key === "gmail"),
            set: readSetup(set).setup.kind,
            cards: cards.length,
          },
          { listed: false, set: SETUP_RESULT.CANT, cards: 0 },
        );
      }),
  );

  it.effect(
    "a Connect card's reason that names its integration replaces the generic line, and one that does not is refused",
    () =>
      Effect.gen(function* () {
        const { manager, db, settings } = yield* managerOpened;
        const reason = "Connect Gmail and I'll watch your inbox for the invite replies.";
        const unnamed = yield* settings({ action: "set", key: "gmail", reason: "  " });
        assert.equal(unnamed.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(unnamed));
        const set = yield* settings({ action: "set", key: "gmail", reason });
        assert.equal(set.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(set));

        const posted = yield* db
          .select({ text: inboxMessage.text, ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          posted.map(({ text, ask }) => ({ text, ask: { ...ask, destination: undefined } })),
          [
            {
              text: reason,
              ask: {
                type: INBOX_ASK.SETUP,
                card: SETUP_CARD.CONNECT,
                key: "gmail",
                title: "Connect Gmail",
                status: INBOX_ASK_STATUS.OPEN,
                destination: undefined,
              },
            },
          ],
        );
      }),
  );

  it.effect(
    "a second Connect card for an integration whose card the same Manager still has open posts nothing, while another integration's, or one only another agent's card asks for, still posts",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask, manager, db, settings } = yield* managerOpened;
        yield* settings({ action: "set", key: "linear" });
        const again = yield* settings({ action: "set", key: "linear" });
        yield* settings({ action: "set", key: "sentry" });
        const other = (yield* startedAgent(owner, task.id, ask)).agent;

        yield* db
          .update(inboxItem)
          .set({ agentId: other.id })
          .where(eq(inboxItem.agentId, manager.id));

        yield* settings({ action: "set", key: "linear" });

        const posted = yield* db
          .select({ agentId: inboxItem.agentId, ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId));

        const keysOf = (agentId: string) =>
          posted
            .filter((row) => row.agentId === agentId)
            .map(({ ask }) => (ask !== null && "key" in ask ? ask.key : null))
            .toSorted();

        expect({
          again: again.status,
          other: keysOf(other.id),
          manager: keysOf(manager.id),
        }).toEqual({
          again: ACTION_RESULT_STATUS.ACCEPTED,
          other: ["linear", "sentry"],
          manager: ["linear"],
        });
      }),
  );

  it.effect("a never-tier setting, or one above the member's role, is answered can't-here", () =>
    Effect.gen(function* () {
      const { owner, manager, db, settings } = yield* managerOpened;
      const never = yield* settings({ action: "set", key: SETTINGS_SEARCH_ROW.DELETE_ACCOUNT });

      yield* db
        .update(member)
        .set({ role: WORKSPACE_ROLE.MEMBER })
        .where(and(eq(member.userId, owner), eq(member.organizationId, manager.organizationId)));

      const above = yield* settings({
        action: "set",
        key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
        value: "Renamed",
      });

      assert.deepEqual(
        [readSetup(never).setup.kind, readSetup(above).setup.kind],
        [SETUP_RESULT.CANT, SETUP_RESULT.CANT],
      );
    }),
  );

  it.effect(
    "plan usage answers a Manager and a coding agent the member's own plans, paused ones too, refreshed where it can be, and nothing of their credentials, while only a Manager pauses one, and only the asker's",
    () =>
      Effect.gen(function* () {
        const inbox = yield* openInbox();
        const { owner } = inbox;
        const agent = Option.getOrThrow(yield* readAgent(owner, inbox.agent.id));
        const workspaceId = agent.organizationId;
        const db = yield* Database;
        const other = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, other);
        const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));
        const heardAt = new Date(now - Duration.toMillis(Duration.hours(1)));

        const savePlan = (userId: string, label: string, forAgents = true) =>
          Effect.gen(function* () {
            const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;
            const kind = PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN;
            const key = Redacted.make(`sk-ant-oat01-${label}-secret`);
            yield* saveProviderKey({
              userId,
              workspaceId,
              provider,
              kind,
              sealed: sealProviderKey(ring, { userId, provider, kind }, key),
              hint: `hint-of-${label}`,
              fastAccess: null,
              now: heardAt,
              placement: { add: true, label },
            });
            yield* db
              .update(accountProviderKey)
              .set({
                accountEmail: `${label}@plans.test`,
                forAgents,
                usageWindows: [{ usedPercent: 40, windowMins: 300, resetsAt }],
                usageHeardAt: heardAt,
                stopAtPercent: 80,
                resetCredits: { count: 2, credits: [{ id: `credit-of-${label}` }] },
              })
              .where(
                and(eq(accountProviderKey.userId, userId), eq(accountProviderKey.label, label)),
              );
          });

        yield* savePlan(owner, "answered");
        yield* savePlan(owner, "unreachable");
        yield* savePlan(owner, "withheld", false);
        yield* savePlan(other, "theirs");

        const network = recordingHttpClient((request) =>
          request.authorization?.includes("-unreachable-") === false
            ? new Response("{}", {
                status: HTTP_STATUS.OK,
                headers: {
                  "anthropic-ratelimit-unified-5h-utilization": "0.5",
                  "anthropic-ratelimit-unified-5h-reset": String(resetsAt / 1000),
                },
              })
            : new Response("", { status: HTTP_STATUS.SERVER_ERROR }),
        );

        const settings = (caller: Agent, input: WireBoundaryInput) =>
          inbox.run(
            runSettings(managerCall(caller), unparsedWire(input), () =>
              assert.fail("the sandbox was opened"),
            ).pipe(Effect.provide([OFFERED_EVERY_ACCOUNT, network.layer])),
          );

        const key = SETTINGS_SEARCH_ROW.PLAN_USAGE;
        const row = { key, label: "Plan usage", page: "Agents", tier: SETTING_TIER.JUST_DO };
        const got = yield* settings(agent, { action: "get", key });
        const { value } = readPlans(got).setting;

        const inWorkspace = eq(accountProviderKey.organizationId, workspaceId);

        const held = new Map(
          (yield* db.select().from(accountProviderKey).where(inWorkspace)).map(({ label, id }) => [
            label,
            id,
          ]),
        );

        const plan = (label: string, usedPercent: number, usageHeardAt: number) => ({
          id: held.get(label),
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          label,
          accountEmail: `${label}@plans.test`,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          forAgents: true,
          stopAtPercent: 80,
          usageWindows: [
            { usedPercent, windowMins: 300, resetsAt: new Date(resetsAt).toISOString() },
          ],
          usageHeardAt: new Date(usageHeardAt).toISOString(),
          resetCredits: 2,
        });

        expect(
          value.filter((each) => each.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
        ).toStrictEqual([
          plan("answered", 50, now),
          { ...plan("unreachable", 40, heardAt.getTime()), status: PROVIDER_KEY_STATUS.UNVERIFIED },
          { ...plan("withheld", 50, now), forAgents: false },
        ]);

        const said = JSON.stringify(got);

        const rows = yield* db
          .select()
          .from(accountProviderKey)
          .where(eq(accountProviderKey.organizationId, workspaceId));

        const secrets = rows.flatMap((each) => [each.sealedKey, each.sealedDataKey, each.hint]);
        expect(secrets.filter((secret) => said.includes(secret))).toEqual([]);
        expect(said).not.toMatch(/sealed|keyVersion|hint|secret|credit-of-|theirs/u);

        assert.deepEqual(yield* settings(agent, { action: "list" }), {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          settings: [row],
        });

        const refused = yield* settings(agent, { action: "get", key: "soundWhen" });
        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
        const unset = yield* settings(agent, { action: "set", key: "soundWhen", value: "always" });
        assert.equal(unset.status, ACTION_RESULT_STATUS.REJECTED);

        yield* madeManagerInPlace(agent.id);
        const manager = Option.getOrThrow(yield* readAgent(owner, agent.id));
        assert.deepEqual(
          readPlans(yield* settings(manager, { action: "get", key })).setting.value,
          value,
        );
        expect(yield* settings(manager, { action: "list" })).toMatchObject({
          settings: expect.arrayContaining([row, expect.objectContaining({ key: "soundWhen" })]),
        });

        const seenIn = (caller: Agent, askers: readonly TestLineSender[]) =>
          Effect.gen(function* () {
            yield* db
              .update(turns)
              .set({ status: TURN_STATUS.SETTLED, startedAt: new Date(0), queuedAt: new Date(0) })
              .where(eq(turns.conversationId, caller.conversationId));
            yield* openRunningTurn(
              { userId: caller.userId, conversationId: caller.conversationId },
              askers,
            );
            const answered = yield* settings(caller, { action: "get", key });

            return answered.status === ACTION_RESULT_STATUS.ACCEPTED
              ? readPlans(answered).setting.value.flatMap((each) => each.label ?? [])
              : answered.status;
          });

        const theirs = { member: other };
        const own = { member: owner };

        for (const caller of [agent, manager]) {
          expect({
            teammate: yield* seenIn(caller, [theirs]),
            owner: yield* seenIn(caller, [own, own]),
            joined: yield* seenIn(caller, [own, theirs]),
            slackGuest: yield* seenIn(caller, [{ slack: "Hunter" }]),
            nobody: yield* seenIn(caller, []),
          }).toEqual({
            teammate: ["theirs"],
            owner: ["answered", "unreachable", "withheld"],
            joined: ACTION_RESULT_STATUS.REJECTED,
            slackGuest: ACTION_RESULT_STATUS.REJECTED,
            nobody: ["answered", "unreachable", "withheld"],
          });
        }

        const seenWithNextQueued = (asker: readonly TestLineSender[]) =>
          Effect.gen(function* () {
            yield* seenIn(manager, asker);

            const next = yield* openRunningTurn(
              { userId: manager.userId, conversationId: manager.conversationId },
              [theirs],
            );

            yield* db
              .update(turns)
              .set({ status: TURN_STATUS.QUEUED, startedAt: null })
              .where(eq(turns.id, next));

            return (yield* settings(manager, { action: "get", key })).status;
          });

        expect([
          yield* seenWithNextQueued([own]),
          yield* seenWithNextQueued([]),
          yield* seenWithNextQueued([theirs]),
        ]).toEqual([
          ACTION_RESULT_STATUS.REJECTED,
          ACTION_RESULT_STATUS.REJECTED,
          ACTION_RESULT_STATUS.ACCEPTED,
        ]);

        yield* takeChatLine(manager, { member: other, chatId: "a1a1a1a1", turnId: null });

        const asked = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "a1a1a1a1" },
          requesterUserId: other,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId: asked, how: ORIGIN_LINK_HOW.INHERITED },
        ]);
        expect(yield* seenIn(agent, [{ agent: manager.id }])).toEqual(["theirs"]);

        const pausedNow = Effect.map(
          db
            .select({ label: accountProviderKey.label })
            .from(accountProviderKey)
            .where(and(inWorkspace, eq(accountProviderKey.forAgents, false))),
          (paused) => paused.map(({ label }) => label).toSorted(),
        );

        const set = (caller: Agent, plan: string | undefined, value: string = PLAN_USE.PAUSED) =>
          settings(caller, { action: "set", key, value, ...(plan !== undefined && { plan }) });

        yield* seenIn(manager, [own]);

        for (const answer of [
          yield* set(agent, "answered"),
          yield* set(manager, undefined),
          yield* set(manager, PROVIDER_KEY_PROVIDER.ANTHROPIC),
          yield* set(manager, "theirs"),
          yield* set(manager, held.get("theirs")),
          yield* set(manager, "answered", "off"),
        ]) {
          assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED);
          expect(JSON.stringify(answer)).not.toContain(held.get("theirs"));
        }

        expect(yield* pausedNow).toEqual(["withheld"]);

        expect(yield* set(manager, "Answered")).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          setup: {
            kind: SETUP_RESULT.DONE,
            key,
            title: "answered",
            subject: held.get("answered"),
            change: { from: PLAN_USE.ACTIVE, to: PLAN_USE.PAUSED },
          },
        });
        expect(yield* pausedNow).toEqual(["answered", "withheld"]);
        expect(yield* set(manager, held.get("answered"))).toMatchObject({
          already: "answered is Paused.",
        });

        yield* set(manager, held.get("answered"), PLAN_USE.ACTIVE);
        expect(yield* pausedNow).toEqual(["withheld"]);

        yield* seenIn(manager, [own, theirs]);
        const joined = yield* set(manager, "answered");
        assert.equal(joined.status, ACTION_RESULT_STATUS.REJECTED);

        yield* seenIn(manager, [theirs]);
        yield* set(manager, PROVIDER_KEY_PROVIDER.ANTHROPIC);
        expect(yield* pausedNow).toEqual(["theirs", "withheld"]);

        yield* db
          .update(accountProviderKey)
          .set({ label: null })
          .where(and(inWorkspace, eq(accountProviderKey.label, "theirs")));
        yield* set(manager, "theirs@plans.test", PLAN_USE.ACTIVE);
        expect(yield* pausedNow).toEqual(["withheld"]);
      }),
  );

  it.effect(
    "loosening workingStyle posts a confirm card, while tightening applies at once with Done",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, message, settings, settingNow } = yield* managerOpened;

        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);

        const loosen = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.AUTONOMOUS,
        });

        assert.equal(loosen.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no confirm card was posted");
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

        const approved = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.equal(approved.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.AUTONOMOUS);

        const tighten = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.BALANCED,
        });

        assert.deepEqual(readSetup(tighten).setup, {
          kind: SETUP_RESULT.DONE,
          key: "workingStyle",
          title: "Working style",
          change: { from: WORKING_STYLE.AUTONOMOUS, to: WORKING_STYLE.BALANCED },
        });
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.BALANCED);

        const tightenMore = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.CHECK_WITH_ME,
        });

        assert.deepEqual(readSetup(tightenMore).setup, {
          kind: SETUP_RESULT.DONE,
          key: "workingStyle",
          title: "Working style",
          change: { from: WORKING_STYLE.BALANCED, to: WORKING_STYLE.CHECK_WITH_ME },
        });
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);
      }),
  );
});
