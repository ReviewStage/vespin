import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { SIGNED_OUT_WORDS } from "@repo/features/words";
import {
  HOST_CAPABILITY,
  type HostCapability,
  LISTED_EXPERIMENTS,
  NO_EXPERIMENTS,
} from "@repo/settings";
import type {
  MicrophoneControl,
  NotificationsControl,
  UpdateControl,
} from "@repo/settings/settings-controls";
import {
  SETTINGS_VIEW,
  type SettingsSubPage,
  type SettingsView,
} from "@repo/settings/settings-views";
import type { AppSettingsView } from "@repo/settings/wire";
import { TEXT_TONE, TEXT_VARIANT, Text } from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useBillingShown } from "../billing.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { AccountSection } from "./account-section.js";
import { AgentsPage } from "./agents-page.js";
import { AppearanceSection } from "./appearance-page.js";
import { BillingPage } from "./billing-page.js";
import { CliSection } from "./cli-section.js";
import { CloudEnvironmentPage } from "./cloud-environment-page.js";
import { DeveloperSection } from "./developer-section.js";
import { ExperimentalPage } from "./experimental-page.js";
import { HostsSection } from "./hosts-section.js";
import { type IntegrationsFilter, IntegrationsSection } from "./integrations-page.js";
import { MachineCommandsSection } from "./machine-commands-section.js";
import { McpSection } from "./mcp-clients-section.js";
import { MemorySection, WORKSPACE_MEMORY_SCOPE } from "./memory-page.js";
import { PreferencesPage } from "./preferences-page.js";
import { PrivacySection } from "./privacy-section.js";
import { RulesSection } from "./rules-page.js";
import { settingsRowsInput, shownWorkspace } from "./settings-rows.js";
import { WindowShortcutSections } from "./shortcuts-page.js";
import { SkillsPage } from "./skills-page.js";
import { UpdatesSection } from "./updates.js";
import { UsagePage } from "./usage-page.js";
import { WorkspaceMachinesPage } from "./workspace-machines-page.js";
import { WorkspacePage, type WorkspaceSettingsControl } from "./workspace-page.js";
import { useSettingsWrites } from "./writes.js";

export interface SettingsPanelProps {
  account: AccountSnapshot;
  onSignOut: () => Promise<void>;
  view: SettingsView;
  onViewChange: (view: SettingsView, sub?: SettingsSubPage) => void;
  sub?: SettingsSubPage | undefined;
  onSubChange?: ((sub: SettingsSubPage | undefined) => void) | undefined;
  microphone: MicrophoneControl;
  notifications: NotificationsControl;
  updates: UpdateControl;
  settings?: AppSettingsView;
  capabilities: readonly HostCapability[];
  workspace?: WorkspaceSettingsControl;
}

export function SettingsPanel({
  account,
  onSignOut,
  view,
  sub,
  onSubChange,
  microphone,
  notifications,
  updates,
  settings,
  workspace,
  capabilities,
  integrationsFilter,
  tasks,
}: SettingsPanelProps & {
  integrationsFilter?: IntegrationsFilter | undefined;
  tasks: TasksControl;
}): React.JSX.Element {
  const writes = useSettingsWrites();
  const shown = workspace ? shownWorkspace(workspace) : undefined;
  const billing = useBillingShown(shown);
  const panelView = settingsRowsInput({ settings, account, capabilities, workspace, billing });
  const experiments = panelView?.settings.experiments ?? NO_EXPERIMENTS;
  const signedIn = account.status === ACCOUNT_STATUS.SIGNED_IN;

  return (
    <ReplayUnmask>
      {view === SETTINGS_VIEW.ACCOUNT ? (
        signedIn ? (
          <AccountSection
            account={account}
            workspaces={workspace?.workspaces}
            workspacesRead={(workspace?.workspaces.length ?? 0) > 0}
            listFailed={workspace?.listFailed ?? false}
            onSignOut={onSignOut}
          >
            {panelView ? <PrivacySection view={panelView} writes={writes} /> : null}
          </AccountSection>
        ) : (
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {SIGNED_OUT_WORDS}
          </Text>
        )
      ) : null}

      {view !== SETTINGS_VIEW.PREFERENCES ? null : signedIn ? (
        panelView ? (
          <PreferencesPage
            view={panelView}
            account={account}
            notifications={notifications}
            workspaces={workspace?.workspaces ?? []}
          />
        ) : null
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view !== SETTINGS_VIEW.WORKSPACE ? null : !signedIn ? (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      ) : workspace ? (
        <WorkspacePage
          control={workspace}
          readerId={account.id}
          sub={sub}
          onSubChange={onSubChange}
        />
      ) : null}

      {view !== SETTINGS_VIEW.USAGE ? null : signedIn ? (
        shown ? (
          <UsagePage workspace={shown} />
        ) : null
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view === SETTINGS_VIEW.BILLING && billing && shown ? (
        <BillingPage workspace={shown} readerId={signedIn ? account.id : undefined} />
      ) : null}

      {view !== SETTINGS_VIEW.ENVIRONMENT ? null : signedIn ? (
        <CloudEnvironmentPage control={workspace} view={panelView} readerId={account.id} />
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view !== SETTINGS_VIEW.MACHINES ? null : signedIn ? (
        shown ? (
          <ReplayMask>
            <WorkspaceMachinesPage workspace={shown} tasks={tasks} />
          </ReplayMask>
        ) : null
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view === SETTINGS_VIEW.MEMORY ? (
        <MemorySection
          signedIn={signedIn}
          scope={WORKSPACE_MEMORY_SCOPE}
          workspace={workspace ? shownWorkspace(workspace) : undefined}
          readerId={signedIn ? account.id : undefined}
          workspacesFailed={workspace?.listFailed ?? false}
          onRetryWorkspaces={workspace?.onRetryList}
        />
      ) : null}

      {view === SETTINGS_VIEW.RULES ? (
        <RulesSection
          signedIn={signedIn}
          workspace={workspace ? shownWorkspace(workspace) : undefined}
          readerId={signedIn ? account.id : undefined}
          workspacesFailed={workspace?.listFailed ?? false}
          onRetryWorkspaces={workspace?.onRetryList}
        />
      ) : null}

      {view === SETTINGS_VIEW.AGENTS ? <AgentsPage signedIn={signedIn} view={panelView} /> : null}

      {view === SETTINGS_VIEW.HOSTS ? <HostsSection signedIn={signedIn} /> : null}

      {view === SETTINGS_VIEW.CONNECTED_ACCOUNTS ? (
        <IntegrationsSection
          signedIn={signedIn}
          filter={integrationsFilter}
          workspace={shown}
          sub={sub}
          onSubChange={onSubChange}
        />
      ) : null}

      {view !== SETTINGS_VIEW.MCP ? null : signedIn ? (
        <>
          <McpSection />
          <CliSection />
        </>
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view !== SETTINGS_VIEW.SKILLS ? null : signedIn ? (
        <SkillsPage control={workspace} readerId={account.id} />
      ) : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SIGNED_OUT_WORDS}
        </Text>
      )}

      {view === SETTINGS_VIEW.APPEARANCE && panelView ? (
        <AppearanceSection view={panelView} writes={writes} />
      ) : null}

      {view === SETTINGS_VIEW.THIS_MAC && panelView ? (
        <MachineCommandsSection
          view={panelView}
          microphone={capabilities.includes(HOST_CAPABILITY.MICROPHONE) ? microphone : undefined}
        />
      ) : null}

      {view === SETTINGS_VIEW.EXPERIMENTAL ? (
        <ExperimentalPage
          entries={LISTED_EXPERIMENTS}
          experiments={experiments}
          signedIn={signedIn}
          workspace={workspace ? shownWorkspace(workspace) : undefined}
          readerId={signedIn ? account.id : undefined}
        />
      ) : null}

      {view === SETTINGS_VIEW.ABOUT ? (
        <UpdatesSection
          control={updates}
          offered={capabilities.includes(HOST_CAPABILITY.UPDATES)}
          view={panelView}
        />
      ) : null}

      {view === SETTINGS_VIEW.ABOUT && panelView ? <DeveloperSection view={panelView} /> : null}

      {view === SETTINGS_VIEW.SHORTCUTS ? (
        <WindowShortcutSections
          experiments={experiments}
          capabilities={capabilities}
          inbox={panelView?.settings.inbox !== false}
        />
      ) : null}
    </ReplayUnmask>
  );
}
