import { readFailedWords, readingWords } from "@repo/features/words";
import { HELD_STANDING } from "@repo/host/held-read";
import { BUTTON_LOOK, EmptyState, GLYPH } from "@repo/ui-native";
import { useFoundTask } from "../tasks/use-found-task.js";

const READING_TASK = readingWords("the task");

const TASK_UNREAD = readFailedWords("the task");

const TRY_AGAIN = "Try again";

export function TaskMissing({
  taskId,
  workspace,
  notFound,
}: {
  readonly taskId: string;
  readonly workspace?: string | undefined;
  readonly notFound: string;
}) {
  const found = useFoundTask(taskId, workspace);

  if (found.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={TASK_UNREAD}
        symbol={GLYPH.TASK}
        readFailed
        action={{ label: TRY_AGAIN, onPress: found.retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (found.standing === HELD_STANDING.LIVE) {
    return <EmptyState title={notFound} symbol={GLYPH.NOT_FOUND} />;
  }

  return <EmptyState title={READING_TASK} symbol={GLYPH.TASK} loading />;
}
