import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import { holderTask, type InboxAnyHolder } from "@repo/features/inbox-list-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { AgentGlyph, PlanGlyph } from "../tasks/tab-look.js";
import { useAgentStatus } from "../tasks/use-known-names.js";

export function HolderGlyph({ holder }: { holder: InboxAnyHolder }): React.JSX.Element {
  const task = holderTask(holder);

  if (task !== undefined) return <PlanGlyph status={task.status} />;

  if ("agent" in holder && holder.agent.face !== undefined) {
    return <ManagerHolderFace agentId={holder.agent.id} face={holder.agent.face} />;
  }

  return <AgentGlyph agent={"agent" in holder ? { model: holder.agent.model } : undefined} />;
}

function ManagerHolderFace({
  agentId,
  face,
}: {
  agentId: string;
  face: ManagerFaceValue;
}): React.JSX.Element {
  const status = useAgentStatus(agentId);
  const working = status !== undefined && agentGlyphState(status) === GLYPH_STATE.WORKING;

  return <ManagerFace face={face} size={MANAGER_FACE_SIZE.WORDS} working={working} />;
}
