import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";

export {
  INTEGRATION_ROW_STATUS,
  type IntegrationRowStatus,
} from "@repo/features/integration-row-wire";

export const INTEGRATION_INSTALLATION_STATUS = {
  ACTIVE: "active",
  DELETED: "deleted",
} as const;

export type IntegrationInstallationStatus =
  (typeof INTEGRATION_INSTALLATION_STATUS)[keyof typeof INTEGRATION_INSTALLATION_STATUS];

export const INSTALL_INTENT_PROVIDER = {
  ...TRIGGER_PROVIDER,
  SLACK: INTEGRATION_PROVIDER.SLACK,
  SLACK_MANAGER: "slack_manager",
  SLACK_MEMBER: "slack_member",
} as const;

export type InstallIntentProvider =
  (typeof INSTALL_INTENT_PROVIDER)[keyof typeof INSTALL_INTENT_PROVIDER];
