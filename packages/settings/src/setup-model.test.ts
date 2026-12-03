import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { describe, expect, it } from "vitest";
import { SETUP_AUDIENCE, SETUP_STEP, type SetupPlace, setupPlaceOf, setupSteps } from "./index.js";

/** The account's own first workspace, which it owns. */
const PERSONAL = { personal: true, role: WORKSPACE_ROLE.OWNER } as const;

/** Setup kept as Just me at Welcome, the survey's Continue being its first press. */
const JUST_ME_AT_WELCOME: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 1 };

describe("setupPlaceOf", () => {
  it("walks Just me on to the joining card once the account joins a team as a member", () => {
    const place = setupPlaceOf(JUST_ME_AT_WELCOME, [PERSONAL, { role: WORKSPACE_ROLE.MEMBER }]);

    expect(place.audience).toBe(SETUP_AUDIENCE.INVITED);
    expect(setupSteps(place.audience)[place.at]).toBe(SETUP_STEP.JOINING);
  });

  it.each([
    {
      made: "owns the team it made",
      kept: JUST_ME_AT_WELCOME,
      workspaces: [PERSONAL, { role: WORKSPACE_ROLE.OWNER }],
    },
    {
      made: "made a team in setup, then joined another",
      kept: { ...JUST_ME_AT_WELCOME, team: "made-in-setup" },
      workspaces: [PERSONAL, { role: WORKSPACE_ROLE.OWNER }, { role: WORKSPACE_ROLE.MEMBER }],
    },
  ])("keeps the place of an account that $made", ({ kept, workspaces }) => {
    expect(setupPlaceOf(kept, workspaces)).toEqual(kept);
  });
});
