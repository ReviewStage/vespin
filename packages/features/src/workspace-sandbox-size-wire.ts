import type { WorkspaceSandboxSizeAnswer } from "@repo/wire/workspace-sandbox-size";

export {
  type WorkspaceSandboxSizeAnswer,
  workspaceSandboxSizeAnswerSchema,
  workspaceSandboxSizePutRequestSchema,
} from "@repo/wire/workspace-sandbox-size";

export function sandboxSizable(answer: WorkspaceSandboxSizeAnswer): boolean {
  return answer.sizable !== false;
}
