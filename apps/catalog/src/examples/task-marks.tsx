import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import {
  AttentionMark,
  FailedMark,
  GAP,
  Inline,
  TaskPriorityMark,
  TaskStatusMark,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function TaskMarks(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="task-status-mark" title="A task's status">
        <Inline gap={GAP.SECTION}>
          {Object.values(TASK_STATUS).map((status) => (
            <Inline key={status} gap={GAP.CONTROL}>
              <TaskStatusMark status={status} />
              <Text variant={TEXT_VARIANT.CAPTION}>{status}</Text>
            </Inline>
          ))}
        </Inline>
      </CatalogSection>
      <CatalogSection id="task-priority-mark" title="A task's priority">
        <Inline gap={GAP.SECTION}>
          {Object.values(TASK_PRIORITY).map((priority) => (
            <Inline key={priority} gap={GAP.CONTROL}>
              <TaskPriorityMark priority={priority} />
              <Text variant={TEXT_VARIANT.CAPTION}>{priority}</Text>
            </Inline>
          ))}
        </Inline>
      </CatalogSection>
      <CatalogSection id="status-marks" title="Something wanting your hand, and a failure">
        <Inline gap={GAP.SECTION}>
          <Inline gap={GAP.CONTROL}>
            <AttentionMark />
            <Text variant={TEXT_VARIANT.CAPTION}>attention</Text>
          </Inline>
          <Inline gap={GAP.CONTROL}>
            <FailedMark />
            <Text variant={TEXT_VARIANT.CAPTION}>failed</Text>
          </Inline>
        </Inline>
      </CatalogSection>
    </>
  );
}

export const TASK_MARKS_EXAMPLE: Example = {
  id: "task-marks",
  title: "Task marks",
  Render: TaskMarks,
};
