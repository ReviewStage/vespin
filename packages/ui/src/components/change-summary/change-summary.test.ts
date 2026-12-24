import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TREND_DIRECTION } from "../../admin-format.js";
import { CHANGE_TONE, ChangeSummary } from "./change-summary.js";

test("a row says which way its figure moved, and only its value without a prior", () => {
  const html = renderToStaticMarkup(
    createElement(ChangeSummary, {
      comparison: "Against the 30 days before",
      changes: [
        {
          key: "merged",
          label: "Merged",
          value: "20",
          prior: "17",
          delta: { amount: "18%", direction: TREND_DIRECTION.UP, tone: CHANGE_TONE.POSITIVE },
        },
        {
          key: "hit-rate",
          label: "Hit rate",
          value: "80%",
          prior: "85%",
          delta: { amount: "5 pts", direction: TREND_DIRECTION.DOWN, tone: CHANGE_TONE.NEGATIVE },
        },
        {
          key: "agents",
          label: "Agents",
          value: "3",
          prior: "0",
          delta: { direction: TREND_DIRECTION.UP, tone: CHANGE_TONE.NEUTRAL },
        },
        {
          key: "tokens",
          label: "Tokens",
          value: "9K",
          prior: "9K",
          delta: { direction: TREND_DIRECTION.FLAT, tone: CHANGE_TONE.NEUTRAL },
        },
        { key: "hours", label: "Hours", value: "5 h" },
      ],
    }),
  );

  expect(html).toContain("Against the 30 days before");

  const rows = html.split('<div class="ui-change-row"').slice(1);

  expect(rows.map((row) => row.replace(/^[^>]*>|<[^>]*>/g, ""))).toEqual([
    "MergedUp 18% to 20 from 17",
    "Hit rateDown 5 pts to 80% from 85%",
    "AgentsUp to 3 from 0",
    "TokensFlat at 9K",
    "Hours5 h",
  ]);

  expect(rows.map((row) => /data-tone="(positive|negative|neutral)"/.exec(row)?.[1])).toEqual([
    "positive",
    "negative",
    "neutral",
    "neutral",
    "neutral",
  ]);
});
