import { CLI_EXIT } from "@repo/features/cli-exit";
import {
  TASK_FILE_REFUSAL,
  TASK_TREE_ENTRY,
  type TaskFileAnswer,
  type TaskFileRefusal,
  type TaskTreeAnswer,
} from "@repo/features/task-wire";
import { Effect } from "effect";
import { Argument, Flag } from "effect/cli";
import { answer, CommandFailed, note } from "./output.js";

export const filePathArgument = Argument.String("path").pipe(
  Argument.withDescription("The file's path from the repository's root"),
);

export const commitFlag = Flag.String("commit").pipe(
  Flag.withDescription(
    "Read at this commit, by its full SHA, rather than the default branch's head",
  ),
  Flag.optional,
);

export const folderPathArgument = Argument.String("path").pipe(
  Argument.withDescription("The folder's path from the repository's root; the root where left out"),
  Argument.optional,
);

export const recursiveFlag = Flag.Boolean("recursive").pipe(
  Flag.withAlias("r"),
  Flag.withDefault(false),
  Flag.withDescription("List everything under the folder, each by its path from it"),
);

export const FILE_REFUSAL_WORDS = {
  [TASK_FILE_REFUSAL.SECRET]: "The file may hold a secret, so its contents are never read.",
  [TASK_FILE_REFUSAL.MISSING]: "Not found at that path.",
  [TASK_FILE_REFUSAL.NOT_TEXT]: "The file is too large, or not text.",
  [TASK_FILE_REFUSAL.NO_REPOSITORY]: "The task has no repository yet.",
  [TASK_FILE_REFUSAL.NOT_REACHABLE]:
    "The workspace's GitHub installation does not reach the task's repository.",
  [TASK_FILE_REFUSAL.UNAVAILABLE]: "GitHub did not answer just now; try again shortly.",
} as const satisfies Record<TaskFileRefusal, string>;

export function fileRefused(
  refused: { readonly refusal: TaskFileRefusal; readonly branch?: string },
  words: Readonly<Record<TaskFileRefusal, string>> = FILE_REFUSAL_WORDS,
) {
  const said = words[refused.refusal];

  return new CommandFailed({
    exit:
      refused.refusal === TASK_FILE_REFUSAL.UNAVAILABLE ? CLI_EXIT.UNAVAILABLE : CLI_EXIT.REFUSED,
    message: refused.branch === undefined ? said : `${said} (read on ${refused.branch})`,
  });
}

export const fileAnswer = Effect.fnUntraced(function* (
  read: TaskFileAnswer,
  words?: Readonly<Record<TaskFileRefusal, string>>,
) {
  if ("refusal" in read) return yield* fileRefused(read, words);

  if (!("text" in read)) return yield* fileRefused({ refusal: TASK_FILE_REFUSAL.NOT_TEXT }, words);
  yield* answer({ json: read.text, lines: [read.text.text], ids: [read.text.path] });
});

export const folderAnswer = Effect.fnUntraced(function* (
  listed: TaskTreeAnswer,
  words?: Readonly<Record<TaskFileRefusal, string>>,
) {
  if ("refusal" in listed) return yield* fileRefused(listed, words);
  const { folder } = listed;

  const names = folder.entries.map((entry) =>
    entry.kind === TASK_TREE_ENTRY.FOLDER ? `${entry.name}/` : entry.name,
  );

  if (folder.truncated) yield* note("The folder holds more entries than one listing carries.");
  yield* answer({ json: folder, lines: names, ids: names });
});
