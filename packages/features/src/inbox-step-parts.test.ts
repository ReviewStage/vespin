import { describe, expect, it } from "vitest";
import { STEP_PART, stepParts } from "./inbox-step-parts.js";

const words = (said: string) => ({ kind: STEP_PART.WORDS, words: said });

const fence = (code: string, lang?: string) => ({ kind: STEP_PART.FENCE, code, lang });

describe("stepParts", () => {
  it("keeps the words after a fence after it", () => {
    expect(
      stepParts("On the host, run:\n```bash\nsudo killall relayd\n```\n`launchd` restarts it."),
    ).toEqual({
      lead: "On the host, run:",
      rest: [fence("sudo killall relayd", "bash"), words("`launchd` restarts it.")],
    });
  });

  it("keeps several fences and the words between them in order", () => {
    expect(stepParts("Stop it:\n```sh\nstop\n```\nThen:\n```\nstart\n```\n```\nlogs\n```")).toEqual(
      {
        lead: "Stop it:",
        rest: [fence("stop", "sh"), words("Then:"), fence("start"), fence("logs")],
      },
    );
  });

  it("has no lead where a step opens on a fence", () => {
    expect(stepParts("```sh\nstart\n```")).toEqual({
      lead: undefined,
      rest: [fence("start", "sh")],
    });
    expect(stepParts("```sh\nstart\n```\nIt takes a minute.")).toEqual({
      lead: undefined,
      rest: [fence("start", "sh"), words("It takes a minute.")],
    });
  });

  it("leads with every paragraph of a step with no fence", () => {
    expect(stepParts("Open it.\n\nPress **Verify**.\n")).toEqual({
      lead: "Open it.\n\nPress **Verify**.",
      rest: [],
    });
    expect(stepParts(" ")).toEqual({ lead: undefined, rest: [] });
  });
});
