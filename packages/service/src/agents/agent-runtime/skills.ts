import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type InstalledSkillWithFiles,
  sessionInstalledSkills,
} from "@repo/database/models/installed-skill-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { INSTALLED_SKILL_MAIN_FILE } from "@repo/features/installed-skill-wire";
import { readSkillFile } from "@repo/features/skill-file";
import { Effect, Option } from "effect";
import {
  type LinkedSkillServices,
  refreshLinkedSkills,
} from "../../installed-skills/linked-skills.js";

export interface AgentSkill {
  readonly name: string;
  readonly description: string;
  readonly markdown: string;
  readonly files?: Readonly<Record<string, Uint8Array>>;
  readonly skillFile?: Uint8Array;
}

type WorkspaceOf = Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;

function installedAgentSkill(skill: InstalledSkillWithFiles): AgentSkill | undefined {
  const main = skill.files.find((file) => file.path === INSTALLED_SKILL_MAIN_FILE);

  if (main === undefined) return undefined;
  const siblings = skill.files.filter((file) => file.path !== INSTALLED_SKILL_MAIN_FILE);
  const text = new TextDecoder("utf-8", { fatal: false }).decode(main.bytes);
  const body = readSkillFile(text)?.body ?? text.replace(/^\uFEFF/u, "").trim();

  const offered = {
    name: skill.name,
    description: skill.description,
    markdown: body,
    skillFile: main.bytes,
  };

  if (siblings.length === 0) return offered;

  return { ...offered, files: Object.fromEntries(siblings.map((file) => [file.path, file.bytes])) };
}

export const readInstalledSkills = /* @__PURE__ */ Effect.fn("web/installedSkills")(function* (
  target: ConversationTarget,
  workspaceOf: WorkspaceOf,
): Effect.fn.Return<readonly AgentSkill[], StoreFailure, LinkedSkillServices> {
  const workspace = Option.getOrNull(yield* workspaceOf);
  const db = yield* memberDb(target.userId);
  yield* refreshLinkedSkills(db, workspace);
  const installed = yield* sessionInstalledSkills(db, workspace);

  const skills: AgentSkill[] = [];

  for (const skill of installed) {
    const offered = installedAgentSkill(skill);

    if (offered === undefined) {
      yield* Effect.logWarning(
        `The installed skill ${skill.id} of conversation ${target.conversationId} was left out: it holds no SKILL.md`,
      );
    } else {
      skills.push(offered);
    }
  }

  return skills;
});

export function skillsUnread(target: ConversationTarget, failure: StoreFailure) {
  return Effect.logWarning(
    `The installed skills of conversation ${target.conversationId} were not read: ${failure._tag}`,
  );
}

export function installedSkills(
  target: ConversationTarget,
  workspaceOf: WorkspaceOf,
): Effect.Effect<readonly AgentSkill[], never, LinkedSkillServices> {
  return Effect.catch(readInstalledSkills(target, workspaceOf), (failure) =>
    Effect.as(skillsUnread(target, failure), []),
  );
}

export function mergedSkills(sources: readonly (readonly AgentSkill[])[]): readonly AgentSkill[] {
  const offered = new Map<string, AgentSkill>();

  for (const skill of sources.flat()) {
    if (!offered.has(skill.name)) offered.set(skill.name, skill);
  }

  return [...offered.values()];
}
