import { Option, Schema } from "effect";
import { SKILL_PASTE_KIND } from "./installed-skill-route-wire.js";
import { SKILL_SETUP_KEY } from "./installed-skill-wire.js";
import { parseSkillPaste } from "./skill-paste.js";

export interface SkillInstall {
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly sha: string | undefined;
  readonly skills: readonly string[];
}

const isText = Schema.is(Schema.String);

const INSTALL_KEYS: ReadonlySet<string> = new Set([
  SKILL_SETUP_KEY.INSTALL_PERSONAL,
  SKILL_SETUP_KEY.INSTALL_WORKSPACE,
]);

const writtenSkillSchema = Schema.Struct({ skillFile: Schema.NonEmptyString });

export type WrittenSkillProposal = typeof writtenSkillSchema.Type;

const readWrittenSkill = Schema.decodeUnknownOption(writtenSkillSchema);

export function writtenSkillFileOf(ask: {
  readonly key: string;
  readonly proposal?: unknown;
}): string | undefined {
  if (!INSTALL_KEYS.has(ask.key)) return undefined;

  return Option.getOrUndefined(readWrittenSkill(ask.proposal))?.skillFile;
}

export function skillInstallOf(ask: {
  readonly key: string;
  readonly change?: { readonly to: unknown } | undefined;
}): SkillInstall | undefined {
  const command = ask.change?.to;

  if (!INSTALL_KEYS.has(ask.key) || !isText(command)) return undefined;
  const paste = parseSkillPaste(command);

  if (paste.kind !== SKILL_PASTE_KIND.SOURCE || paste.skills.length === 0) return undefined;

  return {
    owner: paste.owner,
    repo: paste.repo,
    path: paste.path,
    sha: paste.ref,
    skills: [...new Set(paste.skills)],
  };
}
