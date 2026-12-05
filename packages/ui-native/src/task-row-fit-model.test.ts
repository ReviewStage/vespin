import assert from "node:assert/strict";
import { test } from "vitest";
import {
  FIT_MEASURE,
  type RowFitMeasure,
  type RowFitState,
  rowFitMeasured,
  rowFitOf,
  SPARED_MARK,
} from "./task-row-fit-model.js";

const SPARED = [SPARED_MARK.AGENTS, SPARED_MARK.SUB_TASKS];

const MEASURES: readonly RowFitMeasure[] = [
  { kind: FIT_MEASURE.NAME, width: 200 },
  { kind: FIT_MEASURE.ROOM, width: 150 },
  { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.AGENTS, width: 30 },
  { kind: FIT_MEASURE.MARK, mark: SPARED_MARK.SUB_TASKS, width: 40 },
];

function measuredAll(from: RowFitState): RowFitState {
  return MEASURES.reduce((fit, measure) => rowFitMeasured(fit, "row", SPARED, measure), from);
}

test("a row measured again at the widths it holds keeps the fit it had", () => {
  const fitted = measuredAll(rowFitOf("row"));

  assert.deepEqual(
    { dropped: fitted.dropped, kept: measuredAll(fitted) === fitted },
    { dropped: 2, kept: true },
  );
});
