import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  taskSectionsAnswerSchema,
  taskSectionsWrittenSchema,
  taskSectionWriteSchema,
} from "../task-section-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const WRITE_BODY_BYTES = 2_048;

export const taskSectionsContract = {
  list: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.TASK_SECTIONS }))
    .output(EffectSchema.flip(taskSectionsAnswerSchema)),
  write: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.ALREADY_WRITTEN,
        HOSTED_API_ERROR.ID_TAKEN,
        HOSTED_API_ERROR.ALREADY_EXISTS,
      ),
    )
    .meta(bodyCap(WRITE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.TASK_SECTIONS }))
    .input(exactInput(taskSectionWriteSchema))
    .output(EffectSchema.flip(taskSectionsWrittenSchema)),
};
