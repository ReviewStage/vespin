import { TASK_FILE_QUERY_FLAG } from "@repo/wire/task-files";
import { TASK_START_STATUS } from "@repo/wire/tasks";
import { deviceAgentsContract } from "./device-agents.js";
import { hostsContract } from "./hosts.js";
import { liveContract } from "./live.js";
import { machineCommandsContract } from "./machine-commands.js";
import { operationsContract } from "./operations.js";

export { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "@repo/wire/agent-ports";

export { AGENT_START_STATUS } from "@repo/wire/agents";

export { GITHUB_REPOSITORY_TREE_RECURSIVE } from "@repo/wire/github";

export { integrationStatusesReadSchema } from "@repo/wire/integrations";

export { bodyCap, declaredProcedure, getBodyCap, isNavigable, navigable } from "./base.js";

export { HOSTED_ERRORS } from "./errors.js";

export { hostedOperations } from "./operations.js";

export { TASK_FILE_QUERY_FLAG, TASK_START_STATUS };

export type HostedContract = typeof operationsContract & {
  hosts: typeof hostsContract;
  live: typeof liveContract;
  deviceAgents: typeof deviceAgentsContract;
  machineCommands: typeof machineCommandsContract;
};

export const hostedContract: HostedContract = {
  hosts: hostsContract,
  live: liveContract,
  deviceAgents: deviceAgentsContract,
  machineCommands: machineCommandsContract,
  ...operationsContract,
};
