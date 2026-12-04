import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { type MarkdownTaskTick, TaskBox, type TaskBoxOrdinal } from "@repo/ui/markdown";
import { type ReactNode, useCallback, useState } from "react";
import { noop, useThreadWriting } from "./pull-request-thread-actions.js";
import {
  PullRequestWriteNote,
  type PullRequestWrites,
  usePullRequestWrites,
} from "./pull-request-writes.js";

function TickedTaskBox({
  item,
  subject,
  write,
}: {
  item: TaskBoxOrdinal;
  subject: string;
  write: PullRequestWrites["write"];
}): React.JSX.Element {
  const [asked, setAsked] = useState<boolean | undefined>(undefined);

  const run = (ticked: boolean) => {
    setAsked(ticked);
    void write({
      action: PULL_REQUEST_ACTION.TICK_TASK,
      subject,
      index: item.index,
      count: item.count,
      checked: ticked,
    }).then(() => {
      setAsked(undefined);
    });
  };

  return <TaskBox label={item.label} checked={item.checked} write={{ run, asked }} />;
}

export interface TaskTicks {
  readonly taskTick: MarkdownTaskTick | undefined;
  readonly note: ReactNode;
}

export function useTaskTicks(
  subject: string | undefined,
  editable: boolean | undefined,
): TaskTicks {
  const writing = useThreadWriting();
  const writes = usePullRequestWrites(writing?.onWritten ?? noop);
  const { write } = writes;

  const draw = useCallback<MarkdownTaskTick>(
    (item) =>
      subject === undefined ? null : <TickedTaskBox item={item} subject={subject} write={write} />,
    [subject, write],
  );

  const tickable = writing !== undefined && subject !== undefined && editable !== false;

  return {
    taskTick: tickable ? draw : undefined,
    note: <PullRequestWriteNote writes={writes} className="pull-request-task-note" />,
  };
}
