import { holderTask, type InboxAnyHolder } from "@repo/features/inbox-list-model";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { AgentGlyph, PlanGlyph } from "../tasks/tab-look.js";

export function HolderGlyph({ holder }: { holder: InboxAnyHolder }): React.JSX.Element {
  const task = holderTask(holder);

  if (task !== undefined) return <PlanGlyph status={task.status} />;

  if ("agent" in holder && holder.agent.face !== undefined) {
    return <ManagerFace face={holder.agent.face} size={MANAGER_FACE_SIZE.WORDS} />;
  }

  return <AgentGlyph agent={"agent" in holder ? { model: holder.agent.model } : undefined} />;
}
