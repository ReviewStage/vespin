import { describe, expect, test } from "vitest";
import { RUN_PROFILE } from "../../packages/host/src/app-state.ts";
import { FIXTURE_STAGE } from "../../packages/host/src/fixture-stage.ts";
import { type RecordedPage, recordAround } from "./driver.ts";
import { STEP } from "./scenes.ts";
import { featureMapRows, formatFeatureMap } from "./see-map.ts";
import { parseStep } from "./see-steps.ts";

describe("parseStep", () => {
  test("parses click, right-click, and hover targets with optional within scopes", () => {
    expect(parseStep("click button:Release manager")).toEqual({
      kind: STEP.CLICK,
      role: "button",
      name: "Release manager",
    });

    expect(parseStep("click button:Inbox within navigation:Places")).toEqual({
      kind: STEP.CLICK,
      role: "button",
      name: "Inbox",
      within: { role: "navigation", name: "Places" },
    });

    expect(parseStep("right-click button:Teammate invitations within main")).toEqual({
      kind: STEP.RIGHT_CLICK,
      role: "button",
      name: "Teammate invitations",
      within: { role: "main" },
    });

    expect(parseStep("hover menuitem:New thread")).toEqual({
      kind: STEP.HOVER,
      role: "menuitem",
      name: "New thread",
    });

    expect(parseStep('click button:"Release manager" within main')).toEqual({
      kind: STEP.CLICK,
      role: "button",
      name: "Release manager",
      exact: true,
      within: { role: "main" },
    });
  });

  test("parses press, type, wait-for-text, and scroll steps", () => {
    expect(parseStep("press ControlOrMeta+K")).toEqual({
      kind: STEP.PRESS,
      keys: "ControlOrMeta+K",
    });
    expect(parseStep("type hello world")).toEqual({
      kind: STEP.TYPE,
      text: "hello world",
    });
    expect(parseStep("wait-for-text Invite limits")).toEqual({
      kind: STEP.WAIT_FOR_TEXT,
      text: "Invite limits",
    });
    expect(parseStep("scroll log -600")).toEqual({
      kind: STEP.SCROLL,
      role: "log",
      by: -600,
    });
  });

  test("rejects unknown actions and malformed targets", () => {
    expect(() => parseStep("tap button:Save")).toThrow(/Unknown step action/);
    expect(() => parseStep("click button")).toThrow(/expected <role>:<name>/);
    expect(() => parseStep("scroll log nope")).toThrow(/expected "scroll <role> <pixels>"/);
  });
});

describe("featureMapRows", () => {
  test("covers every RUN_PROFILE and attaches scenes and stages", () => {
    const rows = featureMapRows();
    const expected = Object.values(RUN_PROFILE);

    expect(rows.map((row) => row.profile)).toEqual(expected);

    const inbox = rows.find((row) => row.profile === RUN_PROFILE.INBOX);
    expect(inbox?.scenes).toContain("inbox");
    expect(inbox?.stages).toContain(FIXTURE_STAGE.THREAD_DRAFT);

    const formatted = formatFeatureMap();
    expect(formatted).toContain("inbox");
    expect(formatted).toContain("packages/panel/src/tasks/inbox-feed.tsx");
    expect(formatted).toContain(FIXTURE_STAGE.THREAD_DRAFT);
  });
});

describe("recordAround", () => {
  test("keeps a half-second lead-in and tail around the steps and none of the load before them", async () => {
    let now = 0;
    let startedAt: number | undefined;
    const clips: { readonly startMs: number | undefined; readonly stopMs: number }[] = [];

    const page: RecordedPage = {
      screencast: {
        start: async () => {
          startedAt = now;

          return {};
        },
        stop: async () => {
          clips.push({ startMs: startedAt, stopMs: now });
        },
      },
      waitForTimeout: async (ms) => {
        now += ms;
      },
    };

    now = 9_000;
    await recordAround(page, { path: "run.webm", size: { width: 1280, height: 840 } }, async () => {
      now += 1_200;
    });

    expect(clips).toEqual([{ startMs: 9_000, stopMs: 11_200 }]);
  });
});
