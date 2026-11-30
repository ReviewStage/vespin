/**
 * native-skills.ts -- the skills a member installed into the app as a native harness finds them: whole skill folders, `SKILL.md` and its files, in one folder of the sandbox, written as it opens.
 *
 * Claude Code and Codex find skills on disk, so the launch writes the ones
 * `nativeSkills` answers (`./skills.ts`), the repository's
 * left to the checkout, into the folder laid out as the
 * runner's protocol says (`INSTALLED_SKILLS`): a Claude Code local plugin,
 * whose `skills/` is Codex's extra skills root as it stands. Nothing is
 * written into the checkout, so nothing is committed and the repository's
 * own skills stay as they are.
 *
 * The files are uploaded as the sandbox's default user to `UPLOAD`, and the
 * launch, as root, moves them to `INSTALLED`, where only root writes and
 * every user reads (`runner-sessions.ts`'s launch script), as the runner's
 * bundle is. Written once, as the sandbox opens, so the session keeps the
 * skills it opened with, which its persisted disk keeps across a stop.
 *
 * A skill no model may load on its own says so in its frontmatter
 * (`disable-model-invocation: true`), as Claude Code and Cursor read it;
 * Codex reads its `agents/openai.yaml` instead, which is written beside it
 * (`allow_implicit_invocation: false`), so the one flag holds in each.
 */

import { INSTALLED_SKILLS } from "@repo/agent-runner/protocol";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { frontmatterLinesWithout, SKILL_FRONTMATTER, SKILL_KEY } from "@repo/features/skill-file";
import { skillFormOf } from "@repo/features/skill-form";
import type { SandboxFile } from "@repo/sandbox";
import type { AgentSkill } from "../agent-runtime/skills.js";

/** Where the installed skills stand: uploaded as the default user, then where root installs them, which a launch's config names. */
export const NATIVE_SKILLS_PATH = {
  UPLOAD: "/tmp/agent-installed-skills",
  INSTALLED: "/opt/agent/installed-skills",
} as const;

/** The mode each file is written with; root's install makes them every user's to read. */
const FILE_MODE = 0o644;

/** The plugin's manifest, which names it, so Claude Code lists its skills as `workspace:<name>`. */
const MANIFEST = {
  name: INSTALLED_SKILLS.PLUGIN,
  description: `The skills you installed into ${PRODUCT_NAME}.`,
} as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

/** The keys we write from what we keep of the skill, over whatever the file says. */
const KEPT_KEYS: ReadonlySet<string> = new Set([SKILL_KEY.NAME, SKILL_KEY.DESCRIPTION]);

/** Codex's per-skill settings file, from the skill's folder, which says whether Codex may load it on its own. */
const CODEX_SKILL_SETTINGS = "agents/openai.yaml";

/** Codex's settings for a skill no model loads on its own: only `$name` runs it. */
const CODEX_EXPLICIT_ONLY = encoder.encode("policy:\n  allow_implicit_invocation: false\n");

/**
 * A skill's `SKILL.md` as the harness reads it: its body and every key of
 * its frontmatter as installed, under the name and description we keep
 * of it, which both harnesses list it by. Note that the two are written
 * from the store rather than kept from the file, because a file may name
 * none or describe it in words an update has since replaced.
 */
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

  // A double-quoted scalar, which JSON spells as YAML reads it.
  const frontmatter = [
    `${SKILL_KEY.NAME}: ${skill.name}`,
    `${SKILL_KEY.DESCRIPTION}: ${JSON.stringify(skill.description)}`,
    ...rest,
  ].join("\n");

  return encoder.encode(`---\n${frontmatter}\n---\n\n${body}\n`);
}

/**
 * A skill's files beside its `SKILL.md`, and Codex's settings saying only
 * `$name` runs it where the `SKILL.md` keeps every model from loading it
 * on its own (`disable-model-invocation: true`), which Claude Code and
 * Cursor read from the frontmatter but Codex does not; a skill carrying
 * its own settings keeps them.
 */
function siblingFiles(skill: AgentSkill): Readonly<Record<string, Uint8Array>> {
  const files = skill.files ?? {};

  if (skill.skillFile === undefined || CODEX_SKILL_SETTINGS in files) return files;

  return skillFormOf(decoder.decode(skill.skillFile)).modelInvocable
    ? files
    : { ...files, [CODEX_SKILL_SETTINGS]: CODEX_EXPLICIT_ONLY };
}

/** The files the skills are uploaded as, under the machine's upload folder (`UPLOAD` in a sandbox): the plugin's manifest and each skill's folder; none where there are no skills, so nothing is installed. */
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
