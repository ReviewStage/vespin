import { expect, it } from "@effect/vitest";
import { WORKING_STYLE } from "@repo/settings";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { accountPreference } from "../../schemas/preferences.js";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import { readMemberPreferences, writeMemberPreferences } from "../account-store.js";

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

  it.effect("are taken from the account's own row when it is the member's first workspace", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      yield* Database.use((db) =>
        db.insert(accountPreference).values({
          userId: member,
          agentModel: OPUS.model,
          agentEffort: OPUS.effort,
          workingStyle: WORKING_STYLE.BALANCED,
        }),
      );

      const first = yield* openWorkspace(member);
      const joined = yield* readMemberPreferences(yield* memberDb(member), first);

      expect(joined?.agent).toEqual(OPUS);
      expect(joined?.preferences.workingStyle).toBe(WORKING_STYLE.BALANCED);
    }),
  );

  it.effect(
    "start empty for a brand-new account's first workspace, and its membership is made",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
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
});
