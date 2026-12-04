import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { Workspace } from "@repo/features/workspace-wire";
import { workspaceExperimentChoices } from "@repo/host/app-state-reads";
import {
  EXPERIMENT,
  type ExperimentChoices,
  experimentOn,
  experimentsIn,
  HOST_CAPABILITY,
  type HostCapability,
} from "@repo/settings";
import {
  SETTINGS_VIEW,
  type SettingsView,
  settingsPageExperimentStands,
} from "@repo/settings/settings-views";
import type { AppSettingsView } from "@repo/settings/wire";
import type { SettingsSearchInput } from "../settings-search.js";

interface ListedWorkspaces {
  readonly workspaces: readonly Workspace[];
  readonly workspaceId: string | undefined;
}

const PAGE_CAPABILITY = {
  [SETTINGS_VIEW.ACCOUNT]: null,
  [SETTINGS_VIEW.PREFERENCES]: null,
  [SETTINGS_VIEW.WORKSPACE]: null,
  [SETTINGS_VIEW.BILLING]: null,
  [SETTINGS_VIEW.ENVIRONMENT]: null,
  [SETTINGS_VIEW.AGENTS]: null,
  [SETTINGS_VIEW.HOSTS]: null,
  [SETTINGS_VIEW.INTEGRATIONS]: null,
  [SETTINGS_VIEW.MCP]: null,
  [SETTINGS_VIEW.SKILLS]: null,
  [SETTINGS_VIEW.MEMORY]: null,
  [SETTINGS_VIEW.APPEARANCE]: null,
  [SETTINGS_VIEW.THIS_MAC]: HOST_CAPABILITY.MACHINE_COMMANDS,
  [SETTINGS_VIEW.EXPERIMENTAL]: null,
  [SETTINGS_VIEW.ABOUT]: null,
  [SETTINGS_VIEW.SHORTCUTS]: null,
} as const satisfies Record<SettingsView, HostCapability | null>;

export function settingsPageShown(
  view: SettingsView,
  capabilities: readonly HostCapability[],
  experiments: ExperimentChoices,
  billing: boolean,
): boolean {
  const capability: HostCapability | null = PAGE_CAPABILITY[view];

  return (
    (capability === null || capabilities.includes(capability)) &&
    settingsPageExperimentStands(view, experiments) &&
    (view !== SETTINGS_VIEW.BILLING || billing)
  );
}

export function shownSettingsView(
  view: SettingsView,
  capabilities: readonly HostCapability[],
  experiments: ExperimentChoices,
  billing: boolean,
): SettingsView {
  return settingsPageShown(view, capabilities, experiments, billing) ? view : SETTINGS_VIEW.ACCOUNT;
}

export function shownWorkspace(control: ListedWorkspaces): Workspace | undefined {
  return (
    control.workspaces.find((each) => each.id === control.workspaceId) ?? control.workspaces[0]
  );
}

export function experimentsShown(
  experiments: ExperimentChoices,
  workspace: Pick<Workspace, "id" | "experiments"> | undefined,
): ExperimentChoices {
  return experimentsIn(
    experiments,
    workspaceExperimentChoices(workspace === undefined ? [] : [workspace], workspace?.id),
  );
}

export function settingsRowsInput({
  settings,
  account,
  capabilities,
  workspace,
  billing = false,
}: {
  settings?: AppSettingsView | undefined;
  account: AccountSnapshot;
  capabilities: readonly HostCapability[];
  workspace?: ListedWorkspaces | undefined;
  billing?: boolean;
}): SettingsSearchInput | undefined {
  if (!settings) return undefined;
  const accountDrawn = account.status === ACCOUNT_STATUS.SIGNED_IN;
  const shown = accountDrawn && workspace ? shownWorkspace(workspace) : undefined;

  return {
    settings: { ...settings, experiments: experimentsShown(settings.experiments, shown) },
    accountDrawn,
    capabilities,
    workspace: shown,
    billing,
    geminiKey:
      accountDrawn &&
      (workspace?.workspaces ?? []).some((each) =>
        experimentOn(workspaceExperimentChoices([each], each.id), EXPERIMENT.GEMINI),
      ),
    customMcpServers:
      accountDrawn &&
      (workspace?.workspaces ?? []).some((each) =>
        experimentOn(workspaceExperimentChoices([each], each.id), EXPERIMENT.CUSTOM_MCP_SERVERS),
      ),
  };
}
