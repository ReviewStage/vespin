import assert from "node:assert/strict";
import { test } from "vitest";
import {
  FIT_MEASURE,
  type RowFitMeasure,
  type RowFitState,
  rowFitMeasured,
  rowFitOf,
  SPARED_MARK,
  type SparedMark,
} from "./task-row-fit-model.js";

const SPARED = [SPARED_MARK.AGENTS, SPARED_MARK.SUB_TASKS];

const MEASURES: readonly RowFitMeasure[] = [
  { kind: FIT_MEASURE.NAME, width: 200 },
  { kind: FIT_MEASURE.ROOM, width: 150 },
  { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.AGENTS, width: 30 },
  { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.SUB_TASKS, width: 40 },
];

function measured(
  from: RowFitState,
  spared: readonly SparedMark[],
  measures: readonly RowFitMeasure[],
): RowFitState {
  return measures.reduce((fit, measure) => rowFitMeasured(fit, "row", spared, measure), from);
}

test("a row measured again at the widths it holds keeps the fit it had", () => {
  const fitted = measured(rowFitOf("row"), SPARED, MEASURES);

  assert.deepEqual(
    { dropped: fitted.dropped, kept: measured(fitted, SPARED, MEASURES) === fitted },
    { dropped: 2, kept: true },
  );
});

test("a row whose set-aside mark gave way to another fits the new one at the widths it holds", () => {
  const fitted = measured(rowFitOf("row"), SPARED, [
    { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.AGENTS, width: 100 },
    { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.SUB_TASKS, width: 10 },
    { kind: FIT_MEASURE.NAME, width: 200 },
    { kind: FIT_MEASURE.ROOM, width: 150 },
    { kind: FIT_MEASURE.ROOM, width: 250 },
  ]);

  const badged = measured(
    fitted,
    [SPARED_MARK.BADGE, SPARED_MARK.SUB_TASKS],
    [{ kind: FIT_MEASURE.NAME, width: 200 }],
  );

  assert.deepEqual({ before: fitted.dropped, after: badged.dropped }, { before: 1, after: 0 });
});
