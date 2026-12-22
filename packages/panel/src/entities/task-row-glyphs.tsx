import type { AgentSummary } from "@repo/features/agent-wire";
import type { TaskStatus } from "@repo/features/task-wire";
import { TaskRowGlyph } from "@repo/ui";
import { AgentGlyph, agentEndMark, PlanGlyph } from "../tasks/tab-look.js";

export function TaskLeadGlyph({ status }: { status: TaskStatus | undefined }): React.JSX.Element {
  return <PlanGlyph status={status} />;
}

export function TaskAgentGlyphs({ agent }: { agent: AgentSummary }): React.JSX.Element {
  return (
    <>
      <TaskRowGlyph>
        <AgentGlyph agent={agent} />
      </TaskRowGlyph>
      {agentEndMark(agent, true)}
    </>
  );
}
