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
  installedSkillDiscoverAnswerSchema,
  installedSkillDiscoverRequestSchema,
  installedSkillDraftRequestSchema,
  installedSkillDraftSchema,
  installedSkillImportRequestSchema,
  installedSkillInstallAnswerSchema,
  installedSkillInstallRequestSchema,
  installedSkillLinkRequestSchema,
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

const LINKS_SINCE = 40;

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
    expose: {
      cli: {
        command: ["skills", "list"],
        description: "List the skills installed for your agents: the workspace's, then yours",
        flagByInput: {},
      },
      memberTool: {
        name: "list_installed_skills",
        description:
          "List the skills installed into a workspace the member belongs to that the member's agents load, as Settings › Skills lists them: the member's own and the workspace's.",
      },
    },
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
    expose: {
      cli: {
        command: ["skills", "view"],
        description: "Print a skill's SKILL.md and list its files",
        flagByInput: {
          id: { name: "skill", description: "The skill, by its id" },
        },
      },
      memberTool: {
        name: "read_installed_skill",
        description:
          "Read one installed skill the member sees, by its id, as its View in Settings › Skills shows it: its SKILL.md whole, and every file it holds with its size.",
      },
    },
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
    expose: {
      memberTool: {
        name: "preview_skill_install",
        description:
          "Read what installing from a source would install, as Add skill in Settings › Skills shows it before its Install, installing nothing. A GitHub source is read at the commit its ref stands at now, through the workspace's GitHub installation, and every skill folder there is listed, with the ones the source names marked selected; a skill's text answers the name and summary its frontmatter declares. Installing a skill hands outside instructions to the member's agents, so show the member what this answers before install_skill.",
      },
    },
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
    expose: {
      cli: {
        command: ["skills", "install"],
        description: "Install skills from GitHub or a skill's text, after previewing them",
        flagByInput: {
          text: {
            name: "source",
            description:
              "A GitHub repository (owner/name or its address), a link to one of its folders, an `npx skills add` line, or - for a skill's text on stdin",
          },
          scope: {
            name: "scope",
            description: "personal (yours alone) or workspace (every member's agents)",
          },
          skills: {
            name: "skill",
            description:
              "From a repository, a skill to install by name; repeat it for several. Defaults to the ones the source names, or the one there is",
          },
          name: { name: "name", description: "For a skill's text, the name to install it by" },
          description: {
            name: "description",
            description: "For a skill's text, the description to install it by",
          },
        },
      },
      memberTool: {
        name: "install_skill",
        description:
          "Install skills from a source for the member's agents, as Add skill's Install in Settings › Skills does once its preview is shown: call preview_skill_install first, show the member what it answered, and install only what they chose. Pass install of the kind the preview answered: source with the skills to install and the commit sha the preview answered, so the files installed are the ones shown; or text with the name and summary to install the skill by. Every skill asked is installed or none is.",
      },
    },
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
    name: "installedSkills.discover",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: LINKS_SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/discover`,
    input: exactInput(installedSkillDiscoverRequestSchema),
    output: installedSkillDiscoverAnswerSchema,
    bodyCapBytes: SMALL_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
  mutation({
    name: "installedSkills.link",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: LINKS_SINCE,
    method: HTTP_METHOD.POST,
    path: `${INSTALLED_SKILLS_PATH}/link`,
    input: exactInput(installedSkillLinkRequestSchema),
    output: installedSkillInstallAnswerSchema,
    successStatus: CREATED_STATUS,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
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
    expose: {
      cli: {
        command: ["skills", "remove"],
        description: "Remove an installed skill and its files",
        flagByInput: {
          id: { name: "skill", description: "The skill, by its id" },
        },
      },
      memberTool: {
        name: "remove_installed_skill",
        description:
          "Remove an installed skill the member may remove, by its id, with its files, as its Delete in Settings › Skills does: agents started afterwards no longer load it, a workspace's skill for every member of the workspace, and installing it again takes its source again. The member may remove their own personal skills, and a workspace's skill they installed or, as an owner or admin, any of the workspace's. Remove one only when the member asks for it.",
      },
    },
  }),
] as const;
