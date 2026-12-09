import { loadingWords, readFailedWords } from "@repo/features/words";
import { HELD_STANDING } from "@repo/host/held-read";
import { BUTTON_LOOK, EmptyState, GLYPH, TRY_AGAIN_WORDS } from "@repo/ui-native";
import { useFoundTask } from "../tasks/use-found-task.js";

const READING_TASK = loadingWords("the task");

const TASK_UNREAD = readFailedWords("the task");

const TASK_NOT_FOUND = "Task not found";

export function TaskMissing({
  taskId,
  workspace,
  notFound = TASK_NOT_FOUND,
}: {
  readonly taskId: string;
  readonly workspace?: string | undefined;
  readonly notFound?: string | undefined;
}) {
  const found = useFoundTask(taskId, workspace);

  if (found.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={TASK_UNREAD}
        symbol={GLYPH.TASK}
        readFailed
        action={{ label: TRY_AGAIN_WORDS, onPress: found.retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (found.standing === HELD_STANDING.LIVE) {
    return <EmptyState title={notFound} symbol={GLYPH.NOT_FOUND} />;
  }

  return <EmptyState title={READING_TASK} symbol={GLYPH.TASK} loading />;
}
