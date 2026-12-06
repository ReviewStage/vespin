import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";

export const ROW_BEHAVIOR_GUARD_RULE = "vespin/row-behavior-in-row";

const NonEmpty = Schema.NonEmptyString;

const RowBehaviorFileSchema = Schema.Struct({
  rows: Schema.Record(
    NonEmpty,
    Schema.Struct({ from: NonEmpty, behavior: Schema.Array(NonEmpty) }),
  ),
  drawers: Schema.Record(NonEmpty, NonEmpty),
});

const ROW_BEHAVIOR_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(RowBehaviorFileSchema), {
  onExcessProperty: "error",
})(readPluginFile("row-behavior.json"));

export interface GuardedRow {
  readonly from: string;
  readonly behavior: ReadonlySet<string>;
}

export const GUARDED_ROWS: ReadonlyMap<string, GuardedRow> = new Map(
  Object.entries(ROW_BEHAVIOR_FILE.rows).map(([name, row]) => [
    name,
    { from: row.from, behavior: new Set(row.behavior) },
  ]),
);

export const ROW_DRAWERS: Readonly<Record<string, string>> = ROW_BEHAVIOR_FILE.drawers;
