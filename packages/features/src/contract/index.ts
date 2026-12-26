import { TASK_FILE_QUERY_FLAG } from "@repo/wire/task-files";
import { TASK_START_STATUS } from "@repo/wire/tasks";
import { adminContract } from "./admin.js";
import { agentsContract } from "./agents.js";
import { descriptionCommentsContract } from "./description-comments.js";
import { deviceAgentsContract } from "./device-agents.js";
import { dictationContract } from "./dictation.js";
import { hostsContract } from "./hosts.js";
import { inboxContract } from "./inbox.js";
import { liveContract } from "./live.js";
import { machineCommandsContract } from "./machine-commands.js";
import { mediaCommentsContract } from "./media-comments.js";
import { messagesContract } from "./messages.js";
import { operationsContract } from "./operations.js";
import { pageCommentsContract } from "./page-comments.js";
import { sentContract } from "./sent.js";
import { voiceContract } from "./voice.js";

export { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "@repo/wire/agent-ports";

export { GITHUB_REPOSITORY_TREE_RECURSIVE } from "@repo/wire/github";

export { integrationStatusesReadSchema } from "@repo/wire/integrations";

export { AGENT_START_STATUS } from "./agents.js";

export { bodyCap, declaredProcedure, getBodyCap, isNavigable, navigable } from "./base.js";

export { HOSTED_ERRORS } from "./errors.js";

export { hostedOperations } from "./operations.js";

export { TASK_FILE_QUERY_FLAG, TASK_START_STATUS };

export type HostedContract = typeof operationsContract & {
  admin: typeof adminContract;
  agents: typeof agentsContract;
  dictation: typeof dictationContract;
  hosts: typeof hostsContract;
  inbox: typeof inboxContract;
  live: typeof liveContract;
  deviceAgents: typeof deviceAgentsContract;
  machineCommands: typeof machineCommandsContract;
  mediaComments: typeof mediaCommentsContract;
  pageComments: typeof pageCommentsContract;
  messages: typeof messagesContract;
  descriptionComments: typeof descriptionCommentsContract;
  sent: typeof sentContract;
  voice: typeof voiceContract;
};

export const hostedContract: HostedContract = {
  admin: adminContract,
  agents: agentsContract,
  dictation: dictationContract,
  hosts: hostsContract,
  inbox: inboxContract,
  live: liveContract,
  deviceAgents: deviceAgentsContract,
  machineCommands: machineCommandsContract,
  mediaComments: mediaCommentsContract,
  pageComments: pageCommentsContract,
  messages: messagesContract,
  descriptionComments: descriptionCommentsContract,
  sent: sentContract,
  voice: voiceContract,
  ...operationsContract,
};
