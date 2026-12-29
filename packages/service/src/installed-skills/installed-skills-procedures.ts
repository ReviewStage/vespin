import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  createSkill,
  discoverSkills,
  draftSkillPaste,
  importSkill,
  installSkills,
  linkSkills,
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
  const resource = hosted.installedSkills.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["installedSkills.list"], function* ({ input, db }) {
      return yield* listSkills(db, input.workspaceId);
    }),

    read: handle(hostedOperations["installedSkills.read"], function* ({ input, db }) {
      return yield* readSkill(db, input.id);
    }),

    preview: handle(hostedOperations["installedSkills.preview"], function* ({ input, db }) {
      return yield* previewSkillPaste(db, input);
    }),

    install: handle(hostedOperations["installedSkills.install"], function* ({ input, db }) {
      return yield* installSkills(db, input);
    }),

    importFolder: handle(
      hostedOperations["installedSkills.importFolder"],
      function* ({ input, db }) {
        return yield* importSkill(db, input);
      },
    ),

    discover: handle(hostedOperations["installedSkills.discover"], function* ({ input, db }) {
      return yield* discoverSkills(db, input);
    }),

    link: handle(hostedOperations["installedSkills.link"], function* ({ input, db }) {
      return yield* linkSkills(db, input);
    }),

    draft: handle(hostedOperations["installedSkills.draft"], function* ({ input, db }) {
      return yield* draftSkillPaste(db, input);
    }),

    create: handle(hostedOperations["installedSkills.create"], function* ({ input, db }) {
      return yield* createSkill(db, input);
    }),

    update: handle(
      hostedOperations["installedSkills.update"],
      function* ({ input: { params, body }, db }) {
        return yield* updateSkill(db, params.id, body.form);
      },
    ),

    remove: handle(hostedOperations["installedSkills.remove"], function* ({ input, db }) {
      return yield* removeSkill(db, input.id);
    }),
  });
}
