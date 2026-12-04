import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  INSTALLED_SKILL_LIST_QUERY,
  INSTALLED_SKILL_PASTE_MAX_CHARS,
  installedSkillContentSchema,
  installedSkillCreateRequestSchema,
  installedSkillDraftRequestSchema,
  installedSkillDraftSchema,
  installedSkillImportRequestSchema,
  installedSkillInstallAnswerSchema,
  installedSkillInstallRequestSchema,
  installedSkillListAnswerSchema,
  installedSkillPreviewRequestSchema,
  installedSkillPreviewSchema,
  installedSkillRemovedAnswerSchema,
  installedSkillUpdateBodySchema,
  installedSkillWrittenAnswerSchema,
} from "../installed-skill-route-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

const PASTE_BODY_BYTES = INSTALLED_SKILL_PASTE_MAX_CHARS * 6 + 16_384;

const SMALL_BODY_BYTES = 1_024;

const INSTALLED_SKILL_PATH = `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/{id}` as const;

const pathId = { id: EffectSchema.String };

const CREATED_STATUS = 201;

export const installedSkillsContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.INSTALLED_SKILLS }))
    .input(
      EffectSchema.Struct({
        [INSTALLED_SKILL_LIST_QUERY.WORKSPACE_ID]: EffectSchema.NonEmptyString,
      }),
    )
    .output(EffectSchema.flip(installedSkillListAnswerSchema)),
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: INSTALLED_SKILL_PATH }))
    .input(EffectSchema.Struct(pathId))
    .output(EffectSchema.flip(installedSkillContentSchema)),
  preview: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
        HOSTED_API_ERROR.GITHUB_UNANSWERED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      ),
    )
    .meta(bodyCap(PASTE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/preview` as const,
      }),
    )
    .input(exactInput(installedSkillPreviewRequestSchema))
    .output(EffectSchema.flip(installedSkillPreviewSchema)),
  install: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
        HOSTED_API_ERROR.GITHUB_UNANSWERED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
        HOSTED_API_ERROR.SKILL_NAME_TAKEN,
      ),
    )
    .meta(bodyCap(PASTE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.INSTALLED_SKILLS,
        successStatus: CREATED_STATUS,
      }),
    )
    .input(exactInput(installedSkillInstallRequestSchema))
    .output(EffectSchema.flip(installedSkillInstallAnswerSchema)),
  importFolder: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
        HOSTED_API_ERROR.SKILL_NAME_TAKEN,
      ),
    )
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/import` as const,
        successStatus: CREATED_STATUS,
      }),
    )
    .input(exactInput(installedSkillImportRequestSchema))
    .output(EffectSchema.flip(installedSkillInstallAnswerSchema)),
  draft: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
        HOSTED_API_ERROR.GITHUB_UNANSWERED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      ),
    )
    .meta(bodyCap(PASTE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/draft` as const,
      }),
    )
    .input(exactInput(installedSkillDraftRequestSchema))
    .output(EffectSchema.flip(installedSkillDraftSchema)),
  create: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
        HOSTED_API_ERROR.SKILL_NAME_TAKEN,
      ),
    )
    .meta(bodyCap(PASTE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/create` as const,
        successStatus: CREATED_STATUS,
      }),
    )
    .input(exactInput(installedSkillCreateRequestSchema))
    .output(EffectSchema.flip(installedSkillWrittenAnswerSchema)),
  update: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.SKILL_FILES_REFUSED,
        HOSTED_API_ERROR.SKILL_NAME_TAKEN,
      ),
    )
    .meta(bodyCap(PASTE_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.PUT, path: INSTALLED_SKILL_PATH, inputStructure: "detailed" }),
    )
    .input(exactBodyInput(EffectSchema.Struct(pathId), installedSkillUpdateBodySchema))
    .output(EffectSchema.flip(installedSkillWrittenAnswerSchema)),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: INSTALLED_SKILL_PATH }))
    .input(EffectSchema.Struct(pathId))
    .output(EffectSchema.flip(installedSkillRemovedAnswerSchema)),
};
