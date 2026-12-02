import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { Option, Result, Schema } from "effect";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { failureDetail, failureKind } from "./failure-kind.js";

/** A `SqlError` the way the pg client builds one it has no kind for: the driver's error beneath an `UnknownError`. */
function unknownSqlError(cause: unknown): SqlError {
  return new SqlError({ reason: new UnknownError({ cause, message: "row 42 refused" }) });
}

describe("failureDetail", () => {
  it("names the SQLSTATE a driver's error carries, and nothing of its sentence", () => {
    const driver = Object.assign(new Error('duplicate key value "secret-row"'), { code: "57P01" });
    assert.deepEqual(failureDetail(unknownSqlError(driver)), Option.some("code 57P01"));
  });

  it("names the error where the driver's carries no code", () => {
    assert.deepEqual(
      failureDetail(unknownSqlError(new Error("Connection terminated unexpectedly"))),
      Option.some("cause Error"),
    );
  });

  it("says nothing of a failure that is no SqlError", () => {
    assert.deepEqual(failureDetail(new Error("boom")), Option.none());
  });
});

describe("failureKind", () => {
  it("names where a SchemaError failed by its keys and indexes, and nothing of a value or a key shaped like one", () => {
    const Rows = Schema.Array(
      Schema.Struct({ byName: Schema.Record(Schema.String, Schema.Struct({ at: Schema.Number })) }),
    );

    const read = Schema.decodeUnknownResult(Rows)([
      { byName: {} },
      { byName: { "Jane Doe's plan": { at: "secret-row" } } },
    ]);

    assert.ok(Result.isFailure(read));
    assert.equal(
      failureKind(read.failure),
      "SchemaError: Composite at [1].byName[*].at (InvalidType)",
    );
  });
});
