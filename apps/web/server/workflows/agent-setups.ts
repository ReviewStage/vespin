import { AgentSetupRecords, type AgentSetupRun } from "@repo/service/agents/agent-setup-record";
import { Effect, Layer } from "effect";
import { WORKFLOW_ID } from "./workflow-ids.js";
import { workflowStarted } from "./workflow-start.js";

const recordStarted = (setup: AgentSetupRun) =>
  workflowStarted({
    workflowId: WORKFLOW_ID.AGENT_SETUP_RECORD,
    args: [setup],
    token: `agent-setup-record:${setup.agentId}:${setup.commandId}`,
    label: "a cloud setup's run record",
  }).pipe(Effect.asVoid, Effect.annotateLogs({ agentId: setup.agentId }));

export const agentSetupRecordsLayer = Layer.succeed(AgentSetupRecords, { started: recordStarted });
