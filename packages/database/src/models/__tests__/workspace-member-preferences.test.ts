import { expect, it } from "@effect/vitest";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { LIVE_VOICE } from "@repo/features/voices";
import { WORKING_STYLE } from "@repo/settings";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { member as memberTable, user } from "../../schemas/auth.js";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  migrationStatements,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import { readMemberPreferences, writeMemberPreferences } from "../account-store.js";

const MIGRATION = "20261231180224_member_preferences_backfill";

const storedPreferences = (organizationId: string, userId: string) =>
  Effect.gen(function* () {
    const [row] = yield* (yield* Database)
      .select({ preferences: memberTable.preferences })
      .from(memberTable)
      .where(and(eq(memberTable.organizationId, organizationId), eq(memberTable.userId, userId)));

    return row?.preferences;
  });

const OPUS = { model: "anthropic/claude-opus-5.5", effort: "high" };

it.layer(getTestDB())("a member's agent preferences across their workspaces", (it) => {
  it.effect("are copied from the workspace they were last active in when they join another", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const home = yield* openWorkspace(member);
      yield* TestClock.adjust("1 second");
      const team = yield* openWorkspace(yield* openAccount);

      yield* writeMemberPreferences(yield* memberDb(member), home, {
        agent: OPUS,
        workingStyle: WORKING_STYLE.AUTONOMOUS,
      });
      yield* joinWorkspace(team, member);

      const joined = yield* readMemberPreferences(yield* memberDb(member), team);

      expect(joined?.agent).toEqual(OPUS);
      expect(joined?.preferences.workingStyle).toBe(WORKING_STYLE.AUTONOMOUS);
    }),
  );

  it.effect(
    "are taken from the account's own preferences when it is the member's first workspace",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        yield* Database.use((db) =>
          db
            .update(user)
            .set({
              preferences: {
                agentModel: OPUS.model,
                agentEffort: OPUS.effort,
                workingStyle: WORKING_STYLE.BALANCED,
              },
            })
            .where(eq(user.id, member)),
        );

        const first = yield* openWorkspace(member);
        const joined = yield* readMemberPreferences(yield* memberDb(member), first);

        expect(joined?.agent).toEqual(OPUS);
        expect(joined?.preferences.workingStyle).toBe(WORKING_STYLE.BALANCED);

        const stranger = yield* openAccount;
        const theirs = yield* openWorkspace(stranger);

        expect(yield* readMemberPreferences(yield* memberDb(stranger), theirs)).toBeUndefined();
      }),
  );

  it.effect("are taken from the account's own JSON over its row, and nothing else of it", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      yield* client`insert into account_preference (user_id, agent_model, agent_effort, working_style)
        values (${member}, 'anthropic/claude-sonnet-5.6', 'low', ${WORKING_STYLE.BALANCED})`;
      yield* db
        .update(user)
        .set({
          preferences: { agentModel: OPUS.model, agentEffort: OPUS.effort, setupFinished: true },
        })
        .where(eq(user.id, member));

      const first = yield* openWorkspace(member);

      expect(yield* storedPreferences(first, member)).toEqual({
        agentModel: OPUS.model,
        agentEffort: OPUS.effort,
        workingStyle: WORKING_STYLE.BALANCED,
      });
    }),
  );

  it.effect(
    "start empty for a brand-new account's first workspace, and its membership is made",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        yield* Database.use((db) =>
          db
            .update(user)
            .set({ preferences: { viewChoices: { account: {} } } })
            .where(eq(user.id, member)),
        );
        const first = yield* openWorkspace(member);

        expect(yield* readMemberPreferences(yield* memberDb(member), first)).toBeUndefined();
      }),
  );

  it.effect("are gone once the member leaves that workspace", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const team = yield* openWorkspace(yield* openAccount);
      yield* joinWorkspace(team, member);
      yield* writeMemberPreferences(yield* memberDb(member), team, { agent: OPUS });

      yield* leaveWorkspace(team, member);

      expect((yield* readMemberPreferences(yield* memberDb(member), team))?.agent).toBeUndefined();
    }),
  );

  it.effect("are merged a key at a time, in that membership alone", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const teammate = yield* openAccount;
      const team = yield* openWorkspace(member);
      const other = yield* openWorkspace(member);
      yield* joinWorkspace(team, teammate);
      const db = yield* memberDb(member);

      yield* writeMemberPreferences(db, team, {
        agent: { ...OPUS, contextWindow: CONTEXT_WINDOW.STANDARD },
      });
      yield* writeMemberPreferences(db, team, { voice: LIVE_VOICE.MARIN });
      const written = yield* writeMemberPreferences(db, team, { agent: OPUS });

      expect(written.agent).toEqual(OPUS);
      expect(written.preferences.voice).toBe(LIVE_VOICE.MARIN);
      expect(yield* storedPreferences(other, member)).toEqual({});
      expect(yield* storedPreferences(team, teammate)).toEqual({});
    }),
  );

  it.effect("are refused, with the account's half, in a workspace they are no member of", () =>
    Effect.gen(function* () {
      const stranger = yield* openAccount;
      const owner = yield* openAccount;
      const team = yield* openWorkspace(owner);

      const exit = yield* Effect.exit(
        writeMemberPreferences(yield* memberDb(stranger), team, { agent: OPUS }),
      );

      expect(exit._tag).toBe("Failure");
      expect(yield* storedPreferences(team, owner)).toEqual({});
      expect(yield* readMemberPreferences(yield* memberDb(stranger), team)).toBeUndefined();
    }),
  );
});

it.layer(getTestDB())("workspace_member_preference's move into member.preferences", (it) => {
  it.effect(
    "fills what the member has not set since, logs none of it, and changes nothing on a second run",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const member = yield* openAccount;
        const team = yield* openWorkspace(member);
        const untouched = yield* openWorkspace(member);
        yield* client`alter table workspace_member_preference disable trigger carry_over`;
        yield* client`insert into workspace_member_preference (organization_id, user_id, agent_model, agent_effort, voice, updated_at)
        values (${team}, ${member}, ${OPUS.model}, ${OPUS.effort}, ${LIVE_VOICE.MARIN}, '2026-12-30T12:00:00.123+00')`;
        yield* client`alter table workspace_member_preference enable trigger carry_over`;
        yield* client`update member set preferences = '{"agentEffort":"low"}' where organization_id = ${team}`;

        const migrated = client.withTransaction(
          Effect.gen(function* () {
            for (const statement of yield* migrationStatements(MIGRATION)) {
              yield* client.unsafe(statement);
            }
          }),
        );

        const logged = client`select count(*)::int as count from sync_log`;

        const expected = {
          agentModel: OPUS.model,
          agentEffort: "low",
          voice: LIVE_VOICE.MARIN,
          updatedAt: "2026-12-30T12:00:00.123Z",
        };

        const before = yield* logged;
        yield* migrated;
        expect(yield* storedPreferences(team, member)).toEqual(expected);
        yield* migrated;
        expect(yield* storedPreferences(team, member)).toEqual(expected);
        expect(yield* logged).toEqual(before);
        expect(yield* storedPreferences(untouched, member)).toEqual({});
      }),
  );

  it.effect("carries over a row the release before it inserts, then only what it changes", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const member = yield* openAccount;
      const team = yield* openWorkspace(member);
      const db = yield* memberDb(member);
      yield* client`insert into workspace_member_preference (organization_id, user_id, voice, agent_permission_mode)
        values (${team}, ${member}, ${LIVE_VOICE.MARIN}, ${AGENT_PERMISSION_MODE.FULL_ACCESS})`;

      expect(yield* storedPreferences(team, member)).toEqual({
        voice: LIVE_VOICE.MARIN,
        agentPermissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
      });

      yield* writeMemberPreferences(db, team, {
        agent: OPUS,
        workingStyle: WORKING_STYLE.BALANCED,
      });
      yield* client`update member set preferences = preferences - 'voice' where organization_id = ${team}`;

      yield* client`update workspace_member_preference set agent_permission_mode = ${AGENT_PERMISSION_MODE.AUTO} where organization_id = ${team}`;

      const read = yield* readMemberPreferences(db, team);
      expect(read?.preferences.agentPermissionMode).toBe(AGENT_PERMISSION_MODE.AUTO);
      expect(read?.preferences.workingStyle).toBe(WORKING_STYLE.BALANCED);
      expect(read?.agent).toEqual(OPUS);
      expect(read?.preferences.voice).toBeUndefined();
    }),
  );

  it.effect("leaves a first workspace joinable once account_preference is gone", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const member = yield* openAccount;
      yield* client`update "user" set preferences = '{"agentEffort":"low","setupFinished":true}' where id = ${member}`;

      yield* client`alter table account_preference rename to account_preference_gone`;
      const first = yield* openWorkspace(member);
      yield* client`alter table account_preference_gone rename to account_preference`;

      expect(yield* storedPreferences(first, member)).toEqual({ agentEffort: "low" });
    }),
  );
});
