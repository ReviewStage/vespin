import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import type { SettingOption } from "./schema-types.js";

export const NO_OPTIONS_MATCH = "No options match";

export interface SettingOptionGroup {
  readonly title: string | undefined;
  readonly options: readonly SettingOption[];
}

export function settingOptionGroups(
  options: readonly SettingOption[],
  query: string,
): readonly SettingOptionGroup[] {
  const tokens = searchTokens(query);

  const groups = new Map<string | undefined, SettingOption[]>();

  for (const option of options) {
    const { label, group: title } = option;

    if (!matchesTokens(title === undefined ? [label] : [label, title], tokens)) continue;
    const group = groups.get(title);

    if (group === undefined) groups.set(title, [option]);
    else group.push(option);
  }

  return [...groups].map(([title, grouped]) => ({ title, options: grouped }));
}
