import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  laterChangeRequestSchema,
  laterListedSchema,
  laterPutRequestSchema,
  laterRemovedSchema,
  laterWrittenSchema,
} from "./later-wire.js";

const BODY_BYTES = 1_024;

export const LATER_PATH = "/api/later";

const LATER_ITEM_PATH = `${LATER_PATH}/{id}` as const;

const pathIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

const SINCE = 36;

const WRITE_REFUSALS = [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN] as const;

export const laterOperations = [
  query({
    name: "later.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: LATER_PATH,
    output: laterListedSchema,
  }),
  mutation({
    name: "later.put",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: LATER_PATH,
    input: exactInput(laterPutRequestSchema),
    output: laterWrittenSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: WRITE_REFUSALS,
  }),
  mutation({
    name: "later.change",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: LATER_ITEM_PATH,
    input: exactBodyInput(pathIdSchema, laterChangeRequestSchema),
    output: laterWrittenSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: BODY_BYTES,
    refuses: WRITE_REFUSALS,
  }),
  mutation({
    name: "later.remove",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: LATER_ITEM_PATH,
    input: pathIdSchema,
    output: laterRemovedSchema,
    refuses: WRITE_REFUSALS,
  }),
] as const;
