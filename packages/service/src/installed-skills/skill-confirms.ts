import { SKILL_PASTE_KIND } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { writtenSkillFileOf } from "@repo/features/skill-install";
import { parseSkillPaste } from "@repo/features/skill-paste";
import { Effect, Schema } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { SetupConfirm } from "../inbox/setup-confirm.js";
import { installSkills, removeSkill } from "./installed-skills.js";

interface PinnedSource {
  readonly owner: string;
  readonly repo: string;
  readonly sha: string;
  readonly path: string;
  readonly skills: readonly string[];
}

const isText = Schema.is(Schema.String);

export function pinnedSkillCommand(source: PinnedSource): string {
  const folder = source.path === "" ? "" : `/${source.path}`;
  const link = `https://github.com/${source.owner}/${source.repo}/tree/${source.sha}${folder}`;

  return ["npx skills add", link, ...source.skills.map((name) => `--skill ${name}`)].join(" ");
}

function installConfirmed(scope: InstalledSkillScope): SetupConfirm {
  return (reach, ask) => {
    const written = writtenSkillFileOf(ask);

    if (written !== undefined) {
      return Effect.succeed(
        Effect.asVoid(
          installSkills(reach.userId, { text: written, workspaceId: reach.workspaceId, scope }),
        ),
      );
    }

    const text = ask.change?.to;
    const paste = isText(text) ? parseSkillPaste(text) : undefined;

    if (
      !isText(text) ||
      paste?.kind !== SKILL_PASTE_KIND.SOURCE ||
      paste.ref === undefined ||
      paste.skills.length === 0
    ) {
      return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    return Effect.succeed(
      Effect.asVoid(
        installSkills(reach.userId, {
          text,
          workspaceId: reach.workspaceId,
          scope,
          skills: paste.skills,
          sha: paste.ref,
        }),
      ),
    );
  };
}

const removeConfirmed: SetupConfirm = (reach, ask) => {
  const id = ask.change?.from;

  if (!isText(id) || id === "") return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return Effect.succeed(Effect.asVoid(removeSkill(reach.userId, id)));
};

export const SKILL_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [SKILL_SETUP_KEY.INSTALL_PERSONAL, installConfirmed(INSTALLED_SKILL_SCOPE.PERSONAL)],
  [SKILL_SETUP_KEY.INSTALL_WORKSPACE, installConfirmed(INSTALLED_SKILL_SCOPE.WORKSPACE)],
  [SKILL_SETUP_KEY.REMOVE, removeConfirmed],
]);
