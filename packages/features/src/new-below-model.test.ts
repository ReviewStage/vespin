import assert from "node:assert/strict";
import { test } from "vitest";
import { landedBelow } from "./new-below-model.js";

test("lines landing below the reader count, older lines read in above and a line gone do not", () => {
  const seen = new Set(["a", "b", "c"]);

  // Two older lines read in above, "b" gone, and two new lines, one of them landing before the log's last held line, as a reply box's row stands last.
  assert.equal(landedBelow(seen, ["old-2", "old-1", "a", "c", "new-1", "new-2"]), 2);
  assert.equal(landedBelow(seen, ["a", "new-1", "c"]), 1);
  assert.equal(landedBelow(seen, ["a", "b", "c"]), 0);
});
