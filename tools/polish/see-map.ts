import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import { FIXTURE_STAGES, type FixtureStage } from "../../packages/host/src/fixture-stage.ts";
import { SCENES } from "./scenes.ts";

interface ProfileFeature {
  readonly surface: string;
  readonly entry: string;
}

const PROFILE_FEATURE = {
  [RUN_PROFILE.IDLE]: {
    surface: "Welcome",
    entry: "packages/panel/src/desktop/desktop-welcome.tsx",
  },
  [RUN_PROFILE.TASKS]: {
    surface: "Tasks",
    entry: "packages/panel/src/desktop/desktop-tasks.tsx",
  },
  [RUN_PROFILE.TASKS_TRANSCRIPT]: {
    surface: "Plan transcript",
    entry: "packages/panel/src/tasks/description-body.tsx",
  },
  [RUN_PROFILE.TASKS_WORK]: {
    surface: "Task work",
    entry: "packages/panel/src/desktop/desktop-tasks.tsx",
  },
  [RUN_PROFILE.TASKS_COMMENTS]: {
    surface: "Description comments",
    entry: "packages/panel/src/tasks/description-comments.tsx",
  },
  [RUN_PROFILE.TASKS_OPEN]: {
    surface: "Tasks list",
    entry: "packages/panel/src/desktop/tasks-page.tsx",
  },
  [RUN_PROFILE.INBOX]: {
    surface: "Inbox",
    entry: "packages/panel/src/tasks/inbox-feed.tsx",
  },
  [RUN_PROFILE.INBOX_LARGE]: {
    surface: "Inbox (large)",
    entry: "packages/panel/src/tasks/inbox-feed.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_LONG]: {
    surface: "Inbox manager chat (long)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_HELD]: {
    surface: "Inbox manager chat (held)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_GAP]: {
    surface: "Inbox manager chat (gap)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_APART]: {
    surface: "Inbox manager chat (apart)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_LIMIT]: {
    surface: "Inbox manager chat (limit)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_WORKING]: {
    surface: "Inbox manager chat (working)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_TOP]: {
    surface: "Inbox manager chat (top)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_MANAGER_ASKED]: {
    surface: "Inbox manager chat (asked)",
    entry: "packages/panel/src/tasks/manager-chat-tab.tsx",
  },
  [RUN_PROFILE.INBOX_HIRE_TEAM]: {
    surface: "Chief of Staff, no managers yet",
    entry: "packages/panel/src/tasks/hire-team.tsx",
  },
  [RUN_PROFILE.INBOX_ASKS]: {
    surface: "Inbox asks",
    entry: "packages/panel/src/tasks/inbox-ask-controls.tsx",
  },
  [RUN_PROFILE.INBOX_DEVICE_MESSAGES]: {
    surface: "Inbox device messages",
    entry: "packages/panel/src/tasks/inbox-feed.tsx",
  },
  [RUN_PROFILE.PERSON]: {
    surface: "Person profile",
    entry: "packages/panel/src/desktop/person-page.tsx",
  },
  [RUN_PROFILE.AGENT_PULL_REQUEST]: {
    surface: "Agent pull request",
    entry: "packages/panel/src/tasks/agent-pull-request-tab.tsx",
  },
  [RUN_PROFILE.AGENT_APPROVAL]: {
    surface: "Agent approval",
    entry: "packages/panel/src/tasks/agent-approvals.tsx",
  },
  [RUN_PROFILE.AGENT_TRANSCRIPT]: {
    surface: "Agent transcript",
    entry: "packages/panel/src/tasks/agent-tab.tsx",
  },
  [RUN_PROFILE.AGENT_LONG_RUN]: {
    surface: "Agent long run",
    entry: "packages/panel/src/tasks/agent-tab.tsx",
  },
  [RUN_PROFILE.AGENT_VOICE]: {
    surface: "Agent voice",
    entry: "packages/panel/src/voice-call.tsx",
  },
  [RUN_PROFILE.AGENT_VOICE_LIVE]: {
    surface: "Agent voice (live)",
    entry: "packages/panel/src/voice-call.tsx",
  },
  [RUN_PROFILE.AGENT_CHECKS]: {
    surface: "Agent checks",
    entry: "packages/panel/src/tasks/agent-pull-request-tab.tsx",
  },
  [RUN_PROFILE.AGENT_FILES]: {
    surface: "Agent files changed",
    entry: "packages/panel/src/tasks/agent-changes-tab.tsx",
  },
  [RUN_PROFILE.AGENT_CHAPTERS]: {
    surface: "Agent chapters",
    entry: "packages/panel/src/tasks/agent-chapters-tab.tsx",
  },
  [RUN_PROFILE.AGENT_FILE]: {
    surface: "Agent file tab",
    entry: "packages/panel/src/tasks/file-tab.tsx",
  },
  [RUN_PROFILE.AGENT_PAGE]: {
    surface: "Agent page tab",
    entry: "packages/panel/src/tasks/shown-page.tsx",
  },
  [RUN_PROFILE.AGENT_BROWSER]: {
    surface: "Agent browser tab",
    entry: "packages/panel/src/tasks/cloud-browser-pane.tsx",
  },
  [RUN_PROFILE.SETTINGS_ACCOUNT]: {
    surface: "Settings: Account",
    entry: "packages/panel/src/settings/account-section.tsx",
  },
  [RUN_PROFILE.SETTINGS_PREFERENCES]: {
    surface: "Settings: Preferences",
    entry: "packages/panel/src/settings/preferences-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_GIT]: {
    surface: "Settings: Git",
    entry: "packages/panel/src/settings/git-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_WORKSPACE]: {
    surface: "Settings: Workspace",
    entry: "packages/panel/src/settings/workspace-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_AGENTS]: {
    surface: "Settings: Agents",
    entry: "packages/panel/src/settings/agents-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_HOSTS]: {
    surface: "Settings: Machines",
    entry: "packages/panel/src/settings/hosts-section.tsx",
  },
  [RUN_PROFILE.SETTINGS_THIS_MAC]: {
    surface: "Settings: This Mac",
    entry: "packages/panel/src/settings/machine-commands-section.tsx",
  },
  [RUN_PROFILE.SETTINGS_INTEGRATIONS]: {
    surface: "Settings: Integrations",
    entry: "packages/panel/src/settings/integrations-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_MCP]: {
    surface: "Settings: MCP",
    entry: "packages/panel/src/settings/mcp-clients-section.tsx",
  },
  [RUN_PROFILE.SETTINGS_SKILLS]: {
    surface: "Settings: Skills",
    entry: "packages/panel/src/settings/skills-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_USAGE]: {
    surface: "Settings: Usage",
    entry: "packages/panel/src/settings/usage-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_BILLING]: {
    surface: "Settings: Billing",
    entry: "packages/panel/src/settings/billing-page.tsx",
  },
  [RUN_PROFILE.SETTINGS_MEMORY]: {
    surface: "Settings: Memory",
    entry: "packages/panel/src/settings/memory-page.tsx",
  },
  [RUN_PROFILE.ADMIN]: {
    surface: "Admin",
    entry: "packages/panel/src/admin/admin-views.tsx",
  },
  [RUN_PROFILE.AUTOMATIONS]: {
    surface: "Automations",
    entry: "packages/panel/src/desktop/automations-page.tsx",
  },
  [RUN_PROFILE.AUTOMATIONS_EDITOR]: {
    surface: "Automations editor",
    entry: "packages/panel/src/desktop/automation-editor.tsx",
  },
  [RUN_PROFILE.AUTOMATIONS_RUNS]: {
    surface: "Automations runs",
    entry: "packages/panel/src/desktop/automation-runs-panel.tsx",
  },
  [RUN_PROFILE.LIVED_IN]: {
    surface: "Lived-in workspace",
    entry: "packages/panel/src/tasks/lived-in-fixture.ts",
  },
} as const satisfies Record<RunProfile, ProfileFeature>;

export interface FeatureMapRow {
  readonly profile: RunProfile;
  readonly surface: string;
  readonly entry: string;
  readonly scenes: readonly string[];
  readonly stages: readonly FixtureStage[];
}

export function featureMapRows(): readonly FeatureMapRow[] {
  const allStages = Object.values(FIXTURE_STAGES);

  return Object.values(RUN_PROFILE).map((profile) => {
    const feature = PROFILE_FEATURE[profile];
    const scenes = SCENES.filter((scene) => scene.profile === profile).map((scene) => scene.id);

    const stages = allStages
      .filter((stage) => stage.profiles.includes(profile))
      .map((stage) => stage.name);

    return { profile, surface: feature.surface, entry: feature.entry, scenes, stages };
  });
}

export function formatFeatureMap(): string {
  const rows = featureMapRows();
  const profileWidth = Math.max(...rows.map((row) => row.profile.length));
  const surfaceWidth = Math.max(...rows.map((row) => row.surface.length));

  const lines = rows.map((row) => {
    const base = `${row.profile.padEnd(profileWidth)} -> ${row.surface.padEnd(surfaceWidth)} -> ${row.entry}`;
    const extras: string[] = [];

    if (row.scenes.length > 0) extras.push(`scenes: ${row.scenes.join(", ")}`);

    if (row.stages.length > 0) extras.push(`stages: ${row.stages.join(", ")}`);

    return extras.length === 0 ? base : `${base}  (${extras.join("; ")})`;
  });

  return lines.join("\n");
}
