import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { describe, expect, it } from "vitest";
import {
  SETUP_AUDIENCE,
  SETUP_GATE,
  SETUP_STEP,
  SETUP_SURFACE,
  type SetupPlace,
  setupAtOf,
  setupGate,
  setupMayCome,
  setupPlaceOf,
  setupSteps,
  setupStepsOn,
} from "./index.js";

const PERSONAL = { personal: true, role: WORKSPACE_ROLE.OWNER } as const;

const JUST_ME_AT_WELCOME: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 1 };

describe("setupPlaceOf", () => {
  it.each([
    { kept: "Just me at Welcome", place: JUST_ME_AT_WELCOME },
    { kept: "nothing yet", place: undefined },
  ])(
    "walks an account that kept $kept on to the joining card once it joins a team as a member",
    ({ place: kept }) => {
      const place = setupPlaceOf(kept, [PERSONAL, { role: WORKSPACE_ROLE.MEMBER }]);

      expect(place.audience).toBe(SETUP_AUDIENCE.INVITED);
      expect(setupSteps(place.audience)[place.at]).toBe(SETUP_STEP.JOINING);
    },
  );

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

describe("setupStepsOn", () => {
  it.each(Object.values(SETUP_AUDIENCE))(
    "in a Mac browser ends %s's setup on the Mac app, so every other step keeps the place a phone keeps",
    (audience) => {
      const steps = setupStepsOn(audience, SETUP_SURFACE.MAC_BROWSER);
      const last: SetupPlace = { audience, at: steps.length - 1 };

      expect(steps.at(-1)).toBe(SETUP_STEP.MAC);
      expect(steps.slice(0, -1)).toEqual(setupSteps(audience));
      expect(steps[setupAtOf(last, SETUP_SURFACE.MAC_BROWSER)]).toBe(SETUP_STEP.MAC);
    },
  );
});

describe("setupAtOf", () => {
  it.each([SETUP_AUDIENCE.ME, SETUP_AUDIENCE.TEAM])(
    "lands %s's setup kept past its end on GitHub, the last step",
    (audience) => {
      const place: SetupPlace = { audience, at: 6 };

      expect(setupSteps(audience)[setupAtOf(place)]).toBe(SETUP_STEP.GITHUB);
    },
  );
});

const INVITED = {
  id: "account-1",
  fresh: false,
  finished: false,
  accountRead: true,
  started: false,
  invited: true,
  agent: undefined,
} as const;

describe("setupMayCome", () => {
  it("holds for an invited member while the tabs stand and the models are unread", () => {
    expect(setupGate(INVITED)).toBe(SETUP_GATE.NONE);
    expect(setupMayCome(INVITED)).toBe(true);
    expect(setupGate({ ...INVITED, agent: false })).toBe(SETUP_GATE.OWED);
  });

  it("holds while the workspaces or the task list are unread", () => {
    expect(setupMayCome({ ...INVITED, invited: undefined })).toBe(true);
    expect(setupMayCome({ ...INVITED, invited: false, fresh: undefined })).toBe(true);
  });

  it("lets go once the account needs no setup", () => {
    expect(setupMayCome({ ...INVITED, finished: true })).toBe(false);
    expect(setupMayCome({ ...INVITED, agent: true })).toBe(false);
    expect(setupMayCome({ ...INVITED, invited: false })).toBe(false);
  });
});
