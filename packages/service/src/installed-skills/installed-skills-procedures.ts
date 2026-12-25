import { presentedClient } from "@repo/features/client-identity";
import {
  type InstalledSkillDraft,
  SKILL_DRAFT_KIND,
} from "@repo/features/installed-skill-route-wire";
import { FRONTMATTER_INVOCATION_API_VERSION, toggledSkillForm } from "@repo/features/skill-form";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  createSkill,
  draftSkillPaste,
  importSkill,
  installSkills,
  listSkills,
  previewSkillPaste,
  readSkill,
  removeSkill,
  updateSkill,
} from "./installed-skills.js";

export interface InstalledSkillsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function draftForClient(draft: InstalledSkillDraft, request: Request): InstalledSkillDraft {
  const client = presentedClient(request.headers);

  if (
    draft.kind !== SKILL_DRAFT_KIND.DRAFT ||
    (client !== undefined && client.apiVersion >= FRONTMATTER_INVOCATION_API_VERSION)
  ) {
    return draft;
  }

  return { ...draft, form: toggledSkillForm(draft.form) };
}

export function installedSkillsProcedures(seams: InstalledSkillsProcedureSeams) {
  const skills = hosted.installedSkills.use(accountMiddleware(seams.resolveUserId));

  return {
    list: skills.list.effect(function* ({ input, context: { userId } }) {
      return yield* listSkills(userId, input.workspaceId);
    }),

    read: skills.read.effect(function* ({ input, context: { userId } }) {
      return yield* readSkill(userId, input.id);
    }),

    preview: skills.preview.effect(function* ({ input, context: { userId } }) {
      return yield* previewSkillPaste(userId, input);
    }),

    install: skills.install.effect(function* ({ input, context: { userId } }) {
      return yield* installSkills(userId, input);
    }),

    importFolder: skills.importFolder.effect(function* ({ input, context: { userId } }) {
      return yield* importSkill(userId, input);
    }),

    draft: skills.draft.effect(function* ({ input, context: { userId, request } }) {
      return draftForClient(yield* draftSkillPaste(userId, input), request);
    }),

    create: skills.create.effect(function* ({ input, context: { userId } }) {
      return yield* createSkill(userId, input);
    }),

    update: skills.update.effect(function* ({ input: { params, body }, context: { userId } }) {
      return yield* updateSkill(userId, params.id, body.form);
    }),

    remove: skills.remove.effect(function* ({ input, context: { userId } }) {
      return yield* removeSkill(userId, input.id);
    }),
  };
}
