import { accountOperations } from "@repo/wire/account";
import { automationOperations } from "@repo/wire/automations";
import { billingOperations } from "@repo/wire/billing";
import { eventOperations } from "@repo/wire/events";
import { laterOperations } from "@repo/wire/later";
import { liveActivityOperations } from "@repo/wire/live-activities";
import { managerMemberOperations } from "@repo/wire/manager-members";
import { modelOperations } from "@repo/wire/models";
import { defineOperations, type OperationContract, toContract } from "@repo/wire/operation";
import { pushDeviceOperations } from "@repo/wire/push-devices";
import { repositoryPinOperations } from "@repo/wire/repository-pins";
import { slackConfigTokenOperations } from "@repo/wire/slack-config-token";
import { slackManagerAppOperations } from "@repo/wire/slack-manager-app";
import { slackMemberTokenOperations } from "@repo/wire/slack-member-token";
import { supportAccessOperations } from "@repo/wire/support-access";
import { taskFileOperations } from "@repo/wire/task-files";
import { taskFollowerOperations } from "@repo/wire/task-followers";
import { taskSectionOperations } from "@repo/wire/task-sections";
import { taskOperations } from "@repo/wire/tasks";
import { workspaceEnvironmentOperations } from "@repo/wire/workspace-environment";
import { workspaceInvitationOperations } from "@repo/wire/workspace-invitations";
import { workspaceSandboxSetupOperations } from "@repo/wire/workspace-sandbox-setup";
import { workspaceSandboxSizeOperations } from "@repo/wire/workspace-sandbox-size";
import { workspaceSlackBotOperations } from "@repo/wire/workspace-slack-bot";
import { workspaceOperations } from "@repo/wire/workspaces";
import { declaredProcedure } from "./base.js";
import { HOSTED_ERRORS } from "./errors.js";

export const hostedOperations = defineOperations([
  ...automationOperations,
  ...laterOperations,
  ...taskOperations,
  ...taskFileOperations,
  ...taskFollowerOperations,
  ...taskSectionOperations,
  ...repositoryPinOperations,
  ...workspaceOperations,
  ...workspaceInvitationOperations,
  ...workspaceEnvironmentOperations,
  ...workspaceSandboxSetupOperations,
  ...workspaceSandboxSizeOperations,
  ...managerMemberOperations,
  ...slackConfigTokenOperations,
  ...slackManagerAppOperations,
  ...slackMemberTokenOperations,
  ...workspaceSlackBotOperations,
  ...accountOperations,
  ...billingOperations,
  ...modelOperations,
  ...supportAccessOperations,
  ...pushDeviceOperations,
  ...liveActivityOperations,
  ...eventOperations,
]);

type DeclaredRefusals = (typeof declaredProcedure)["~orpc"]["errorMap"];

export const operationsContract: OperationContract<
  typeof hostedOperations,
  DeclaredRefusals,
  typeof HOSTED_ERRORS
> = toContract(hostedOperations, declaredProcedure, HOSTED_ERRORS);
