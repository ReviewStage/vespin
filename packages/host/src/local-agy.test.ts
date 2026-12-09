import assert from "node:assert/strict";
import { it } from "vitest";
import { agyFromProbe } from "./local-agy.js";

const AGY = "/Users/fixture/.local/bin/agy";

it.each([
  { printed: `${AGY}\n1.5.23\n`, found: undefined },
  { printed: `${AGY}\n1.5.25\n`, found: AGY },
  { printed: `${AGY}\n1.10.0\n`, found: AGY },
  { printed: "", found: undefined },
])("an agy that answers $printed is run only from the pinned version up", ({ printed, found }) => {
  assert.equal(agyFromProbe(printed), found);
});
