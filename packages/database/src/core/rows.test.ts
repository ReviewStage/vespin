import { it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
import { expect, expectTypeOf } from "vitest";
import { findRowOption, findRows } from "./rows.js";

const StepSchema = Schema.Struct({ at: Schema.DateFromMillis });

const stored = (lastStep: { readonly at: number | string }) =>
  Effect.succeed([{ id: "agent", archivedAt: null, lastStep }]);

it.effect("a row's jsonb column is decoded and its other columns are kept as selected", () =>
  Effect.gen(function* () {
    const find = findRows({
      Request: Schema.Struct({ at: Schema.Number }),
      decode: { lastStep: StepSchema },
      execute: ({ at }) => stored({ at }),
    });

    expect(yield* find({ at: 5 })).toEqual([
      { id: "agent", archivedAt: null, lastStep: { at: new Date(5) } },
    ]);
  }),
);

it.effect("a jsonb column holding a shape its decoder refuses fails the read", () =>
  Effect.gen(function* () {
    const find = findRowOption({
      Request: Schema.String,
      decode: { lastStep: StepSchema },
      execute: (at) => stored({ at }),
    });

    expect(Option.isNone(yield* Effect.option(find("yesterday")))).toBe(true);
  }),
);

it("a query selecting a jsonb column without its decoder is not callable", () => {
  const find = findRows({ Request: Schema.Number, execute: (at) => stored({ at }) });

  expectTypeOf(find).toEqualTypeOf<{
    readonly undecodedColumns: "lastStep";
    readonly unselectedColumns: never;
  }>();
});
