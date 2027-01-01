import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE, CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { LIVE_VOICE } from "@repo/features/voices";
import { SOUND_WHEN_LIST, WORKING_STYLE } from "@repo/settings";
import { SANDBOX_VCPUS } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { describe, test } from "vitest";
import { Database } from "../core/query.js";
import {
  jsonMerged,
  MemberPreferencesSchema,
  OrganizationSettingsSchema,
  UserPreferencesSchema,
} from "../preferences-json.js";
import { organization, user } from "../schemas/auth.js";
import { TOPIC } from "../sync/notification.js";
import { expectTopicsFire, getTestDB, openAccount, openWorkspace } from "../testing/index.js";

const AT = "2026-12-31T12:00:00.000Z";

const MEMBER = {
  agentModel: "anthropic/claude-opus-5.6",
  agentEffort: "medium",
  agentContextWindow: CONTEXT_WINDOW.STANDARD,
  agentPermissionMode: AGENT_PERMISSION_MODE.AUTO,
  workingStyle: WORKING_STYLE.BALANCED,
  voice: LIVE_VOICE.MARIN,
  updatedAt: AT,
};

const USER = {
  ...MEMBER,
  soundWhen: SOUND_WHEN_LIST[0],
  setupFinished: true,
  introsSeen: '["inbox"]',
  diffLayout: "split",
  chaptersModel: CHAPTERS_MODEL.OPUS,
  experiments: { "inbox-views": true, "a-retired-one": false },
  runsOnMachine: AGENT_MACHINE.VERCEL,
  runsOnDeviceId: null,
  allowedCommands: [
    {
      id: "0f0e0d0c-0b0a-4908-8706-050403020101",
      prefix: ["git", "push"],
      agentId: null,
      createdAt: AT,
    },
  ],
  viewChoices: {
    account: { [VIEW_CHOICE_KEY.FIND_DETAILS]: { id: "choice-1", value: false, updatedAt: AT } },
    workspaces: {
      acme: {
        [VIEW_CHOICE_KEY.TASKS_FILTER]: {
          id: "choice-2",
          value: { assignee: [null] },
          updatedAt: AT,
        },
      },
    },
  },
};

const SETTINGS = { sandboxSize: { vcpus: SANDBOX_VCPUS.FOUR, updatedAt: AT } };

describe.each([
  ["user.preferences", UserPreferencesSchema, USER, "workingStyle"],
  ["member.preferences", MemberPreferencesSchema, MEMBER, "workingStyle"],
  ["organization.settings", OrganizationSettingsSchema, SETTINGS, "sandboxSize"],
] as const)("%s", (_name, schema: Schema.Codec<object, object>, full, field) => {
  const decode = Schema.decodeUnknownSync(schema);
  const encode = Schema.encodeUnknownSync(schema);

  test("reads an empty object, and round-trips a full one", () => {
    assert.deepEqual(decode({}), {});
    assert.deepEqual(encode(decode(full)), full);
  });

  test("reads past a key it does not know and a value it cannot read, keeping the rest", () => {
    const { [field]: _dropped, ...rest } = Object.fromEntries(Object.entries(full));

    assert.deepEqual(encode(decode({ ...full, fromANewerBuild: 1 })), full);
    assert.deepEqual(encode(decode({ ...full, [field]: "from-a-newer-build" })), rest);
  });

  test("refuses to write a value it does not know, or to read what is no object", () => {
    assert.throws(() => encode({ [field]: "unknown" }));
    assert.throws(() => decode([]));
  });
});

test("an unreadable view choice or experiment is dropped without its siblings, and never written", () => {
  const unreadable = { id: "choice-3", value: true, updatedAt: "from-a-newer-build" };
  const { account, workspaces } = USER.viewChoices;

  const stored = {
    ...USER,
    experiments: { ...USER.experiments, unreadable: "on" },
    viewChoices: {
      account: { ...account, unreadable },
      workspaces: { acme: { ...workspaces.acme, unreadable }, globex: [] },
    },
  };

  const read = Schema.decodeUnknownSync(UserPreferencesSchema)(stored);

  assert.deepEqual(Schema.encodeSync(UserPreferencesSchema)(read), USER);
  assert.throws(() =>
    Schema.encodeUnknownSync(UserPreferencesSchema)({ viewChoices: { account: { unreadable } } }),
  );
});

test.each([
  ["no words", { prefix: [] }],
  ["too many words", { prefix: Array(9).fill("a") }],
  ["no uuid", { id: "one" }],
  ["no date", { createdAt: "soon" }],
])("refuses to write an allowed command with %s, and reads the list as unset", (_name, wrong) => {
  const stored = { allowedCommands: [{ ...USER.allowedCommands[0], ...wrong }] };

  assert.throws(() => Schema.encodeUnknownSync(UserPreferencesSchema)(stored));
  assert.deepEqual(Schema.decodeUnknownSync(UserPreferencesSchema)(stored), {});
});

it.layer(getTestDB())("the stored columns", (it) => {
  it.effect("start empty, and a merge keeps every key it does not name", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const other = yield* openAccount;

      const merge = (path: readonly string[], keys: Parameters<typeof jsonMerged>[2]) =>
        Database.use((db) =>
          db
            .update(user)
            .set({ preferences: jsonMerged(user.preferences, path, keys) })
            .where(eq(user.id, ada)),
        );

      const stored = (id: string) =>
        Database.use((db) =>
          db.select({ preferences: user.preferences }).from(user).where(eq(user.id, id)),
        );

      assert.deepEqual(yield* stored(ada), [{ preferences: {} }]);
      yield* merge([], { fromANewerBuild: 1, inbox: true });
      yield* merge([], { inbox: false });
      yield* merge(["viewChoices", "workspaces", "acme"], { first: 1 });
      yield* merge(["viewChoices", "workspaces", "acme"], { second: 2 });

      assert.deepEqual(yield* stored(ada), [
        {
          preferences: {
            fromANewerBuild: 1,
            inbox: false,
            viewChoices: { workspaces: { acme: { first: 1, second: 2 } } },
          },
        },
      ]);
      assert.deepEqual(yield* stored(other), [{ preferences: {} }]);
    }),
  );

  it.effect("tell only the account of its preferences, and the workspace of its settings", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const ada = yield* openAccount;
      const acme = yield* openWorkspace(ada);

      yield* expectTopicsFire(
        client`update "user" set preferences = '{"inbox":true}' where id = ${ada}`,
        [[TOPIC.ACCOUNT, ada]],
      );
      yield* expectTopicsFire(
        client`update member set preferences = '{"voice":"marin"}' where user_id = ${ada}`,
        [[TOPIC.ACCOUNT, ada]],
      );
      yield* expectTopicsFire(client`update "user" set name = 'Ada' where id = ${ada}`, [
        [TOPIC.ACCOUNT, ada],
        [TOPIC.WORKSPACE, acme],
        [TOPIC.WORKSPACE_PEOPLE, acme],
      ]);
      yield* expectTopicsFire(
        Database.use((db) =>
          db
            .update(organization)
            .set({ settings: sql`'{"sandboxSize":{}}'::jsonb` })
            .where(eq(organization.id, acme)),
        ),
        [[TOPIC.WORKSPACE, acme]],
      );
    }),
  );
});
