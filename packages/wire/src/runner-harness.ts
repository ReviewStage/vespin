export const RUNNER_HARNESS = {
  CLAUDE_CODE: "claude_code",
  CODEX: "codex",
  CURSOR: "cursor",
  GEMINI: "gemini",
} as const;

export type Harness = (typeof RUNNER_HARNESS)[keyof typeof RUNNER_HARNESS];
