import { CONNECT_AGENT } from "@repo/features/write-via";
import { expect, test } from "vitest";
import { appMark, CONNECT_APP } from "./app-marks.js";

test("every named app draws its own mark, ChatGPT the one Codex draws, and only Other the agent glyph", () => {
  const unmarked = Object.values(CONNECT_AGENT).filter(
    (agent) => CONNECT_APP[agent].mark === undefined,
  );

  expect(unmarked).toEqual([CONNECT_AGENT.OTHER]);
  expect(appMark("ChatGPT")).toEqual(appMark("Codex"));
});
