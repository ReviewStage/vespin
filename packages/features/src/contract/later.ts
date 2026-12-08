import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  laterChangeRequestSchema,
  laterListedSchema,
  laterPutRequestSchema,
  laterRemovedSchema,
  laterWrittenSchema,
} from "../later-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

const LATER_BODY_BYTES = 1_024;

const LATER_ITEM_PATH = `${HOSTED_SERVICE_PATH.LATER}/{id}` as const;

const laterProcedure = declaredProcedure.errors(
  refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN),
);

const pathIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

export const laterContract = {
  list: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.LATER }))
    .output(EffectSchema.flip(laterListedSchema)),
  put: laterProcedure
    .meta(bodyCap(LATER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.LATER }))
    .input(exactInput(laterPutRequestSchema))
    .output(EffectSchema.flip(laterWrittenSchema)),
  change: laterProcedure
    .meta(bodyCap(LATER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: LATER_ITEM_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(pathIdSchema, laterChangeRequestSchema))
    .output(EffectSchema.flip(laterWrittenSchema)),
  remove: laterProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: LATER_ITEM_PATH }))
    .input(pathIdSchema)
    .output(EffectSchema.flip(laterRemovedSchema)),
};
