import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { describe, expect, it } from "vitest";
import { settingsActAnswer } from "./settings-fixture.js";

describe("settingsActAnswer", () => {
  it("answers a Usage range past the fixture's day as asked", () => {
    const asked = { from: "2026-11-20", to: "2026-12-19" };

    const staged = settingsActAnswer(
      RUN_PROFILE.SETTINGS_USAGE,
      ACT_KIND.WORKSPACE_BILLING_TOKENS,
      { workspaceId: "workspace-stage", ...asked },
    );

    expect(staged?.answer).toMatchObject(asked);
  });
});
