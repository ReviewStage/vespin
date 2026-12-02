import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const ROW_BEHAVIOR_GUARD_RULE = "vespin/row-behavior-in-row";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
})(readFileSync(path.join(PLUGIN_DIRECTORY, "row-behavior.json"), "utf8"));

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

export function isRowModule(source: string, from: string): boolean {
  return source === from || source.endsWith(`/${from}`);
}

export function isTestFile(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}
