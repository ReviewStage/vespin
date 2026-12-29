import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { holdsSkillLinks } from "@repo/database/models/installed-skill-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { Effect, Option } from "effect";
import { ownAgentWorkspace } from "../../github/workspace-repository.js";
import type { LinkedSkillServices } from "../../installed-skills/linked-skills.js";
import {
  type AgentSkill,
  installedSkills,
  mergedSkills,
  readInstalledSkills,
  skillsUnread,
} from "../agent-runtime/skills.js";

export function nativeSkills(
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<readonly AgentSkill[], never, LinkedSkillServices> {
  return Effect.map(installedSkills(target, ownAgentWorkspace(target.userId, agent)), (installed) =>
    mergedSkills([installed]),
  );
}

export function relaunchedSkills(
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<Option.Option<readonly AgentSkill[]>, never, LinkedSkillServices> {
  return Effect.gen(function* () {
    const workspaceOf = ownAgentWorkspace(target.userId, agent);
    const db = yield* memberDb(target.userId);

    if (!(yield* holdsSkillLinks(db, Option.getOrNull(yield* workspaceOf)))) return Option.none();

    return Option.some(mergedSkills([yield* readInstalledSkills(target, workspaceOf)]));
  }).pipe(Effect.catch((failure) => Effect.as(skillsUnread(target, failure), Option.none())));
}
