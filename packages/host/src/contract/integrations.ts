import {
  CUSTOM_MCP_CALL_FAILURE,
  customMcpAddParamsSchema,
  customMcpAddViewSchema,
  customMcpListParamsSchema,
  customMcpRemoveParamsSchema,
  customMcpServersViewSchema,
  customMcpSignInParamsSchema,
  customMcpSignInViewSchema,
  customMcpUpdateParamsSchema,
  customMcpUpdateViewSchema,
} from "@repo/features/custom-mcp-view";
import {
  INTEGRATION_CALL_FAILURE,
  integrationAccountViewSchema,
  integrationConnectViewSchema,
  integrationProviderParamsSchema,
  integrationRenameParamsSchema,
  integrationStatusViewSchema,
} from "@repo/features/integration-view";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MCP_CLIENTS_CALL_FAILURE,
  mcpClientRevokeParamsSchema,
  mcpClientsViewSchema,
} from "@repo/features/mcp-client-view";
import { tasksWorkspaceParamsSchema } from "@repo/features/tasks-view";
import { ACT } from "@repo/sync";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const UNANSWERED = { failure: INTEGRATION_CALL_FAILURE.UNANSWERED } as const;

const CUSTOM_MCP_UNANSWERED = { failure: CUSTOM_MCP_CALL_FAILURE.UNANSWERED } as const;

export const INTEGRATION_ACTS = declaredActs({
  INTEGRATIONS_CONNECT: hostAct({
    input: integrationProviderParamsSchema,
    output: integrationConnectViewSchema,
    refusal: "Could not connect that integration on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  INTEGRATIONS_CANCEL: hostAct({
    input: integrationProviderParamsSchema,
    output: integrationStatusViewSchema,
    refusal: "Could not cancel connecting that integration on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  INTEGRATIONS_DISCONNECT: hostAct({
    input: integrationProviderParamsSchema,
    output: integrationStatusViewSchema,
    refusal: "Could not disconnect that integration on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  INTEGRATIONS_RENAME: hostAct({
    input: integrationRenameParamsSchema,
    output: integrationAccountViewSchema,
    refusal: "Could not rename that account on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  CUSTOM_MCP_SERVERS_ADD: hostAct({
    input: customMcpAddParamsSchema,
    output: customMcpAddViewSchema,
    refusal: "Could not add that MCP server on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: CUSTOM_MCP_UNANSWERED,
  }),
  CUSTOM_MCP_SERVERS_UPDATE: hostAct({
    input: customMcpUpdateParamsSchema,
    output: customMcpUpdateViewSchema,
    refusal: "Could not change that MCP server on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: CUSTOM_MCP_UNANSWERED,
  }),
  CUSTOM_MCP_SERVERS_REMOVE: hostAct({
    input: customMcpRemoveParamsSchema,
    output: customMcpServersViewSchema,
    refusal: "Could not remove that MCP server on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: CUSTOM_MCP_UNANSWERED,
  }),
  CUSTOM_MCP_SERVERS_SIGN_IN: hostAct({
    input: customMcpSignInParamsSchema,
    output: customMcpSignInViewSchema,
    refusal: "Could not sign in to that MCP server on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: CUSTOM_MCP_UNANSWERED,
  }),
  MCP_CLIENTS_REVOKE: hostAct({
    input: mcpClientRevokeParamsSchema,
    output: mcpClientsViewSchema,
    refusal: "Could not revoke that app on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: { failure: MCP_CLIENTS_CALL_FAILURE.UNANSWERED },
  }),
});

export const INTEGRATION_FOLLOWS = liveFollows({
  INTEGRATIONS_FOLLOW: liveFollow({
    slice: LIVE_READ.INTEGRATIONS,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow your integrations on this system.",
    panelOnly: true,
    retry: {
      name: "INTEGRATIONS_RETRY",
      refusal: "Could not read your integrations again on this system.",
    },
  }),
  INTEGRATIONS_TOOLS_FOLLOW: liveFollow({
    slice: LIVE_READ.INTEGRATION_TOOLS,
    hold: HOLD.WINDOW,
    key: integrationProviderParamsSchema,
    refusal: "Could not follow that integration's tools on this system.",
    panelOnly: true,
    retry: {
      name: "INTEGRATIONS_TOOLS_RETRY",
      refusal: "Could not read that integration's tools again on this system.",
    },
  }),
  CUSTOM_MCP_SERVERS_FOLLOW: liveFollow({
    slice: LIVE_READ.CUSTOM_MCP_SERVERS,
    hold: HOLD.WINDOW,
    key: customMcpListParamsSchema,
    refusal: "Could not follow your MCP servers on this system.",
    panelOnly: true,
    retry: {
      name: "CUSTOM_MCP_SERVERS_RETRY",
      refusal: "Could not read your MCP servers again on this system.",
    },
  }),
  MCP_CLIENTS_FOLLOW: liveFollow({
    slice: LIVE_READ.MCP_CLIENTS,
    hold: HOLD.ACCOUNT,
    refusal: "Could not read the apps that can use your account on this system.",
    panelOnly: true,
    retry: {
      name: "MCP_CLIENTS_RETRY",
      refusal: "Could not read the apps that can use your account again on this system.",
    },
  }),
});

export const integrationActsContract = {
  ...contractOf(INTEGRATION_ACTS),
  ...followsContractOf(INTEGRATION_FOLLOWS),
};
