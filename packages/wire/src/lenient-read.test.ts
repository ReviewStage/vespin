import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
  strictReadSets,
} from "./lenient-read.js";

const STATUS = { OPEN: "open", CLOSED: "closed" } as const;

const statusSchema = Schema.Literals(Object.values(STATUS));

const figureSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("circle"), radius: Schema.Number, status: statusSchema }),
  Schema.Struct({ kind: Schema.Literal("square"), side: Schema.Number }),
]);

describe("literalsReadingUnknown", () => {
  it("reads a known word as itself and an unknown word as the member given, and writes a word as it is", () => {
    const schema = literalsReadingUnknown(Object.values(STATUS), STATUS.CLOSED);
    const read = Schema.decodeUnknownSync(schema);
    expect(read(STATUS.OPEN)).toBe(STATUS.OPEN);
    expect(read("archived")).toBe(STATUS.CLOSED);
    expect(() => read(3)).toThrow();
    expect(Schema.encodeSync(schema)(STATUS.OPEN)).toBe(STATUS.OPEN);
  });
});

describe("readingUnknownAs", () => {
  it("reads a kind it does not know as the fallback, and a known one as itself", () => {
    const schema = readingUnknownAs(figureSchema, { kind: "square", side: 0 });
    const read = Schema.decodeUnknownSync(schema);
    expect(read({ kind: "square", side: 2 })).toEqual({ kind: "square", side: 2 });
    expect(read({ kind: "triangle", base: 2 })).toEqual({ kind: "square", side: 0 });
  });
});

describe("arrayReadingKnown", () => {
  it("leaves out an item it cannot read and keeps the rest in order", () => {
    const read = Schema.decodeUnknownSync(arrayReadingKnown(figureSchema));
    expect(
      read([
        { kind: "square", side: 1 },
        { kind: "triangle", base: 2 },
        { kind: "circle", radius: 3, status: STATUS.OPEN },
      ]),
    ).toEqual([
      { kind: "square", side: 1 },
      { kind: "circle", radius: 3, status: STATUS.OPEN },
    ]);
  });
});

describe("optionalReadingUnknown", () => {
  it("reads a value it cannot read as absent, and a known one as itself", () => {
    const read = Schema.decodeUnknownSync(
      Schema.Struct({ status: optionalReadingUnknown(statusSchema) }),
    );

    expect(read({ status: "archived" })).toEqual({});
    expect(read({ status: STATUS.OPEN })).toEqual({ status: STATUS.OPEN });
  });
});

describe("strictReadSets", () => {
  it("finds a strict set and a set beneath a reader's kinds, and passes a tolerant one and the kinds", () => {
    const answer = Schema.Struct({
      status: statusSchema,
      tolerant: literalsReadingUnknown(Object.values(STATUS), STATUS.CLOSED),
      figures: arrayReadingKnown(figureSchema),
      absent: optionalReadingUnknown(statusSchema),
      marked: arrayReadingKnown(
        Schema.Struct({ kind: itemKind(statusSchema), status: statusSchema }),
      ),
      shared: arrayReadingKnown(
        Schema.Union([
          Schema.Struct({ kind: Schema.Literal("circle"), status: statusSchema }),
          Schema.Struct({ kind: Schema.Literal("square"), status: statusSchema }),
        ]),
      ),
    });

    expect(strictReadSets(answer)).toEqual([
      ".figures[].status",
      ".marked[].status",
      ".shared[].status",
      ".status",
    ]);
  });
});
