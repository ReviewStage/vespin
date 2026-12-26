import { CONNECT_AGENT, CONNECT_APP_NAME } from "@repo/features/write-via";
import { expect, test } from "vitest";
import { appMark } from "./app-marks.js";

test("every named app draws its own mark, ChatGPT the one Codex draws, and only Other the agent glyph", () => {
  const unmarked = Object.values(CONNECT_AGENT).filter(
    (agent) => appMark(CONNECT_APP_NAME[agent]).type === appMark(undefined).type,
  );

  expect(unmarked).toEqual([CONNECT_AGENT.OTHER]);
  expect(appMark("ChatGPT")).toEqual(appMark("Codex"));
});
