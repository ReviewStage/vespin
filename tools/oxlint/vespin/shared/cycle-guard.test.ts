import { describe, expect, it } from "vitest";

import { cycleSuppressionProblems } from "./cycle-guard.ts";

const FILE = "packages/panel/src/routes.ts";
const BASELINED = "// oxlint-disable-next-line import/no-cycle -- held in cycle-baseline.json";

describe("cycleSuppressionProblems", () => {
  it("passes the baselined directive over each import the baseline lists", () => {
    const text = [
      BASELINED,
      'import { a } from "./a.js";',
      "import {",
      "  b,",
      `  ${BASELINED}`,
      '} from "./b.js";',
    ].join("\n");
    expect(cycleSuppressionProblems(FILE, text, { [FILE]: ["./a.js", "./b.js"] })).toEqual([]);
  });

  it("refuses a directive over an unlisted import or naming no rule, and a listed import left unsilenced", () => {
    const text = [
      BASELINED,
      'import { c } from "./c.js";',
      "// oxlint-disable-next-line",
      'import { a } from "./a.js";',
    ].join("\n");
    expect(cycleSuppressionProblems(FILE, text, { [FILE]: ["./a.js"] })).toEqual([
      `${FILE}:1: a disable directive silences import/no-cycle`,
      `${FILE}:3: a disable directive silences import/no-cycle`,
      `cycle-baseline.json: ${FILE} no longer silences its import of "./a.js"; delete the row`,
    ]);
  });
});
