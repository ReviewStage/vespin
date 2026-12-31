import type {
  AnyContractProcedure,
  ContractRouterClient,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from "@orpc/contract";
import type { SendTrace } from "@repo/features/sentry-tracing";
import { ACCOUNT_ACTS, accountActsContract } from "./account.js";
import { ACCOUNT_ASK_ACTS, ACCOUNT_ASK_FOLLOWS, accountAskActsContract } from "./account-asks.js";
import { AGENT_INBOX_ACTS, AGENT_INBOX_FOLLOWS, agentInboxActsContract } from "./agent-inbox.js";
import { AGENT_ACTS, AGENT_FOLLOWS, agentActsContract } from "./agents.js";
import { AUTOMATION_ACTS, AUTOMATION_FOLLOWS, automationActsContract } from "./automations.js";
import { browserLiveActsContract } from "./browser-live.js";
import { CHAPTERS_ACTS, CHAPTERS_FOLLOWS, chaptersActsContract } from "./chapters.js";
import { cliActsContract } from "./cli.js";
import {
  INSTALLED_SKILL_ACTS,
  INSTALLED_SKILL_FOLLOWS,
  installedSkillActsContract,
} from "./installed-skills.js";
import { INTEGRATION_ACTS, INTEGRATION_FOLLOWS, integrationActsContract } from "./integrations.js";
import type { PortActKind } from "./kinds.js";
import type { AnyLiveFollow } from "./live-follow.js";
import { macAppActsContract } from "./mac-apps.js";
import { macPhotoActsContract } from "./mac-photos.js";
import { macResourcesActsContract } from "./mac-resources.js";
import { macShellActsContract } from "./mac-shells.js";
import { macTerminalActsContract } from "./mac-terminals.js";
import {
  MACHINE_COMMAND_ACTS,
  MACHINE_COMMAND_FOLLOWS,
  machineCommandActsContract,
} from "./machine-commands.js";
import { POOL_ACTS, POOL_FOLLOWS, poolActsContract } from "./pool-rows.js";
import { PORT_FORWARD_ACTS, portForwardActsContract } from "./port-forwards.js";
import {
  PULL_REQUEST_ACTS,
  PULL_REQUEST_FOLLOWS,
  pullRequestActsContract,
} from "./pull-requests.js";
import { pushesContract } from "./pushes.js";
import { SETTINGS_ACTS, settingsActsContract } from "./settings.js";
import { TASKS_ACTS, TASKS_FOLLOWS, tasksActsContract } from "./tasks.js";
import { terminalActsContract } from "./terminals.js";
import { updateActsContract } from "./updates.js";
import { VIEW_ACTS, viewActsContract } from "./view-warm.js";
import { windowSurfaceActsContract } from "./window-surface.js";
import { WORKSPACE_ACTS, WORKSPACE_FOLLOWS, workspaceActsContract } from "./workspaces.js";

export {
  MACHINE_COMMAND_DECISION,
  MACHINE_COMMAND_NOTE_MAX_CHARS,
  type MachineCommandDecision,
} from "../machine-command-ask.js";

export { ACCOUNT_ACTS } from "./account.js";

export { ACCOUNT_ASK_ACTS, ACCOUNT_ASK_FOLLOWS } from "./account-asks.js";

export { AGENT_INBOX_ACTS, AGENT_INBOX_FOLLOWS } from "./agent-inbox.js";

export { AGENT_ACTS, AGENT_FOLLOWS } from "./agents.js";

export { AUTOMATION_ACTS, AUTOMATION_FOLLOWS } from "./automations.js";

export { ACT_ERROR, actRefusalFacts, actRefusalSentence } from "./base.js";

export { CHAPTERS_ACTS, CHAPTERS_FOLLOWS } from "./chapters.js";

export { CLI_INSTALL_OUTCOME, type CliInstallAnswer } from "./cli.js";

export {
  byDesign,
  CLIENT_GAP,
  type ClientGap,
  type ClientGapCell,
  iosFeatureGap,
  notYet,
} from "./client-parity.js";

export {
  type ActInput,
  type ActOutput,
  type AnyHostAct,
  type AnyHostActDeclaration,
  panelOnlyOf,
} from "./declared-act.js";

export { INSTALLED_SKILL_ACTS, INSTALLED_SKILL_FOLLOWS } from "./installed-skills.js";

export { INTEGRATION_ACTS, INTEGRATION_FOLLOWS } from "./integrations.js";

export {
  ACCOUNT_ACT_KIND,
  ACCOUNT_ASK_ACT_KIND,
  ACT_USE,
  AGENT_ACT_KIND,
  AGENT_INBOX_ACT_KIND,
  AUTOMATION_ACT_KIND,
  BROWSER_LIVE_ACT_KIND,
  CHAPTERS_ACT_KIND,
  CLI_ACT_KIND,
  INSTALLED_SKILL_ACT_KIND,
  INTEGRATION_ACT_KIND,
  MAC_APP_ACT_KIND,
  MAC_PHOTO_ACT_KIND,
  MAC_RESOURCES_ACT_KIND,
  MAC_SHELL_ACT_KIND,
  MAC_TERMINAL_ACT_KIND,
  type MacShellActKind,
  PLATFORM_PORT_ACT_KIND,
  type PlatformPortActKind,
  POOL_ACT_KIND,
  type PortActKind,
  PULL_REQUEST_ACT_KIND,
  portActUse,
  SETTINGS_ACT_KIND,
  TASKS_ACT_KIND,
  TERMINAL_ACT_KIND,
  type TerminalActKind,
  UPDATE_ACT_KIND,
  VIEW_ACT_KIND,
  WINDOW_SURFACE_ACT_KIND,
  WORKSPACE_ACT_KIND,
} from "./kinds.js";

export {
  type AnyLiveFollow,
  type AnyLiveFollowDeclaration,
  type FollowKey,
  isLiveFollow,
  type LiveReadEvent,
} from "./live-follow.js";

export {
  MAC_PROCESS_KIND,
  type MacProcess,
  type MacProcessKind,
  type MacResources,
} from "./mac-resources.js";

export type { MacRunActionShell } from "./mac-shells.js";

export {
  type ComputerUseStatus,
  MACHINE_COMMAND_ACTS,
  MACHINE_COMMAND_FOLLOWS,
  type MacApp,
} from "./machine-commands.js";

export { POOL_ACTS, POOL_FOLLOWS } from "./pool-rows.js";

export { PORT_FORWARD_ACTS } from "./port-forwards.js";

export { PULL_REQUEST_ACTS, PULL_REQUEST_FOLLOWS } from "./pull-requests.js";

export {
  type EventPushName,
  PUSH,
  PUSH_GUARD,
  PUSH_METHOD,
  PUSH_PROCEDURE,
  type PushEvent,
  type PushName,
  type PushPayload,
} from "./pushes.js";

export { SETTINGS_ACTS, type SettingUpdatePayload } from "./settings.js";

export { TASKS_ACTS, TASKS_FOLLOWS } from "./tasks.js";

export type { VIEW_ACTS } from "./view-warm.js";

export { type CapturedScreen, CONTACT_MAILTO, type ScreenRect } from "./window-surface.js";

export { WORKSPACE_ACTS, WORKSPACE_FOLLOWS } from "./workspaces.js";

type HostActs = typeof ACCOUNT_ACTS &
  typeof ACCOUNT_ASK_ACTS &
  typeof ACCOUNT_ASK_FOLLOWS &
  typeof AGENT_INBOX_ACTS &
  typeof AGENT_INBOX_FOLLOWS &
  typeof AGENT_ACTS &
  typeof AGENT_FOLLOWS &
  typeof AUTOMATION_ACTS &
  typeof AUTOMATION_FOLLOWS &
  typeof CHAPTERS_ACTS &
  typeof CHAPTERS_FOLLOWS &
  typeof INSTALLED_SKILL_ACTS &
  typeof INSTALLED_SKILL_FOLLOWS &
  typeof INTEGRATION_ACTS &
  typeof INTEGRATION_FOLLOWS &
  typeof MACHINE_COMMAND_ACTS &
  typeof MACHINE_COMMAND_FOLLOWS &
  typeof POOL_ACTS &
  typeof POOL_FOLLOWS &
  typeof PORT_FORWARD_ACTS &
  typeof PULL_REQUEST_ACTS &
  typeof PULL_REQUEST_FOLLOWS &
  typeof SETTINGS_ACTS &
  typeof TASKS_ACTS &
  typeof TASKS_FOLLOWS &
  typeof VIEW_ACTS &
  typeof WORKSPACE_ACTS &
  typeof WORKSPACE_FOLLOWS;

export type HostFollow = Extract<HostActs[keyof HostActs], AnyLiveFollow>;

export type LiveFollowKind = HostFollow["kind"];

export type LiveRetryKind<Follow extends LiveFollowKind> = NonNullable<
  Extract<HostFollow, { readonly kind: Follow }>["retryKind"]
>;

export const HOST_ACTS: HostActs = {
  ...ACCOUNT_ACTS,
  ...ACCOUNT_ASK_ACTS,
  ...ACCOUNT_ASK_FOLLOWS,
  ...AGENT_INBOX_ACTS,
  ...AGENT_INBOX_FOLLOWS,
  ...AGENT_ACTS,
  ...AGENT_FOLLOWS,
  ...AUTOMATION_ACTS,
  ...AUTOMATION_FOLLOWS,
  ...CHAPTERS_ACTS,
  ...CHAPTERS_FOLLOWS,
  ...INSTALLED_SKILL_ACTS,
  ...INSTALLED_SKILL_FOLLOWS,
  ...INTEGRATION_ACTS,
  ...INTEGRATION_FOLLOWS,
  ...MACHINE_COMMAND_ACTS,
  ...MACHINE_COMMAND_FOLLOWS,
  ...POOL_ACTS,
  ...POOL_FOLLOWS,
  ...PORT_FORWARD_ACTS,
  ...PULL_REQUEST_ACTS,
  ...PULL_REQUEST_FOLLOWS,
  ...SETTINGS_ACTS,
  ...TASKS_ACTS,
  ...TASKS_FOLLOWS,
  ...VIEW_ACTS,
  ...WORKSPACE_ACTS,
  ...WORKSPACE_FOLLOWS,
};

type ActContract = typeof accountActsContract &
  typeof accountAskActsContract &
  typeof agentActsContract &
  typeof agentInboxActsContract &
  typeof automationActsContract &
  typeof browserLiveActsContract &
  typeof chaptersActsContract &
  typeof cliActsContract &
  typeof installedSkillActsContract &
  typeof integrationActsContract &
  typeof macAppActsContract &
  typeof machineCommandActsContract &
  typeof macPhotoActsContract &
  typeof macResourcesActsContract &
  typeof macShellActsContract &
  typeof macTerminalActsContract &
  typeof poolActsContract &
  typeof portForwardActsContract &
  typeof pullRequestActsContract &
  typeof settingsActsContract &
  typeof tasksActsContract &
  typeof terminalActsContract &
  typeof updateActsContract &
  typeof viewActsContract &
  typeof windowSurfaceActsContract &
  typeof workspaceActsContract;

export const actContract: ActContract = {
  ...accountActsContract,
  ...accountAskActsContract,
  ...agentActsContract,
  ...agentInboxActsContract,
  ...automationActsContract,
  ...browserLiveActsContract,
  ...chaptersActsContract,
  ...cliActsContract,
  ...installedSkillActsContract,
  ...integrationActsContract,
  ...macAppActsContract,
  ...machineCommandActsContract,
  ...macPhotoActsContract,
  ...macResourcesActsContract,
  ...macShellActsContract,
  ...macTerminalActsContract,
  ...poolActsContract,
  ...portForwardActsContract,
  ...pullRequestActsContract,
  ...settingsActsContract,
  ...tasksActsContract,
  ...terminalActsContract,
  ...updateActsContract,
  ...viewActsContract,
  ...windowSurfaceActsContract,
  ...workspaceActsContract,
} satisfies Record<PortActKind, AnyContractProcedure>;

export const actPortContract: typeof actContract & typeof pushesContract = {
  ...actContract,
  ...pushesContract,
};

export const ACT_PRESS_HEADER = "act-press";

export interface ActPortCallContext {
  readonly press?: string | undefined;
  readonly trace?: SendTrace | undefined;
}

export type ActPortClient = ContractRouterClient<typeof actPortContract, ActPortCallContext>;

export type PortActPayload<Kind extends PortActKind> = InferContractRouterInputs<
  typeof actContract
>[Kind];

export type PortActCall = {
  readonly [Kind in PortActKind]: { readonly kind: Kind; readonly payload: PortActPayload<Kind> };
}[PortActKind];

export type PortActResult<Kind extends PortActKind> = InferContractRouterOutputs<
  typeof actContract
>[Kind];
