import type { TaskSummary } from "@repo/features/task-wire";
import { statusOf } from "@repo/features/tasks-page-model";
import { BANNER_LOOK, Banner, TEXT_BUTTON_TONE, TextButton } from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { TaskStatusGlyph } from "../entities/entity-glyph.js";

export function PageAloneBanner({
  task,
  onOpenTask,
}: {
  task: Pick<TaskSummary, "name" | "status">;
  onOpenTask: () => void;
}): React.JSX.Element {
  return (
    <Banner look={BANNER_LOOK.STRIP} glyph={<TaskStatusGlyph status={statusOf(task)} />}>
      <ReplayUnmask>
        from{" "}
        <ReplayMask>
          <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={onOpenTask}>
            {task.name}
          </TextButton>
        </ReplayMask>
      </ReplayUnmask>
    </Banner>
  );
}
