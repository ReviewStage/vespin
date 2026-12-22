import { describe, expect, it } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import {
  NOTHING_HEARD,
  thinkingActivity,
  thinkingHeard,
  toolActivity,
  turnStageWords,
  underWay,
} from "./turn-activity.js";
import { CALL_WORDS } from "./turn-rows.js";

function shownAfterEach(deltas: readonly string[]): readonly string[] {
  let heard = NOTHING_HEARD;

  return deltas.map((delta) => {
    heard = thinkingHeard(heard, delta);

    return thinkingActivity(heard);
  });
}

describe("a thinking heading", () => {
  it("shows once its bold line closes, however its deltas are cut, and stands until the next", () => {
    expect(
      shownAfterEach(["**Reviewing", " the `sync`*", "*", "\n\nI read it.\n\n", "**Fixing it**"]),
    ).toEqual(["Thinking", "Thinking", "Reviewing the sync", "Reviewing the sync", "Fixing it"]);
  });

  it("is never bold words inside a sentence", () => {
    expect(shownAfterEach(["This is **important**", " here.\n", "**Note**", " that"])).toEqual([
      "Thinking",
      "Thinking",
      "Note",
      "Thinking",
    ]);
  });
});

describe("a running call's label", () => {
  it("says every call the transcript draws as under way", () => {
    const past = Object.values(CALL_WORDS)
      .map(({ verb }) => underWay(verb))
      .filter((verb) => !/^\w+ing\b/u.test(verb));

    expect(past).toEqual([]);
  });

  it("prefers the model's own words, and names a file by its last segment", () => {
    expect(
      toolActivity({ tool: "Bash", input: { command: "pnpm test", description: "Run tests" } }),
    ).toBe("Run tests");
    expect(toolActivity({ tool: "Bash", input: { command: "pnpm test" } })).toBe(
      "Running pnpm test",
    );
    expect(toolActivity({ tool: "Read", input: { file_path: "/repo/src/store.ts" } })).toBe(
      "Reading store.ts",
    );
    expect(toolActivity({ tool: "Read", input: undefined, summary: "read the store" })).toBe(
      "Read the store",
    );
  });
});

describe("a turn's stage", () => {
  const place = { machine: AGENT_MACHINE.VERCEL, host: undefined };
  const parts = [{ type: "step-start" }];

  it("goes from starting the agent, to thinking before the first event, to the live label", () => {
    expect(turnStageWords({ ...place, queued: true, journal: undefined })).toBe(
      "Starting the agent…",
    );
    expect(turnStageWords({ ...place, queued: false, journal: undefined })).toBe("Thinking…");
    expect(
      turnStageWords({ ...place, queued: false, journal: { parts, activity: "Reading store.ts" } }),
    ).toBe("Reading store.ts…");
    expect(turnStageWords({ ...place, queued: false, journal: { parts } })).toBeUndefined();
  });
});
