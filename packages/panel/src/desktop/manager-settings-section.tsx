import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { SettingsDialogSection } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { EntityGlyph } from "../entities/entity-glyph.js";

export const MANAGER_SETTINGS_SECTION = {
  GENERAL: "general",
  PEOPLE: "people",
  AUTOMATIONS: "automations",
  MEMORY: "memory",
} as const;

export type ManagerSettingsSection =
  (typeof MANAGER_SETTINGS_SECTION)[keyof typeof MANAGER_SETTINGS_SECTION];

export const MANAGER_SETTINGS_SECTIONS: readonly SettingsDialogSection<ManagerSettingsSection>[] = [
  { id: MANAGER_SETTINGS_SECTION.GENERAL, title: "General", icon: <GLYPH.SETTINGS /> },
  {
    id: MANAGER_SETTINGS_SECTION.PEOPLE,
    title: "People",
    icon: <EntityGlyph kind={ENTITY_KIND.PERSON} />,
  },
  {
    id: MANAGER_SETTINGS_SECTION.AUTOMATIONS,
    title: "Automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  },
  { id: MANAGER_SETTINGS_SECTION.MEMORY, title: "Memory", icon: <GLYPH.MEMORY /> },
];

export const MANAGER_SETTINGS_UNNAMED = "Manager settings";
