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
import { macAppActsContract } from "./mac-apps.js";
import { macPhotoActsContract } from "./mac-photos.js";
import { macResourcesActsContract } from "./mac-resources.js";
import { macShellActsContract } from "./mac-shells.js";
import { macSkillsActsContract } from "./mac-skills.js";
import { macTerminalActsContract } from "./mac-terminals.js";
import { MACHINE_COMMAND_ACTS, machineCommandActsContract } from "./machine-commands.js";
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
import { windowSurfaceActsContract } from "./window-surface.js";
import { WORKSPACE_ACTS, WORKSPACE_FOLLOWS, workspaceActsContract } from "./workspaces.js";

/**
 * index.ts -- the oRPC contract of the acts a window's act port answers, keyed by act kind.
 *
 * A subpath door of its own (`@repo/host/contract`), read by the panel's act
 * door and implemented by `@repo/host/act-port`, so it and everything it
 * imports stay free of Node. The router is flat and keyed by the kind
 * itself, so a window calls a kind by the name it already spells, and a kind
 * with no procedure here cannot be called on the port at all.
 */

export {
  MACHINE_COMMAND_DECISION,
  MACHINE_COMMAND_NOTE_MAX_CHARS,
  type MachineCommandAnswer,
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

export { CLIENT_GAP, type ClientGap, iosExperimentGap } from "./client-parity.js";

export {
  type ActInput,
  type ActOutput,
  type AnyHostAct,
  type AnyHostActDeclaration,
  declaredActs,
  hostAct,
  panelOnlyOf,
} from "./declared-act.js";

export { INSTALLED_SKILL_ACTS, INSTALLED_SKILL_FOLLOWS } from "./installed-skills.js";

export { INTEGRATION_ACTS, INTEGRATION_FOLLOWS } from "./integrations.js";

export {
  ACCOUNT_ACT_KIND,
  ACCOUNT_ASK_ACT_KIND,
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
  MAC_SKILLS_ACT_KIND,
  MAC_TERMINAL_ACT_KIND,
  type MacShellActKind,
  PLATFORM_PORT_ACT_KIND,
  type PlatformPortActKind,
  type PortActKind,
  PULL_REQUEST_ACT_KIND,
  SETTINGS_ACT_KIND,
  TASKS_ACT_KIND,
  TERMINAL_ACT_KIND,
  type TerminalActKind,
  UPDATE_ACT_KIND,
  WINDOW_SURFACE_ACT_KIND,
  WORKSPACE_ACT_KIND,
} from "./kinds.js";

export {
  type AnyLiveFollow,
  type AnyLiveFollowDeclaration,
  type FollowKey,
  isLiveFollow,
} from "./live-follow.js";

export {
  MAC_PROCESS_KIND,
  type MacProcess,
  type MacProcessKind,
  type MacResources,
} from "./mac-resources.js";

export type { MacRunActionShell } from "./mac-shells.js";

export {
  MAC_SKILL_FOLDER,
  type MacSkill,
  type MacSkillLeftOut,
  type MacSkills,
  type MacSkillsRead,
} from "./mac-skills.js";

export { type ComputerUseStatus, MACHINE_COMMAND_ACTS, type MacApp } from "./machine-commands.js";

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

export { CONTACT_MAILTO } from "./window-surface.js";

export { WORKSPACE_ACTS, WORKSPACE_FOLLOWS } from "./workspaces.js";

/**
 * Every act declared once, each domain's own, as one type. Note that it is
 * spelled rather than inferred, because the inferred type of the spreads
 * below is past the length the compiler will write into a declaration.
 */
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
  typeof PORT_FORWARD_ACTS &
  typeof PULL_REQUEST_ACTS &
  typeof PULL_REQUEST_FOLLOWS &
  typeof SETTINGS_ACTS &
  typeof TASKS_ACTS &
  typeof TASKS_FOLLOWS &
  typeof WORKSPACE_ACTS &
  typeof WORKSPACE_FOLLOWS;

/** Every act declared once, plain (`declared-act.ts`) or a live follow (`live-follow.ts`), one domain's spread each, in alphabetical order: what the host's composers answer directly. */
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
  ...PORT_FORWARD_ACTS,
  ...PULL_REQUEST_ACTS,
  ...PULL_REQUEST_FOLLOWS,
  ...SETTINGS_ACTS,
  ...TASKS_ACTS,
  ...TASKS_FOLLOWS,
  ...WORKSPACE_ACTS,
  ...WORKSPACE_FOLLOWS,
};

/** Every domain's procedures, one spread each, in alphabetical order. */
export const actContract = {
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
  ...macSkillsActsContract,
  ...macShellActsContract,
  ...macTerminalActsContract,
  ...portForwardActsContract,
  ...pullRequestActsContract,
  ...settingsActsContract,
  ...tasksActsContract,
  ...terminalActsContract,
  ...updateActsContract,
  ...windowSurfaceActsContract,
  ...workspaceActsContract,
} satisfies Record<PortActKind, AnyContractProcedure>;

/**
 * Everything a window's act port answers: every act kind's procedure, and
 * beside them the stream of what main pushes the window, under a key no act
 * kind spells.
 */
export const actPortContract = {
  ...actContract,
  ...pushesContract,
};

/**
 * What a window may hand one call of its act port beside its input: the
 * trace of the send it was pressed for, which the port carries to the host
 * as Sentry's own headers (`@repo/features/sentry-tracing`).
 */
export interface ActPortCallContext {
  readonly trace?: SendTrace | undefined;
}

/** The window's typed client of the act port. */
export type ActPortClient = ContractRouterClient<typeof actPortContract, ActPortCallContext>;

/** What one port kind takes. */
export type PortActPayload<Kind extends PortActKind> = InferContractRouterInputs<
  typeof actContract
>[Kind];

/** One act as the port takes it: its kind beside that kind's payload, so a check of the kind narrows the payload. */
export type PortActCall = {
  readonly [Kind in PortActKind]: { readonly kind: Kind; readonly payload: PortActPayload<Kind> };
}[PortActKind];

/** What one port kind answers, as it crosses the port. */
export type PortActResult<Kind extends PortActKind> = InferContractRouterOutputs<
  typeof actContract
>[Kind];
