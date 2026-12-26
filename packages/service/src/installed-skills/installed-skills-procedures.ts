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

export function installedSkillsProcedures(seams: InstalledSkillsProcedureSeams) {
  const skills = hosted.installedSkills.use(accountMiddleware(seams.resolveUserId));

  return {
    list: skills.list.effect(function* ({ input, context: { db } }) {
      return yield* listSkills(db, input.workspaceId);
    }),

    read: skills.read.effect(function* ({ input, context: { db } }) {
      return yield* readSkill(db, input.id);
    }),

    preview: skills.preview.effect(function* ({ input, context: { db } }) {
      return yield* previewSkillPaste(db, input);
    }),

    install: skills.install.effect(function* ({ input, context: { db } }) {
      return yield* installSkills(db, input);
    }),

    importFolder: skills.importFolder.effect(function* ({ input, context: { db } }) {
      return yield* importSkill(db, input);
    }),

    draft: skills.draft.effect(function* ({ input, context: { db } }) {
      return yield* draftSkillPaste(db, input);
    }),

    create: skills.create.effect(function* ({ input, context: { db } }) {
      return yield* createSkill(db, input);
    }),

    update: skills.update.effect(function* ({ input: { params, body }, context: { db } }) {
      return yield* updateSkill(db, params.id, body.form);
    }),

    remove: skills.remove.effect(function* ({ input, context: { db } }) {
      return yield* removeSkill(db, input.id);
    }),
  };
}
