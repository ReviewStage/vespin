import type { Workspace } from "@repo/features/workspace-wire";
import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  SECTION,
  SECTION_FOUND,
  SETTINGS_SECTIONS,
  type SectionDeclaration,
  type SectionWords,
  type SettingsSectionKey,
  type SettingsSections,
  settingsSectionWords,
} from "@repo/settings/settings-sections";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";

export { SECTION };

interface SectionNaming {
  readonly workspace?: Workspace;
  readonly group?: string | undefined;
}

type HeadArguments<Key extends SettingsSectionKey> = SettingsSections[Key] extends {
  readonly headFor: (workspace: Workspace) => SectionWords;
}
  ? [naming: { readonly workspace: Workspace }]
  : SettingsSections[Key] extends { readonly head: string }
    ? []
    : [naming: { readonly group: string | undefined }];

export interface SettingsSectionHeadProps {
  readonly title: ReactNode;
  readonly anchor?: ReturnType<typeof searchAnchorProps>;
}

const NO_NAMING: SectionNaming = {};

function drawnWords(words: SectionWords): ReactNode {
  if (words.maskedFrom === undefined) return words.text;

  return (
    <>
      {words.text.slice(0, words.maskedFrom)}
      <ReplayPrivate>{words.text.slice(words.maskedFrom)}</ReplayPrivate>
    </>
  );
}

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

  return {
    title: drawnWords(settingsSectionWords(section, naming.workspace)),
    anchor: searchAnchorProps(key),
  };
}
