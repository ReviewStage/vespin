import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  DESCRIPTION_ATTACHMENT_STATUS,
  descriptionAttachmentAnswerSchema,
  descriptionAttachmentRequestSchema,
} from "../description-attachment-wire.js";
import { pageFrameAnswerSchema } from "../page-frame-answer.js";
import { taskPagesAnswerSchema, taskPageVersionAnswerSchema } from "../page-wire.js";
import { PICTURE_BOUNDS } from "../picture-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  taskFileAnswerSchema,
  taskSkillsAnswerSchema,
  taskSkillsQueryFields,
  taskTreeAnswerSchema,
} from "../task-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, navigable, refuses } from "./base.js";

const PICTURE_BODY_BYTES =
  Math.ceil(Math.max(PICTURE_BOUNDS.MAX_BYTES, PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES) / 3) * 4 +
  1_024;

export const TASK_FILE_QUERY_FLAG = "1";

const QUERY_FLAG = EffectSchema.Literal(TASK_FILE_QUERY_FLAG);

const taskInputSchema = EffectSchema.Struct({ id: EffectSchema.String });

export const taskFileQueryFields = {
  path: EffectSchema.optionalKey(EffectSchema.String),
  first: EffectSchema.optionalKey(EffectSchema.String),
  last: EffectSchema.optionalKey(EffectSchema.String),
  raw: EffectSchema.optionalKey(QUERY_FLAG),
  ref: EffectSchema.optionalKey(EffectSchema.String),
};

const taskFileQuerySchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  ...taskFileQueryFields,
});

const taskTreeQuerySchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  path: EffectSchema.optionalKey(EffectSchema.String),
  recursive: EffectSchema.optionalKey(QUERY_FLAG),
});

const taskPageVersionSchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  page: EffectSchema.String,
  version: EffectSchema.String,
});

const taskPageNewestSchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  page: EffectSchema.String,
});

const pictureKeptSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(DESCRIPTION_ATTACHMENT_STATUS)),
  body: descriptionAttachmentAnswerSchema,
});

const TASK_PATH = `${HOSTED_SERVICE_PATH.TASKS}/{id}` as const;

const NOT_FOUND = refuses(HOSTED_API_ERROR.NOT_FOUND);

export const taskFilesContract = {
  file: declaredProcedure
    .errors(NOT_FOUND)
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${TASK_PATH}/file` }))
    .input(taskFileQuerySchema)
    .output(EffectSchema.flip(taskFileAnswerSchema)),
  tree: declaredProcedure
    .errors(NOT_FOUND)
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${TASK_PATH}/tree` }))
    .input(taskTreeQuerySchema)
    .output(EffectSchema.flip(taskTreeAnswerSchema)),
  skills: declaredProcedure
    .errors(NOT_FOUND)
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${TASK_PATH}/skills` }))
    .input(EffectSchema.Struct({ ...taskInputSchema.fields, ...taskSkillsQueryFields }))
    .output(EffectSchema.flip(taskSkillsAnswerSchema)),
  keepPicture: declaredProcedure
    .errors(NOT_FOUND)
    .meta(bodyCap(PICTURE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${TASK_PATH}/attachments`,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(taskInputSchema, descriptionAttachmentRequestSchema))
    .output(EffectSchema.flip(pictureKeptSchema)),
  pages: declaredProcedure
    .errors(NOT_FOUND)
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${TASK_PATH}/pages` }))
    .input(taskInputSchema)
    .output(EffectSchema.flip(taskPagesAnswerSchema)),
  page: declaredProcedure
    .errors(NOT_FOUND)
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: `${TASK_PATH}/pages/{page}/versions/{version}`,
      }),
    )
    .input(taskPageVersionSchema)
    .output(EffectSchema.flip(taskPageVersionAnswerSchema)),
  newestPage: declaredProcedure
    .errors(NOT_FOUND)
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${TASK_PATH}/pages/{page}` }))
    .input(taskPageNewestSchema)
    .output(EffectSchema.flip(taskPageVersionAnswerSchema)),
  pageFrame: navigable(
    declaredProcedure
      .errors(NOT_FOUND)
      .meta(
        openapi({
          method: HTTP_METHOD.GET,
          path: `${TASK_PATH}/pages/{page}/versions/{version}/frame`,
          outputStructure: "detailed",
        }),
      )
      .input(taskPageVersionSchema)
      .output(EffectSchema.flip(pageFrameAnswerSchema)),
  ),
};
