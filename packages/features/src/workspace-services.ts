import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { linearReachable, type WorkspaceIntegrations } from "./workspace-integrations-live.js";

export const WORKSPACE_SERVICES = [
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.LINEAR,
] as const;

export type WorkspaceService = (typeof WORKSPACE_SERVICES)[number];

export const WORKSPACE_SERVICE_WORDS = {
  CONNECT: "Connect",
  DISCONNECT: "Disconnect",
  DISCONNECTING: "Disconnecting",
} as const;

export const WORKSPACE_SERVICE_OPENING = {
  [INTEGRATION_PROVIDER.SLACK]: "Opening Slack",
  [INTEGRATION_PROVIDER.SENTRY]: "Opening Sentry",
  [INTEGRATION_PROVIDER.LINEAR]: "Opening Linear",
} as const satisfies Record<WorkspaceService, string>;

export interface WorkspaceServiceAccount {
  readonly id: string;
  readonly name: string | undefined;
  readonly line?: string;
}

export const LINEAR_CONNECTED_LINE = "Its issues and comments start this workspace's automations";

export function workspaceServiceFromWire(value: string | undefined): WorkspaceService | undefined {
  return WORKSPACE_SERVICES.find((service) => service === value);
}

export function workspaceServiceOffered(
  service: WorkspaceService,
  { slack, sentry, linear }: WorkspaceIntegrations,
): boolean {
  switch (service) {
    case INTEGRATION_PROVIDER.SLACK:
      return slack.configured;
    case INTEGRATION_PROVIDER.SENTRY:
      return sentry.configured;
    case INTEGRATION_PROVIDER.LINEAR:
      return linearReachable(linear);
  }
}

export function workspaceServiceAccounts(
  service: WorkspaceService,
  { slack, sentry, linear }: WorkspaceIntegrations,
): readonly WorkspaceServiceAccount[] {
  switch (service) {
    case INTEGRATION_PROVIDER.SLACK:
      return slack.team === undefined ? [] : [{ id: slack.team.id, name: slack.team.name }];
    case INTEGRATION_PROVIDER.SENTRY:
      return sentry.installations.map(({ installationId, account }) => ({
        id: installationId,
        name: account,
      }));
    case INTEGRATION_PROVIDER.LINEAR:
      return linear.organizations.map(({ organizationId, name }) => ({
        id: organizationId,
        name,
        line: LINEAR_CONNECTED_LINE,
      }));
  }
}

export interface WorkspaceServiceQuestion {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
}

export function workspaceServiceDisconnectQuestion(
  service: WorkspaceService,
  workspaceName: string,
): WorkspaceServiceQuestion {
  switch (service) {
    case INTEGRATION_PROVIDER.SLACK:
      return {
        title: `Disconnect the Slack bot from ${workspaceName}?`,
        body: `${PRODUCT_NAME} stops messaging this workspace's members in Slack. The bot stays installed in Slack until a Slack admin removes it.`,
        verb: "Disconnect Slack bot",
      };
    case INTEGRATION_PROVIDER.SENTRY:
      return {
        title: `Disconnect Sentry from ${workspaceName}?`,
        body: `Its alerts and new issues stop triggering this workspace's automations. Uninstall ${PRODUCT_NAME} in Sentry's settings to remove it there too.`,
        verb: "Disconnect Sentry",
      };
    case INTEGRATION_PROVIDER.LINEAR:
      return {
        title: `Disconnect Linear from ${workspaceName}?`,
        body: `Its issues and comments stop triggering this workspace's automations. Uninstall ${PRODUCT_NAME} in Linear's settings to remove it there too.`,
        verb: "Disconnect Linear",
      };
  }
}
