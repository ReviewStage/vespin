import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { holdsSkillLinks } from "@repo/database/models/installed-skill-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { Effect, Option } from "effect";
import { ownAgentWorkspace } from "../../github/workspace-repository.js";
import type { LinkedSkillServices } from "../../installed-skills/linked-skills.js";
import { type AgentSkill, installedSkills, mergedSkills } from "../agent-runtime/skills.js";

export function nativeSkills(
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<readonly AgentSkill[], never, LinkedSkillServices> {
  return Effect.map(installedSkills(target, ownAgentWorkspace(target.userId, agent)), (installed) =>
    mergedSkills([installed]),
  );
}

export const relaunchedSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: ConversationTarget,
  agent: Agent,
) {
  const workspace = yield* ownAgentWorkspace(target.userId, agent);
  const linked = yield* holdsSkillLinks(
    yield* memberDb(target.userId),
    Option.getOrNull(workspace),
  );

  return linked ? Option.some(yield* nativeSkills(target, agent)) : Option.none();
});
