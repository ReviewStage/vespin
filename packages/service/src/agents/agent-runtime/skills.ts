import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type InstalledSkillFile,
  type InstalledSkillWithFiles,
  sessionInstalledSkills,
} from "@repo/database/models/installed-skill-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { INSTALLED_SKILL_MAIN_FILE } from "@repo/features/installed-skill-wire";
import { readSkillFile } from "@repo/features/skill-file";
import { Effect, Option } from "effect";
import { logBlobStoreFailure } from "../../storage/blob-store.js";
import { skillFileBytes } from "../../storage/skill-file-blobs.js";

export interface AgentSkill {
  readonly name: string;
  readonly description: string;
  readonly markdown: string;
  readonly files?: Readonly<Record<string, Uint8Array>>;
  readonly skillFile?: Uint8Array;
}

type WorkspaceOf = Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;

const SKILLS_READ_AT_ONCE = 8;

function installedAgentSkill(
  skill: InstalledSkillWithFiles,
  files: readonly InstalledSkillFile[],
): AgentSkill | undefined {
  const main = files.find((file) => file.path === INSTALLED_SKILL_MAIN_FILE);

  if (main === undefined) return undefined;
  const siblings = files.filter((file) => file.path !== INSTALLED_SKILL_MAIN_FILE);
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

export const installedSkills = /* @__PURE__ */ Effect.fn("web/installedSkills")(function* (
  target: ConversationTarget,
  workspaceOf: WorkspaceOf,
): Effect.fn.Return<readonly AgentSkill[], never, DatabaseServices> {
  const offeredSkills = Effect.gen(function* () {
    const workspace = yield* workspaceOf;

    return yield* sessionInstalledSkills(
      yield* memberDb(target.userId),
      Option.getOrNull(workspace),
    );
  });

  const installed = yield* offeredSkills.pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `The installed skills of conversation ${target.conversationId} were not read: ${failure._tag}`,
        ),
        [],
      ),
    ),
  );

  const skills: AgentSkill[] = [];

  const read = yield* Effect.forEach(
    installed,
    (skill) =>
      Effect.forEach(skill.files, ({ path, blobKey }) =>
        Effect.map(skillFileBytes(blobKey), (bytes) => ({ path, bytes })),
      ).pipe(
        Effect.tapError(logBlobStoreFailure),
        Effect.option,
        Effect.map((files) => ({ skill, files })),
      ),
    { concurrency: SKILLS_READ_AT_ONCE },
  );

  for (const { skill, files } of read) {
    if (Option.isNone(files)) {
      yield* Effect.logWarning(
        `The installed skill ${skill.id} of conversation ${target.conversationId} was left out: its files were not read`,
      );
      continue;
    }

    const offered = installedAgentSkill(skill, files.value);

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

export function mergedSkills(sources: readonly (readonly AgentSkill[])[]): readonly AgentSkill[] {
  const offered = new Map<string, AgentSkill>();

  for (const skill of sources.flat()) {
    if (!offered.has(skill.name)) offered.set(skill.name, skill);
  }

  return [...offered.values()];
}
