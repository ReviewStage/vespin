import { expect, it } from "@effect/vitest";
import { WORKING_STYLE } from "@repo/settings";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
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

      yield* writeMemberPreferences(member, home, {
        agent: OPUS,
        workingStyle: WORKING_STYLE.AUTONOMOUS,
      });
      yield* joinWorkspace(team, member);

      const joined = yield* readMemberPreferences(member, team);

      expect(joined?.agent).toEqual(OPUS);
      expect(joined?.preferences.workingStyle).toBe(WORKING_STYLE.AUTONOMOUS);
    }),
  );

  it.effect(
    "are gone once the member leaves that workspace, and start empty if they rejoin it",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const team = yield* openWorkspace(yield* openAccount);
        yield* joinWorkspace(team, member);
        yield* writeMemberPreferences(member, team, { agent: OPUS });

        yield* leaveWorkspace(team, member);
        yield* joinWorkspace(team, member);

        expect((yield* readMemberPreferences(member, team))?.agent).toBeUndefined();
      }),
  );
});
