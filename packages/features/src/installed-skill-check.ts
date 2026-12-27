import { PROVIDER_CREDENTIAL_PATTERNS } from "./credential-shape.js";
import {
  holdsFileTooLarge,
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_REFUSAL,
  type InstalledSkillRefusal,
} from "./installed-skill-wire.js";
import { readSkillFile, SKILL_FILE_BOUNDS, SKILL_KEY, SKILL_NAME_RULE } from "./skill-file.js";

export interface SkillFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface SkillHead {
  readonly name: string;
  readonly description: string;
  readonly userInvocable: boolean;
}

export function fileText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

export function skillHead(markdown: string, fallbackName: string): SkillHead {
  const keys = readSkillFile(markdown)?.keys;

  return {
    name: keys?.get(SKILL_KEY.NAME)?.trim() || fallbackName,
    description: keys?.get(SKILL_KEY.DESCRIPTION)?.trim() ?? "",
    userInvocable: keys?.get(SKILL_KEY.USER_INVOCABLE)?.trim() !== "false",
  };
}

export function skillRefusal(
  head: Pick<SkillHead, "name" | "description">,
  files: readonly SkillFile[],
): InstalledSkillRefusal | undefined {
  const main = files.find((file) => file.path === INSTALLED_SKILL_MAIN_FILE);

  if (main === undefined) return INSTALLED_SKILL_REFUSAL.NO_SKILL_FILE;

  if (
    holdsFileTooLarge(files.map((file) => file.bytes.byteLength)) ||
    main.bytes.byteLength > SKILL_FILE_BOUNDS.MAX_FILE_BYTES
  ) {
    return INSTALLED_SKILL_REFUSAL.TOO_LARGE;
  }

  if (!SKILL_NAME_RULE.test(head.name) || head.description === "") {
    return INSTALLED_SKILL_REFUSAL.SKILL_FILE_INVALID;
  }

  const texts = files.map((file) => fileText(file.bytes));

  if (texts.some((text) => PROVIDER_CREDENTIAL_PATTERNS.some((pattern) => pattern.test(text)))) {
    return INSTALLED_SKILL_REFUSAL.CREDENTIAL;
  }

  return undefined;
}
