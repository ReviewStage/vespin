import { INSTALLED_SKILLS } from "@repo/agent-runner/protocol";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  frontmatterLinesWithout,
  SKILL_FRONTMATTER,
  SKILL_KEY,
  skillModelInvocable,
} from "@repo/features/skill-file";
import type { SandboxFile } from "@repo/sandbox";
import { SANDBOX_TEMP } from "@repo/sandbox";
import type { AgentSkill } from "../agent-runtime/skills.js";
import { SERVICE_TEMP } from "../sandbox-temp-names.js";

export const NATIVE_SKILLS_PATH = {
  UPLOAD: `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.SKILLS_UPLOAD}`,
  INSTALLED: "/opt/agent/installed-skills",
} as const;

const FILE_MODE = 0o644;

const MANIFEST = {
  name: INSTALLED_SKILLS.PLUGIN,
  description: `The skills you installed into ${PRODUCT_NAME}.`,
} as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

const KEPT_KEYS: ReadonlySet<string> = new Set([SKILL_KEY.NAME, SKILL_KEY.DESCRIPTION]);

const CODEX_SKILL_SETTINGS = "agents/openai.yaml";

const CODEX_EXPLICIT_ONLY = encoder.encode("policy:\n  allow_implicit_invocation: false\n");

function skillFileOf(skill: AgentSkill): Uint8Array {
  const text =
    skill.skillFile === undefined
      ? undefined
      : decoder.decode(skill.skillFile).replace(/^\uFEFF/u, "");

  const fenced = text === undefined ? null : SKILL_FRONTMATTER.exec(text);

  const rest =
    fenced === null ? [] : frontmatterLinesWithout((fenced[1] ?? "").split(/\r?\n/u), KEPT_KEYS);

  const body =
    text === undefined
      ? skill.markdown
      : (fenced === null ? text : text.slice(fenced[0].length)).trim();

  const frontmatter = [
    `${SKILL_KEY.NAME}: ${skill.name}`,
    `${SKILL_KEY.DESCRIPTION}: ${JSON.stringify(skill.description)}`,
    ...rest,
  ].join("\n");

  return encoder.encode(`---\n${frontmatter}\n---\n\n${body}\n`);
}

function siblingFiles(skill: AgentSkill): Readonly<Record<string, Uint8Array>> {
  const files = skill.files ?? {};

  if (skill.skillFile === undefined || CODEX_SKILL_SETTINGS in files) return files;

  return skillModelInvocable(decoder.decode(skill.skillFile))
    ? files
    : { ...files, [CODEX_SKILL_SETTINGS]: CODEX_EXPLICIT_ONLY };
}

export function nativeSkillFiles(
  skills: readonly AgentSkill[],
  upload: string,
): readonly SandboxFile[] {
  if (skills.length === 0) return [];
  const root = `${upload}/${INSTALLED_SKILLS.SKILLS}`;

  const manifest: SandboxFile = {
    path: `${upload}/${INSTALLED_SKILLS.MANIFEST}`,
    contents: encoder.encode(`${JSON.stringify(MANIFEST, null, 2)}\n`),
    mode: FILE_MODE,
  };

  return [
    manifest,
    ...skills.flatMap((skill) => [
      { path: `${root}/${skill.name}/SKILL.md`, contents: skillFileOf(skill), mode: FILE_MODE },
      ...Object.entries(siblingFiles(skill)).map(([path, contents]) => ({
        path: `${root}/${skill.name}/${path}`,
        contents,
        mode: FILE_MODE,
      })),
    ]),
  ];
}
