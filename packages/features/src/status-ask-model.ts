import { isTaskSettled, type TaskStatus } from "./task-wire.js";
import { keptStatusWords, type StopAgentsWords, settleStopWords } from "./tasks-model.js";

export type SetStatus = (taskId: string, status: TaskStatus, stopAgents?: true) => void;

export type AskStatus = (taskId: string, status: TaskStatus) => void;

export interface StatusWriter {
  readonly setStatus: SetStatus;
  readonly workingAgents: (taskId: string) => number;
}

export interface StatusAsk {
  readonly taskId: string;
  readonly status: TaskStatus;
  readonly words: StopAgentsWords;
  readonly stops: boolean;
}

export function withAskStatus<Read extends StatusWriter>(
  read: Read,
  askStatus: AskStatus,
): Read & { readonly askStatus: AskStatus } {
  return { ...read, askStatus };
}

export function statusAskOf(
  { workingAgents }: Pick<StatusWriter, "workingAgents">,
  kept: boolean,
  taskId: string,
  status: TaskStatus,
): StatusAsk | undefined {
  const working = workingAgents(taskId);

  if (isTaskSettled(status) && working > 0) {
    return { taskId, status, words: settleStopWords(status, working), stops: true };
  }

  return kept ? { taskId, status, words: keptStatusWords(status), stops: false } : undefined;
}

export function confirmStatusAsk(
  { setStatus }: Pick<StatusWriter, "setStatus">,
  { taskId, status, stops }: StatusAsk,
): void {
  if (stops) setStatus(taskId, status, true);
  else setStatus(taskId, status);
}
