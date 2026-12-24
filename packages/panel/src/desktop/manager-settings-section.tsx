import type { AgentSummary } from "@repo/features/agent-wire";
import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_SHARING_WORDS,
} from "@repo/features/manager-members-view";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { SettingsDialogSection } from "@repo/ui";
import { CloudCogIcon, GLYPH, PlugIcon } from "@repo/ui/icons";
import { EntityGlyph } from "../entities/entity-glyph.js";

export const MANAGER_SETTINGS_SECTION = {
  GENERAL: "general",
  SHARING: "sharing",
  AUTOMATIONS: "automations",
  MEMORY: "memory",
  CONNECTIONS: "connections",
  CLOUD_ENVIRONMENT: "cloud-environment",
} as const;

export type ManagerSettingsSection =
  (typeof MANAGER_SETTINGS_SECTION)[keyof typeof MANAGER_SETTINGS_SECTION];

const MANAGER_SETTINGS_SECTIONS: readonly SettingsDialogSection<ManagerSettingsSection>[] = [
  { id: MANAGER_SETTINGS_SECTION.GENERAL, title: "General", icon: <GLYPH.SETTINGS /> },
  {
    id: MANAGER_SETTINGS_SECTION.SHARING,
    title: MANAGER_SHARING_WORDS.HEAD,
    icon: <EntityGlyph kind={ENTITY_KIND.PERSON} />,
  },
  {
    id: MANAGER_SETTINGS_SECTION.AUTOMATIONS,
    title: "Automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  },
  { id: MANAGER_SETTINGS_SECTION.MEMORY, title: "Memory", icon: <GLYPH.MEMORY /> },
  {
    id: MANAGER_SETTINGS_SECTION.CONNECTIONS,
    title: MANAGER_CONNECTIONS_WORDS.HEAD,
    icon: <PlugIcon />,
  },
  {
    id: MANAGER_SETTINGS_SECTION.CLOUD_ENVIRONMENT,
    title: CLOUD_ENVIRONMENT_HEAD.PAGE,
    icon: <CloudCogIcon />,
  },
];

const CHIEF_OF_STAFF_HIDES: readonly ManagerSettingsSection[] = [
  MANAGER_SETTINGS_SECTION.SHARING,
  MANAGER_SETTINGS_SECTION.CONNECTIONS,
  MANAGER_SETTINGS_SECTION.CLOUD_ENVIRONMENT,
];

const CHIEF_OF_STAFF_SETTINGS_SECTIONS = MANAGER_SETTINGS_SECTIONS.filter(
  ({ id }) => !CHIEF_OF_STAFF_HIDES.includes(id),
);

const UNCHOSEN_CONNECTIONS_SECTIONS = MANAGER_SETTINGS_SECTIONS.filter(
  ({ id }) => id !== MANAGER_SETTINGS_SECTION.CONNECTIONS,
);

export function managerSettingsSections(
  agent: Pick<AgentSummary, "managerRole">,
  choosesConnections: boolean,
): typeof MANAGER_SETTINGS_SECTIONS {
  if (isChiefOfStaff(agent)) return CHIEF_OF_STAFF_SETTINGS_SECTIONS;

  return choosesConnections ? MANAGER_SETTINGS_SECTIONS : UNCHOSEN_CONNECTIONS_SECTIONS;
}

export const MANAGER_SETTINGS_UNNAMED = "Manager settings";
