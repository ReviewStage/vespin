import type { MentionHolder } from "@repo/features/mention-holder";
import type { MentionPlace } from "@repo/features/mention-link";
import { createContext, useContext, useMemo } from "react";
import { useLinkWorkspace } from "../copy-link-item.js";
import type { MentionDoors } from "./mention-chip.js";
import type {
  MentionAgentsReader,
  MentionableAgent,
  MentionablePullRequest,
} from "./mention-picker.js";
import { useOpenTask } from "./use-open-link.js";

export interface TaskMentionsValue {
  readonly holder: MentionHolder | undefined;
  readonly taskName: string;
  readonly workspace: string;
  readonly repository: string | null;
  readonly everyRepository?: boolean | undefined;
  readonly workspaceId?: string | undefined;
  readonly text: () => string;
  readonly askText?: (() => void) | undefined;
  readonly agents?: readonly MentionableAgent[] | undefined;
  readonly readAgents?: MentionAgentsReader | undefined;
  readonly pullRequests?: readonly MentionablePullRequest[] | undefined;
  readonly doors: MentionDoors;
}

export const TaskMentionsContext = createContext<TaskMentionsValue | undefined>(undefined);

export function useTaskMentions(): TaskMentionsValue | undefined {
  return useContext(TaskMentionsContext);
}

export const NO_ANCHORS: ReadonlySet<string> = new Set();

const OPEN_NOTHING = (): void => undefined;

export interface MentionedTask {
  readonly taskId: string;
  readonly place: MentionPlace;
  readonly anchors: ReadonlySet<string>;
}

export function useMentionDoors(task?: MentionedTask): MentionDoors {
  const page = useContext(TaskMentionsContext)?.doors;
  const openTask = useOpenTask();
  const workspace = useLinkWorkspace() ?? "";

  const windowDoors = useMemo<MentionDoors>(
    () => ({
      holder: task === undefined ? undefined : { taskId: task.taskId },
      place: task?.place ?? { workspace, repository: null },
      anchors: task?.anchors ?? NO_ANCHORS,
      onOpenTask: openTask ?? OPEN_NOTHING,
      onOpenFile: undefined,
    }),
    [openTask, task, workspace],
  );

  return page ?? windowDoors;
}
