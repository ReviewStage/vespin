import type { AgentAttachment, AgentRunsOnRequest } from "@repo/features/agent-wire";
import { choiceRequest } from "@repo/features/model-effort";
import type { ModelChoice } from "@repo/features/models-wire";

function briefOf(prompt: string | undefined) {
  return prompt === undefined ? { blank: true } : { prompt };
}

export function startRequest({
  taskId,
  idempotencyKey,
  prompt,
  attachments,
  picked,
  runsOn,
}: {
  readonly taskId: string;
  readonly idempotencyKey: string;
  readonly prompt: string | undefined;
  readonly attachments: readonly AgentAttachment[] | undefined;
  readonly picked: ModelChoice | undefined;
  readonly runsOn: AgentRunsOnRequest | undefined;
}) {
  return {
    taskId,
    idempotencyKey,
    ...briefOf(prompt),
    ...(attachments === undefined ? undefined : { attachments: [...attachments] }),
    ...(picked === undefined ? undefined : choiceRequest(picked)),
    ...(runsOn === undefined ? undefined : { runsOn }),
  };
}
