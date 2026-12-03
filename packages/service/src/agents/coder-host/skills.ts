import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { Effect } from "effect";
import { ownAgentWorkspace } from "../../github/workspace-repository.js";
import { type AgentSkill, installedSkills, mergedSkills } from "../agent-runtime/skills.js";

export function nativeSkills(
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<readonly AgentSkill[], never, DatabaseServices> {
  return Effect.map(installedSkills(target, ownAgentWorkspace(target.userId, agent)), (installed) =>
    mergedSkills([installed]),
  );
}
