import { oc } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { arrayReadingKnown, literalsReadingUnknown } from "@repo/wire";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { LIVE_MODE, liveProcedure, liveRead, liveRows, ORDER } from "../src/live-read.js";
import { HOSTED_SERVICE_PATH } from "../src/service-paths.js";
import { printedContract } from "./contract-shape.js";

const listedSchema = Schema.Struct({
  relays: arrayReadingKnown(
    Schema.Struct({ id: Schema.String, state: literalsReadingUnknown(["on", "off"], "off") }),
  ),
  counts: Schema.Record(Schema.String, Schema.Int),
});

const fixtureContract = {
  relays: {
    rename: oc
      .meta(openapi({ method: "PATCH", path: "/api/relays/{id}" }))
      .input(
        Schema.toStandardSchemaV1(
          Schema.Struct({
            name: Schema.String.check(Schema.isMaxLength(80)),
            id: Schema.String,
            note: Schema.optionalKey(Schema.Unknown),
          }),
        ),
      )
      .output(Schema.flip(Schema.Struct({ done: Schema.Literal(true) }))),
    list: oc
      .meta(openapi({ method: "GET", path: "/api/relays" }))
      .output(Schema.flip(listedSchema)),
  },
};

test("a contract's shape names each procedure's path, method, input and output in one order", () => {
  const printed = printedContract(fixtureContract);

  const expected = {
    "relays.list": {
      input: null,
      method: "GET",
      output: {
        additionalProperties: false,
        properties: {
          counts: {
            additionalProperties: { type: "integer" },
            properties: {},
            propertyNames: { type: "string" },
            required: [],
            type: "object",
          },
          relays: {
            items: {
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                state: { enum: ["off", "on"], type: "string" },
              },
              required: ["id", "state"],
              type: "object",
            },
            type: "array",
          },
        },
        required: ["counts", "relays"],
        type: "object",
      },
      path: "/api/relays",
    },
    "relays.rename": {
      input: {
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          name: { maxLength: 80, type: "string" },
          note: {},
        },
        required: ["id", "name"],
        type: "object",
      },
      method: "PATCH",
      output: {
        additionalProperties: false,
        properties: { done: { enum: [true], type: "boolean" } },
        required: ["done"],
        type: "object",
      },
      path: "/api/relays/{id}",
    },
  };

  expect(printed).toBe(`${JSON.stringify(expected, null, 2)}\n`);
  expect(printedContract(fixtureContract)).toBe(printed);
});

test("a live read's shape names the rows each of its parts carries", () => {
  const read = liveRead({
    name: "relays",
    path: HOSTED_SERVICE_PATH.AGENTS,
    params: {},
    mode: LIVE_MODE.SNAPSHOT,
    parts: {
      relays: liveRows({
        row: Schema.Struct({ id: Schema.String, note: Schema.optionalKey(Schema.String) }),
        key: "id",
        order: [["id", ORDER.ASC]],
      }),
    },
  });

  expect(JSON.parse(printedContract({ relays: liveProcedure(read) }))).toMatchObject({
    relays: {
      rows: {
        relays: {
          properties: { id: { type: "string" }, note: { type: "string" } },
          required: ["id"],
        },
      },
    },
  });
});
