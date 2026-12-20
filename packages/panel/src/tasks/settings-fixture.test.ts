import {
  ADMIN_READ,
  ADMIN_REFUSED,
  ADMIN_USER_ID_PARAM,
  ADMIN_WORKSPACE_ID_PARAM,
  type AdminReadProcedure,
} from "@repo/features/admin-wire";
import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { describe, expect, it } from "vitest";
import { settingsActAnswer } from "./settings-fixture.js";

const DRILL_INS: Partial<Record<AdminReadProcedure, Record<string, string>>> = {
  [ADMIN_READ.USER]: { [ADMIN_USER_ID_PARAM]: "user-grace" },
  [ADMIN_READ.WORKSPACE]: { [ADMIN_WORKSPACE_ID_PARAM]: "workspace-relay" },
};

describe("settingsActAnswer", () => {
  it("answers a Usage range past the fixture's day as asked", () => {
    const asked = { from: "2026-11-20", to: "2026-12-19" };

    const staged = settingsActAnswer(
      RUN_PROFILE.SETTINGS_USAGE,
      ACT_KIND.WORKSPACE_BILLING_TOKENS,
      { workspaceId: "workspace-acme", ...asked },
    );

    expect(staged?.answer).toMatchObject(asked);
  });

  it.each(Object.values(ADMIN_READ))("answers the demo's Admin %s read", (procedure) => {
    const staged = settingsActAnswer(RUN_PROFILE.DEMO, ACT_KIND.ADMIN_READ, {
      procedure,
      query: DRILL_INS[procedure] ?? {},
    });

    expect(staged?.answer).toEqual({ answer: expect.anything() });
  });

  it("refuses the demo's Admin drill-in for an account it does not hold", () => {
    const staged = settingsActAnswer(RUN_PROFILE.DEMO, ACT_KIND.ADMIN_READ, {
      procedure: ADMIN_READ.USER,
      query: { [ADMIN_USER_ID_PARAM]: "user-unknown" },
    });

    expect(staged?.answer).toEqual({ refused: ADMIN_REFUSED.MISSING });
  });
});
