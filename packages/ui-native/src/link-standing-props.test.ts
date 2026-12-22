import { describe, expectTypeOf, it } from "vitest";
import type { ThreadPage } from "./thread-page.js";
import type { AgentTranscript } from "./transcript.js";

type StandingOf<Props extends { readonly linkStanding?: unknown }> = Pick<Props, "linkStanding">;

describe("a pull request chip's standing", () => {
  it("is asked of every screen that draws a transcript or a thread", () => {
    expectTypeOf<object>().not.toExtend<StandingOf<Parameters<typeof AgentTranscript>[0]>>();
    expectTypeOf<object>().not.toExtend<StandingOf<Parameters<typeof ThreadPage>[0]>>();
  });
});
