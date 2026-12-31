import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  SECTION,
  SECTION_FOUND,
  SETTINGS_SECTIONS,
  type SectionDeclaration,
  type SettingsSectionKey,
  type SettingsSections,
} from "@repo/settings/settings-sections";
import type { ReactNode } from "react";

export { SECTION };

interface SectionNaming {
  readonly group?: string | undefined;
}

type HeadArguments<Key extends SettingsSectionKey> = SettingsSections[Key] extends {
  readonly head: string;
}
  ? []
  : [naming: { readonly group: string | undefined }];

export interface SettingsSectionHeadProps {
  readonly title: ReactNode;
  readonly anchor?: ReturnType<typeof searchAnchorProps>;
}

const NO_NAMING: SectionNaming = {};

export function settingsSectionHead<Key extends SettingsSectionKey>(
  key: Key,
  ...given: HeadArguments<Key>
): SettingsSectionHeadProps;
export function settingsSectionHead(
  key: SettingsSectionKey,
  naming: SectionNaming = NO_NAMING,
): SettingsSectionHeadProps {
  const section: SectionDeclaration = SETTINGS_SECTIONS[key];

  if (section.found !== SECTION_FOUND.HEAD) return { title: section.head ?? naming.group };

  return { title: section.head, anchor: searchAnchorProps(key) };
}
