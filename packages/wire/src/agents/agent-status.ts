import { literalsReadingUnknown } from "../lenient-read.js";

export const AGENT_STATUS = {
  STARTING: "starting",
  RUNNING: "running",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELED: "cancelled",
} as const;

export type AgentStatus = (typeof AGENT_STATUS)[keyof typeof AGENT_STATUS];

export const agentStatusSchema = literalsReadingUnknown(
  Object.values(AGENT_STATUS),
  AGENT_STATUS.RUNNING,
);
