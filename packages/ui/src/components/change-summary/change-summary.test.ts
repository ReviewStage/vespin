import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TREND_DIRECTION } from "../../admin-format.js";
import { CHANGE_TONE, ChangeSummary } from "./change-summary.js";

test("a row reads from its prior figure to its value, and draws no arrow without a prior", () => {
  const html = renderToStaticMarkup(
    createElement(ChangeSummary, {
      comparison: "Against the 30 days before",
      changes: [
        {
          key: "merged",
          label: "Merged",
          value: "20",
          prior: "17",
          delta: { words: "+18%", direction: TREND_DIRECTION.UP, tone: CHANGE_TONE.POSITIVE },
        },
        {
          key: "hit-rate",
          label: "Hit rate",
          value: "80%",
          prior: "85%",
          delta: { words: "−5 pts", direction: TREND_DIRECTION.DOWN, tone: CHANGE_TONE.NEGATIVE },
        },
        { key: "hours", label: "Hours", value: "5 h" },
      ],
    }),
  );

  const rows = html.split('<div class="ui-change-row"').slice(1);

  expect(rows.map((row) => row.replace(/^[^>]*>|<[^>]*>/g, ""))).toEqual([
    "Merged17 to 20+18%",
    "Hit rate85% to 80%−5 pts",
    "Hours5 h",
  ]);

  expect(rows.map((row) => /data-tone="(complete|danger)"/.exec(row)?.[1])).toEqual([
    "complete",
    "danger",
    undefined,
  ]);
});
