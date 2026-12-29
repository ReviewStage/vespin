import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "./integration-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { SLACK_APP_PAGE_WORDS } from "./slack-app-page-view.js";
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

export const WORKSPACE_SERVICE_LABEL = {
  [INTEGRATION_PROVIDER.SLACK]: SLACK_APP_PAGE_WORDS.BOT_NAME,
  [INTEGRATION_PROVIDER.SENTRY]: "Sentry organization",
  [INTEGRATION_PROVIDER.LINEAR]: "Linear workspace",
} as const satisfies Record<WorkspaceService, string>;

export interface WorkspaceServiceAccount {
  readonly id: string;
  readonly name: string | undefined;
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
      }));
  }
}

export interface WorkspaceServiceManage {
  readonly label: string;
  readonly url: string;
}

export function workspaceServiceManage(
  service: WorkspaceService,
  { name }: WorkspaceServiceAccount,
): WorkspaceServiceManage | undefined {
  const label = `Manage in ${INTEGRATION_NAME[service]}`;

  switch (service) {
    case INTEGRATION_PROVIDER.SLACK:
      return undefined;
    case INTEGRATION_PROVIDER.SENTRY:
      return name === undefined
        ? undefined
        : {
            label,
            url: `https://sentry.io/settings/${encodeURIComponent(name)}/integrations/`,
          };
    case INTEGRATION_PROVIDER.LINEAR:
      return { label, url: "https://linear.app/settings/applications" };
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
