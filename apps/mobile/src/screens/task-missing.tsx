// task-missing.tsx -- what a screen over one task draws while it holds no row of the task a route names: reading while it is still sought, Try again where its read failed, and not found once it is answered without it.

import { readFailedWords, readingWords } from "@repo/features/words";
import { HELD_STANDING } from "@repo/host/held-read";
import { BUTTON_LOOK, EmptyState, GLYPH } from "@repo/ui-native";
import { useFoundTask } from "../tasks/use-found-task.js";

/** What the screen says while the task is first read. */
const READING_TASK = readingWords("the task");

/** What the screen says where the task was never read and its read failed, beside Try again. */
const TASK_UNREAD = readFailedWords("the task");

const TRY_AGAIN = "Try again";

/**
 * The state a screen over the task a route names, by its id or by its number
 * in `workspace`, draws where it holds no row of it, as the task stands
 * (`useFoundTask`): reading while it is still sought; its read failed, with
 * Try again, the one state that offers it; and `notFound` once it is
 * answered without it. Note that a screen holding the task's row draws it
 * whatever its reads say, so this stands only for a task never read here.
 */
export function TaskMissing({
  taskId,
  workspace,
  notFound,
}: {
  readonly taskId: string;
  /** The workspace a link names the task's number in; none for a route that names it by id. */
  readonly workspace?: string | undefined;
  /** What the screen says once the task is known not to stand, such as Task not found. */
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
