import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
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
} from "./installed-skills-wire.js";
import { INSTALLED_SKILLS_PATH } from "./paths.js";

const PASTE_BODY_BYTES = INSTALLED_SKILL_PASTE_MAX_CHARS * 6 + 16_384;

const SMALL_BODY_BYTES = 1_024;

const INSTALLED_SKILL_PATH = `${INSTALLED_SKILLS_PATH}/{id}` as const;

const pathIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

const CREATED_STATUS = 201;

const SINCE = 36;

export const installedSkillOperations = [
  query({
    name: "installedSkills.list",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INSTALLED_SKILLS_PATH,
    input: EffectSchema.Struct({
      [INSTALLED_SKILL_LIST_QUERY.WORKSPACE_ID]: EffectSchema.NonEmptyString,
    }),
    output: installedSkillListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "installedSkills.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INSTALLED_SKILL_PATH,
    input: pathIdSchema,
    output: installedSkillContentSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  call({
    name: "installedSkills.preview",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/preview`,
    input: exactInput(installedSkillPreviewRequestSchema),
    output: installedSkillPreviewSchema,
    bodyCapBytes: PASTE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
    ],
  }),
  mutation({
    name: "installedSkills.install",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: INSTALLED_SKILLS_PATH,
    input: exactInput(installedSkillInstallRequestSchema),
    output: installedSkillInstallAnswerSchema,
    successStatus: CREATED_STATUS,
    bodyCapBytes: PASTE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      HOSTED_API_ERROR.SKILL_NAME_TAKEN,
    ],
  }),
  mutation({
    name: "installedSkills.importFolder",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/import`,
    input: exactInput(installedSkillImportRequestSchema),
    output: installedSkillInstallAnswerSchema,
    successStatus: CREATED_STATUS,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      HOSTED_API_ERROR.SKILL_NAME_TAKEN,
    ],
  }),
  call({
    name: "installedSkills.draft",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/draft`,
    input: exactInput(installedSkillDraftRequestSchema),
    output: installedSkillDraftSchema,
    bodyCapBytes: PASTE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
    ],
  }),
  mutation({
    name: "installedSkills.create",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/create`,
    input: exactInput(installedSkillCreateRequestSchema),
    output: installedSkillWrittenAnswerSchema,
    successStatus: CREATED_STATUS,
    bodyCapBytes: PASTE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      HOSTED_API_ERROR.SKILL_NAME_TAKEN,
    ],
  }),
  mutation({
    name: "installedSkills.update",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: INSTALLED_SKILL_PATH,
    input: exactBodyInput(pathIdSchema, installedSkillUpdateBodySchema),
    output: installedSkillWrittenAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: PASTE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.SKILL_FILES_REFUSED,
      HOSTED_API_ERROR.SKILL_NAME_TAKEN,
    ],
  }),
  mutation({
    name: "installedSkills.remove",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: INSTALLED_SKILL_PATH,
    input: pathIdSchema,
    output: installedSkillRemovedAnswerSchema,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
